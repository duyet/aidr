#!/usr/bin/env node
// The deterministic half of the aidr issue loop. SKILL.md drives the rest.
//
//   intake [--dry-run]       one deduped issue per finding: TestFlight
//                            crashes, tester feedback, failed App Store
//                            builds, red master CI. Bugsink stays with the
//                            bugsink-triage skill.
//   monitor [--dry-run]      intake plus the live smoke (/api/health and
//                            verify-aidr doctor); prints one NDJSON event per
//                            red finding for the herdr-desk watch
//   queue [--limit N]        issues the loop may fix now, and issues to triage
//   guard <branch> [--base]  exit 1 when a fix branch touches what the loop
//                            must never ship, or is not small
//   ship-root                path of the loop's own master worktree, synced
//   notify <message>         one herdr-desk notice
//   sweep [--dry-run]        delete local branches and remove worktrees whose
//                            work is already in origin/master; list the rest
//   lanes [--dry-run]        feat/* branches ahead of master: files issues for
//                            red ones, prints one NDJSON event per lane ready
//                            to ship (the herdr-desk local:lanes watch)
//   lane-fail <branch> <why> file or update the issue for a lane that could
//                            not ship (conflict, red pnpm ship)
//   release [--dry-run]      merge the open chore(ios): release PR when
//                            ios.yml is green on master and a tester-visible
//                            commit exists since the last ios-v tag; report
//                            web-v tags with no release page. Merges no other
//                            PR, ever.
//
// Every GitHub write in intake goes through writer(), which --dry-run (or
// DRY_RUN=1) turns into a printed line.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  followUpNeeded,
  ticket as uploadTicket,
} from "../../../../apps/ios/scripts/testflight-confirm.mjs";
import {
  APP_ID,
  asc,
  crashTickets,
  redact,
} from "../../../../apps/ios/scripts/testflight-crashes.mjs";
import { signAppStoreJwt } from "../../../../apps/ios/scripts/testflight-notes.mjs";
import { collectLanes, laneEvents, planLanes } from "./lanes.mjs";
import {
  isIosReleasePr,
  latestTag,
  missingWebPages,
  planIosRelease,
} from "./release.mjs";
import {
  isoWeek,
  REPORT_LABELS,
  feedbackTicket as readerFeedbackTicket,
  reportTickets,
  summaryTicket,
} from "./reports.mjs";
import { collectSweepFacts, planSweep } from "./sweep.mjs";

export const REPO = "duyet/aidr";
const RECENT_DAYS = 30;

export const LABELS = {
  "auto-fix": ["0E8A16", "The issue loop may fix and ship this"],
  "auto-fix:wip": ["FBCA04", "The issue loop is fixing this now"],
  "auto-fix:failed": ["D93F0B", "An issue-loop fix was reverted once"],
  "needs-owner": ["5319E7", "Needs a human decision; the issue loop skips it"],
  "source:ci": ["C5DEF5", "Filed by issue intake from red master CI"],
  "source:testflight": ["C5DEF5", "Filed by issue intake from TestFlight"],
  "source:monitor": ["C5DEF5", "Filed by the monitor from the live smoke"],
  "source:lanes": ["C5DEF5", "Filed by local:lanes for a lane branch"],
  "source:reader": ["C5DEF5", "Filed by issue intake from reader reports"],
  "area:content": ["EDEDED", "Story text, translations and pictures"],
  "area:ci": ["EDEDED", "CI and repo tooling"],
  "area:ios": ["EDEDED", "iPhone app"],
  "area:web": ["EDEDED", "Website and Worker"],
};

/** Push-triggered code workflows whose red master run is a ticket. */
const CI_WORKFLOWS = {
  CI: ["ci", "area:ci"],
  "Deploy Web Worker": ["deploy-web", "area:web"],
  Validate: ["validate", "area:web"],
  ios: ["ios", "area:ios"],
  "Secret scan": ["secret-scan", "area:ci"],
};
const SETTLED = new Set(["success", "failure", "timed_out", "startup_failure"]);

const KEY = /^\[([a-z][a-z-]*) ([^\]\s]+)\]/;

/** "[testflight-crash ab12] …" -> "testflight-crash ab12". */
export function fingerprint(title) {
  const match = KEY.exec(String(title || ""));
  return match ? `${match[1]} ${match[2]}` : null;
}

export function indexIssues(issues) {
  const index = new Map();
  for (const issue of issues) {
    const key = fingerprint(issue.title);
    if (!key) continue;
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(issue);
  }
  return index;
}

const names = (issue) => (issue.labels || []).map((label) => label.name);
const openOf = (index, key) =>
  (index.get(key) || []).find((issue) => issue.state === "OPEN");

const TESTFLIGHT = ["source:testflight", "area:ios"];

/** Labels for an intake key; null for keys intake does not own. */
export function labelsFor(key) {
  const [source, id] = String(key).split(" ");
  if (source === "testflight-crash" || source === "testflight-upload") {
    return ["bug", ...TESTFLIGHT];
  }
  if (source === "testflight-feedback") return TESTFLIGHT;
  if (source === "ci-failure") {
    const found = Object.values(CI_WORKFLOWS).find(([slug]) => slug === id);
    return found ? ["bug", "source:ci", found[1]] : ["bug", "source:ci"];
  }
  if (source === "live-smoke") return ["bug", "source:monitor", "area:web"];
  if (source === "lane-red" || source === "lane-fail") {
    return ["bug", "source:lanes", "area:ci"];
  }
  // Without needs-owner: an owner who answers drops it, and relabelling an
  // open issue here would put it back.
  if (
    source === "reader-report" ||
    source === "reader-feedback" ||
    source === "summary-report"
  ) {
    return REPORT_LABELS;
  }
  return null;
}

/** Open issues with an intake key, filed by any script, gain missing labels. */
export function planLabels(issues) {
  const actions = [];
  for (const issue of issues) {
    const wanted =
      issue.state === "OPEN" && labelsFor(fingerprint(issue.title));
    const missing = (wanted || []).filter((l) => !names(issue).includes(l));
    if (missing.length) {
      actions.push({ type: "label", number: issue.number, labels: missing });
    }
  }
  return actions;
}

/**
 * One create per new key. With dedupe "all", a closed issue also counts as
 * filed: a crash or a build number is one event, and closing it is the
 * owner's answer.
 */
export function planTickets(tickets, index) {
  const actions = [];
  const filed = new Set();
  for (const item of tickets) {
    if (filed.has(item.key)) continue;
    filed.add(item.key);
    if (openOf(index, item.key)) continue;
    if (item.dedupe === "all" && index.has(item.key)) continue;
    actions.push({
      type: "create",
      title: item.title,
      body: item.body,
      labels: item.labels,
    });
  }
  return actions;
}

export function recent(date, now = Date.now(), days = RECENT_DAYS) {
  const at = Date.parse(date || "");
  return Number.isFinite(at) && now - at <= days * 86_400_000;
}

export function crashTicket(item) {
  return {
    ...item,
    key: `testflight-crash ${item.key}`,
    labels: labelsFor("testflight-crash"),
    dedupe: "all",
  };
}

export function feedbackTicket(submission) {
  const id = String(submission.id);
  const attr = submission.attributes || {};
  const note = redact(attr.comment || "")
    .replace(/\s+/g, " ")
    .trim();
  const where = [attr.deviceModel, attr.osVersion].filter(Boolean).join(", ");
  const headline = note
    ? note.slice(0, 70)
    : `Tester feedback${where ? ` on ${where}` : ""}`;
  const body = [
    `**Submission:** ${id}`,
    `**When:** ${attr.createdDate || "unknown"}`,
    where ? `**Device:** ${where}` : "",
    "",
    "## What the tester said",
    "",
    note.slice(0, 500) || "The tester sent a screenshot with no note.",
    "",
    "The screenshot is in App Store Connect, TestFlight, Feedback.",
  ];
  return {
    key: `testflight-feedback ${id}`,
    title: `[testflight-feedback ${id}] ${headline}`.slice(0, 240),
    body: redact(body.join("\n")),
    labels: labelsFor("testflight-feedback"),
    dedupe: "all",
  };
}

export function buildTicket(build) {
  const attr = build.attributes || {};
  const item = uploadTicket({
    runUrl: `https://appstoreconnect.apple.com/apps/${APP_ID}/testflight/ios`,
    tag: `build ${attr.version}`,
    build: attr.version,
    reason: followUpNeeded({
      found: true,
      processingState: attr.processingState,
    }),
    logExcerpt: "",
  });
  return {
    ...item,
    key: `testflight-upload ${attr.version}`,
    labels: labelsFor("testflight-upload"),
    dedupe: "all",
  };
}

/** The newest settled push run per watched workflow. */
function latestCiRuns(runs) {
  const latest = new Map();
  for (const run of runs) {
    if (!CI_WORKFLOWS[run.workflowName]) continue;
    if (run.status !== "completed" || !SETTLED.has(run.conclusion)) continue;
    const seen = latest.get(run.workflowName);
    if (!seen || run.createdAt > seen.createdAt) {
      latest.set(run.workflowName, run);
    }
  }
  return [...latest.values()];
}

function ciTicket(run, failedJobs) {
  const [slug] = CI_WORKFLOWS[run.workflowName];
  const sha = run.headSha.slice(0, 8);
  const jobs = failedJobs.length
    ? failedJobs.map((job) => `- ${job}`).join("\n")
    : "- No failed job was listed.";
  return {
    key: `ci-failure ${slug}`,
    title: `[ci-failure ${slug}] ${run.workflowName} is red on master`,
    labels: labelsFor(`ci-failure ${slug}`),
    body: [
      `**Workflow:** ${run.workflowName} · **Run:** ${run.url} · **Commit:** ${sha}`,
      "",
      "## What happens",
      "",
      `The latest push run of \`${run.workflowName}\` on master failed.`,
      "",
      "## Failed jobs",
      "",
      jobs,
      "",
      "## What to do",
      "",
      `Read the log with \`gh run view ${run.databaseId} --log-failed -R ${REPO}\`. Fix the cause on master. Issue intake closes this issue when the workflow is green again.`,
    ].join("\n"),
  };
}

/**
 * Red: file, or comment once per new failing commit. Green: close.
 * `failedJobs(run)` and `textOf(number)` reach GitHub; tests pass fakes.
 */
export function planCi(runs, index, { failedJobs, textOf }) {
  const actions = [];
  for (const run of latestCiRuns(runs)) {
    const [slug] = CI_WORKFLOWS[run.workflowName];
    const open = openOf(index, `ci-failure ${slug}`);
    if (run.conclusion === "success") {
      if (open) {
        actions.push({
          type: "close",
          number: open.number,
          body: `${run.workflowName} is green again at ${run.headSha.slice(0, 8)}: ${run.url}`,
        });
      }
      continue;
    }
    const jobs = failedJobs(run);
    // A run cancelled in the queue lists no failed job; one rerun tells a
    // flaky runner from a real failure before an issue is filed.
    if (!jobs.length && (run.attempt ?? 1) < 2) {
      actions.push({
        type: "rerun",
        runId: run.databaseId,
        name: run.workflowName,
      });
      continue;
    }
    const item = ciTicket(run, jobs);
    if (!open) {
      actions.push({ type: "create", ...item });
    } else if (!textOf(open.number).includes(run.headSha.slice(0, 8))) {
      actions.push({
        type: "comment",
        number: open.number,
        body: `Still red at ${run.headSha.slice(0, 8)}: ${run.url}\n\n${item.body.split("## Failed jobs")[1].split("## What to do")[0].trim()}`,
      });
    }
  }
  return actions;
}

const HEALTH_URL = "https://aidr.today/api/health";

/** One smoke check from `verify-aidr doctor`'s exit code and JSON stdout. */
export function doctorCheck(status, stdout) {
  let report = null;
  try {
    report = JSON.parse(stdout);
  } catch {
    // Unreadable output is itself a failure, reported below.
  }
  if (!report) {
    return {
      id: "doctor",
      ok: false,
      detail: [`verify-aidr doctor exited ${status} with no JSON report`],
    };
  }
  const detail = [];
  const api = report.publicApi;
  if (api && !api.ok)
    detail.push(`public API: ${api.url} returned ${api.status}`);
  const home = report.homepage;
  if (home && home.status !== 200) {
    detail.push(`homepage: ${home.url} returned ${home.status}`);
  }
  for (const warning of report.pipeline?.warnings || []) {
    detail.push(`pipeline: ${warning}`);
  }
  const ok = status === 0 && report.ok === true;
  if (!ok && !detail.length) detail.push(`verify-aidr doctor exited ${status}`);
  return { id: "doctor", ok, detail };
}

function smokeTicket(check, day) {
  const key = `live-smoke ${check.id}`;
  return {
    key,
    title: `[${key}] ${check.title ?? (check.id === "health" ? "/api/health fails on aidr.today" : "verify-aidr doctor fails on aidr.today")}`,
    labels: labelsFor(key),
    body: [
      `**Check:** ${check.id} · **First seen:** ${day}`,
      "",
      "## What fails",
      "",
      ...check.detail.map((line) => `- ${line}`),
      "",
      "## What to do",
      "",
      check.todo ??
        `Rerun \`curl -fsS ${HEALTH_URL}\` and \`.agents/skills/verify-aidr/bin/verify-aidr doctor\`. A provider outage or quota is needs-owner; a code bug may be auto-fix. The monitor closes this issue when the check passes again.`,
    ].join("\n"),
  };
}

/** Red: file, or comment once a day while still red. Green: close. */
export function planSmoke(checks, index, { textOf, day }) {
  const actions = [];
  for (const check of checks) {
    const open = openOf(index, `live-smoke ${check.id}`);
    if (check.ok) {
      if (open) {
        actions.push({
          type: "close",
          number: open.number,
          body: `${check.id} passes again on ${day}.`,
        });
      }
      continue;
    }
    const item = smokeTicket(check, day);
    if (!open) {
      actions.push({ type: "create", ...item });
    } else if (!textOf(open.number).includes(day)) {
      actions.push({
        type: "comment",
        number: open.number,
        body: `Still failing on ${day}:\n\n${check.detail.map((line) => `- ${line}`).join("\n")}`,
      });
    }
  }
  return actions;
}

/**
 * One herdr-desk watch event per red finding. The id is the desk's dedupe
 * key: a red workflow wakes the monitor once per failing commit, a failing
 * smoke check once per day.
 */
export function monitorEvents(runs, checks, day) {
  const events = [];
  for (const run of latestCiRuns(runs)) {
    if (run.conclusion === "success") continue;
    const [slug] = CI_WORKFLOWS[run.workflowName];
    const sha = run.headSha.slice(0, 8);
    events.push({
      id: `ci-failure ${slug}@${sha}`,
      type: "ci-failure",
      summary: `${run.workflowName} is red on master at ${sha}`,
      url: run.url,
    });
  }
  for (const check of checks) {
    if (check.ok) continue;
    events.push({
      id: `live-smoke ${check.id}@${day}`,
      type: "live-smoke",
      summary: check.detail[0],
    });
  }
  return events;
}

/** What a push must touch to start deploy-web.yml; a test pins this to the workflow. */
export const DEPLOY_PATHS = [
  "apps/web",
  "apps/extension",
  "packages",
  "pnpm-lock.yaml",
  "package.json",
  "pnpm-workspace.yaml",
];
export const DEPLOY_LAG_MS = 60 * 60 * 1000;

/**
 * Master is "behind" when a commit that should deploy has waited over an hour
 * since the last green Deploy Web Worker run. Docs-only pushes never start the
 * workflow, so only the oldest undeployed code commit counts.
 * facts: {masterSha, lastGreenSha, pendingSinceMs, now, latest}
 */
export function deployLagCheck(facts) {
  const { masterSha, lastGreenSha, pendingSinceMs, now, latest } = facts;
  const id = "deploy-lag";
  if (!lastGreenSha) {
    return {
      id,
      ok: true,
      detail: ["no green Deploy Web Worker run to compare"],
    };
  }
  if (pendingSinceMs == null || lastGreenSha === masterSha) {
    return { id, ok: true, detail: [] };
  }
  const waited = now - pendingSinceMs;
  if (waited <= DEPLOY_LAG_MS) return { id, ok: true, detail: [] };
  const state = latest
    ? `latest Deploy Web Worker run: ${latest.status === "completed" ? latest.conclusion : latest.status} at ${latest.headSha.slice(0, 8)} ${latest.url || ""}`.trim()
    : "no Deploy Web Worker run for master";
  return {
    id,
    ok: false,
    title: "production is behind master",
    todo: "Read the latest Deploy Web Worker run. A red run has its own [ci-failure deploy-web] issue; a missing run means the push never started it (dispatch it with `gh workflow run deploy-web.yml`). The monitor closes this issue when the last green deploy catches up.",
    detail: [
      `master ${masterSha.slice(0, 8)} is not deployed; the last green deploy ran ${lastGreenSha.slice(0, 8)}`,
      `the oldest undeployed code change is ${Math.round(waited / 60000)} min old (limit ${DEPLOY_LAG_MS / 60000})`,
      state,
    ],
  };
}

function deployLagFacts(root) {
  runGit(["fetch", "-q", "origin", "master"], { cwd: root });
  const runs = ghJson([
    "run",
    "list",
    "--repo",
    REPO,
    "--workflow",
    "deploy-web.yml",
    "--branch",
    "master",
    "--limit",
    "30",
    "--json",
    "status,conclusion,headSha,url,createdAt",
  ]);
  const byNewest = [...runs].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  const lastGreen = byNewest.find(
    (r) => r.status === "completed" && r.conclusion === "success"
  );
  const masterSha = runGit(["rev-parse", "origin/master"], {
    cwd: root,
  }).trim();
  let pendingSinceMs = null;
  if (lastGreen) {
    const times = runGit(
      [
        "log",
        "--reverse",
        "--format=%ct",
        `${lastGreen.headSha}..origin/master`,
        "--",
        ...DEPLOY_PATHS,
      ],
      { cwd: root }
    )
      .split("\n")
      .filter(Boolean);
    if (times.length) pendingSinceMs = Number(times[0]) * 1000;
  }
  return {
    masterSha,
    lastGreenSha: lastGreen?.headSha || null,
    pendingSinceMs,
    now: Date.now(),
    latest: byNewest[0] || null,
  };
}

async function smokeChecks(root) {
  const checks = [];
  try {
    const res = await fetch(HEALTH_URL, {
      signal: AbortSignal.timeout(20_000),
    });
    const body = await res.json().catch(() => null);
    checks.push({
      id: "health",
      ok: res.ok && body?.status === "ok",
      detail: [
        `GET ${HEALTH_URL} returned ${res.status}, status ${body?.status ?? "unreadable"}`,
      ],
    });
  } catch (error) {
    checks.push({
      id: "health",
      ok: false,
      detail: [`GET ${HEALTH_URL} failed: ${error.message || error}`],
    });
  }
  const doctor = spawnSync(
    join(root, ".agents/skills/verify-aidr/bin/verify-aidr"),
    ["doctor"],
    { cwd: root, encoding: "utf8", timeout: 180_000 }
  );
  checks.push(doctorCheck(doctor.status, doctor.stdout || ""));
  return checks;
}

function gh(args, input) {
  return execFileSync("gh", args, {
    encoding: "utf8",
    input,
    stdio: ["pipe", "pipe", "inherit"],
  });
}

const ghJson = (args) => JSON.parse(gh(args) || "null");

/** The only path to a GitHub write. dryRun prints instead. */
export function writer({ dryRun, run = gh, log = console.log }) {
  const write = (args, input) => {
    if (dryRun) {
      log(`DRY_RUN gh ${args.join(" ")}`.slice(0, 300));
      return "";
    }
    return run(args, input);
  };
  const repo = ["--repo", REPO];
  return {
    label: (name) => {
      const [color, description] = LABELS[name] || ["EDEDED", ""];
      return write([
        "label",
        "create",
        name,
        ...repo,
        "--color",
        color,
        "--description",
        description,
        "--force",
      ]);
    },
    create: ({ title, body, labels }) =>
      write(
        [
          "issue",
          "create",
          ...repo,
          "--title",
          title,
          "--body-file",
          "-",
          ...labels.flatMap((label) => ["--label", label]),
        ],
        body
      ),
    comment: (number, body) =>
      write(
        ["issue", "comment", String(number), ...repo, "--body-file", "-"],
        body
      ),
    rerun: (runId) =>
      write(["run", "rerun", String(runId), ...repo, "--failed"]),
    close: (number, body) =>
      write(["issue", "close", String(number), ...repo, "--comment", body]),
    /**
     * The only merge in this script. It refuses any PR that is not the iOS
     * release-please PR, so a web, extension, email or main release PR is
     * never merged from here, whatever calls this.
     */
    mergeIosRelease: (pr) => {
      if (!isIosReleasePr(pr)) {
        throw new Error(
          `refusing to merge #${pr?.number}: not the iOS release PR`
        );
      }
      return write(["pr", "merge", String(pr.number), ...repo, "--squash"]);
    },
    addLabels: (number, labels) =>
      write([
        "issue",
        "edit",
        String(number),
        ...repo,
        ...labels.flatMap((label) => ["--add-label", label]),
      ]),
  };
}

export function apply(actions, w, log = console.log) {
  // Every label, not only the ones these actions use: triage adds auto-fix
  // and needs-owner with plain gh, which fails on a missing label.
  for (const label of Object.keys(LABELS)) w.label(label);
  for (const action of actions) {
    if (action.type === "create") log(w.create(action).trim() || action.title);
    if (action.type === "comment") w.comment(action.number, action.body);
    if (action.type === "close") w.close(action.number, action.body);
    if (action.type === "label") w.addLabels(action.number, action.labels);
    if (action.type === "rerun") {
      w.rerun(action.runId);
      log(`rerun ${action.name} run ${action.runId}`);
    } else if (action.type !== "create") {
      log(`${action.type} #${action.number}`);
    }
  }
}

/**
 * The App Store Connect private key: inline in ASC_KEY_P8, or a file named by
 * ASC_KEY_PATH or ASC_KEY_P8_PATH (the name .env.local and sync-env use).
 */
export function ascKeyPem(
  env,
  read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "")
) {
  if (env.ASC_KEY_P8) return env.ASC_KEY_P8;
  const path = (env.ASC_KEY_PATH || env.ASC_KEY_P8_PATH || "").replace(
    /^~(?=\/)/,
    homedir()
  );
  return path ? read(path) : "";
}

function ascToken(env) {
  const keyId = env.ASC_KEY_ID || "";
  const issuer = env.ASC_ISSUER_ID || "";
  const pem = ascKeyPem(env);
  if (!keyId || !issuer || !pem) return null;
  return signAppStoreJwt(pem, { keyId, issuer });
}

/** Each source on its own, so one bad query does not stop the others. */
async function testflightTickets(token, now, notes) {
  const sources = {
    crashes: async () => (await crashTickets(token)).map(crashTicket),
    feedback: async () => {
      const listed = await asc(
        token,
        `/v1/apps/${APP_ID}/betaFeedbackScreenshotSubmissions?limit=50&sort=-createdDate&fields[betaFeedbackScreenshotSubmissions]=createdDate,comment,deviceModel,osVersion`
      );
      return (listed?.data || [])
        .filter((row) => recent(row.attributes?.createdDate, now))
        .map(feedbackTicket);
    },
    builds: async () => {
      const listed = await asc(
        token,
        `/v1/builds?filter[app]=${APP_ID}&filter[processingState]=FAILED,INVALID&sort=-uploadedDate&limit=20&fields[builds]=version,processingState,uploadedDate`
      );
      return (listed?.data || [])
        .filter((row) => recent(row.attributes?.uploadedDate, now))
        .map(buildTicket);
    },
  };
  const tickets = [];
  let failed = false;
  for (const [name, read] of Object.entries(sources)) {
    try {
      tickets.push(...(await read()));
    } catch (error) {
      failed = true;
      notes.push(`TestFlight ${name}: ${redact(error.message || error)}`);
    }
  }
  return { tickets, failed };
}

function failedJobs(run) {
  const view = ghJson([
    "run",
    "view",
    String(run.databaseId),
    "--repo",
    REPO,
    "--json",
    "jobs",
  ]);
  return (view?.jobs || [])
    .filter((job) => job.conclusion === "failure")
    .map((job) => {
      const steps = (job.steps || [])
        .filter((step) => step.conclusion === "failure")
        .map((step) => step.name);
      return steps.length ? `${job.name}: ${steps.join(", ")}` : job.name;
    });
}

function textOf(number) {
  const view = ghJson([
    "issue",
    "view",
    String(number),
    "--repo",
    REPO,
    "--json",
    "body,comments",
  ]);
  return [view?.body, ...(view?.comments || []).map((c) => c.body)].join("\n");
}

const ADMIN_URL = "https://aidr.today";
const DECIDE_CHUNK = 200;

/**
 * Files escalated reader reports and the two weekly issues. `decide` marks
 * report rows `filed` through the admin route (an API write, not D1). A group
 * whose issue already exists is marked again, so a failed decide heals on the
 * next run.
 */
export async function fileReaderReports({
  escalated,
  week,
  now,
  index,
  w,
  decide,
  log,
}) {
  const weekKey = isoWeek(now);
  const weekly = week.length
    ? [readerFeedbackTicket(week, weekKey), summaryTicket(week, weekKey)]
    : [];
  for (const action of planTickets(weekly, index)) {
    log(w.create(action).trim() || action.title);
  }
  let filed = 0;
  for (const ticket of reportTickets(escalated)) {
    let number = (index.get(ticket.key) || [])[0]?.number;
    if (!number) {
      const out = w.create(ticket);
      log(out.trim() || ticket.title);
      number = Number(/\/issues\/(\d+)/.exec(out)?.[1]);
    }
    if (!Number.isInteger(number) || number < 1) continue;
    for (let at = 0; at < ticket.ids.length; at += DECIDE_CHUNK) {
      await decide(ticket.ids.slice(at, at + DECIDE_CHUNK), number);
    }
    filed += 1;
  }
  return { filed };
}

async function readerReports({ env, index, dryRun, log, notes }) {
  const token = env.NEWS_ADMIN_TOKEN;
  if (!token) {
    notes.push("NEWS_ADMIN_TOKEN missing: reader reports skipped.");
    return { failed: false };
  }
  const call = async (path, init) => {
    const res = await fetch(`${ADMIN_URL}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.json();
  };
  try {
    const [escalated, week] = await Promise.all([
      call("/api/admin/reports?status=escalated&days=90"),
      call("/api/admin/reports?days=7"),
    ]);
    if (!Array.isArray(escalated.reports) || !Array.isArray(week.reports)) {
      throw new Error("reports: the admin route returned no list");
    }
    const { filed } = await fileReaderReports({
      escalated: escalated.reports,
      week: week.reports,
      now: new Date(),
      index,
      w: writer({ dryRun, log }),
      log,
      decide: (ids, issue) =>
        dryRun
          ? log(`DRY_RUN decide ${ids.length} reports filed as #${issue}`)
          : call("/api/admin/reports/decide", {
              method: "POST",
              body: JSON.stringify({ ids, status: "filed", issue }),
            }),
    });
    log(`reader reports: ${filed} escalated tickets handled`);
    return { failed: false };
  } catch (error) {
    notes.push(`reader reports: ${error.message || error}`);
    return { failed: true };
  }
}

async function intake({
  dryRun,
  env = process.env,
  smoke = [],
  log = console.log,
}) {
  const issues = ghJson([
    "issue",
    "list",
    "--repo",
    REPO,
    "--state",
    "all",
    "--limit",
    "1000",
    "--json",
    "number,title,state,labels",
  ]);
  const index = indexIssues(issues);
  const notes = [];
  let failed = false;
  let tickets = [];
  const token = ascToken(env);
  if (!token) {
    notes.push("App Store Connect key missing: TestFlight sources skipped.");
  } else {
    const read = await testflightTickets(token, Date.now(), notes);
    tickets = read.tickets;
    failed = read.failed;
  }
  const actions = [...planLabels(issues), ...planTickets(tickets, index)];
  let runs = null;
  try {
    runs = ghJson([
      "run",
      "list",
      "--repo",
      REPO,
      "--branch",
      "master",
      "--event",
      "push",
      "--limit",
      "100",
      "--json",
      "databaseId,workflowName,status,conclusion,headSha,url,createdAt,attempt",
    ]);
    actions.push(...planCi(runs, index, { failedJobs, textOf }));
  } catch (error) {
    failed = true;
    notes.push(`CI: ${error.message || error}`);
  }
  const day = new Date().toISOString().slice(0, 10);
  actions.push(...planSmoke(smoke, index, { textOf, day }));
  apply(actions, writer({ dryRun, log }), log);
  const reader = await readerReports({ env, index, dryRun, log, notes });
  if (reader.failed) failed = true;
  for (const note of notes) log(note);
  log(
    `intake: ${tickets.length} TestFlight tickets read, ${smoke.length} smoke checks, ${actions.length} actions${dryRun ? " (dry run)" : ""}`
  );
  return { failed, runs, day };
}

/**
 * The herdr-desk watch for `local:monitor`. Logs go to stderr because stdout
 * is the watch's NDJSON channel. A red finding is a healthy poll (exit 0 with
 * events); only a poll that could not read CI exits non-zero.
 */
async function monitor({ dryRun }) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
  const smoke = await smokeChecks(root);
  try {
    smoke.push(deployLagCheck(deployLagFacts(root)));
  } catch (error) {
    // No check is better than a false red: the deploy-lag issue stays as it is.
    console.error(
      `deploy-lag: skipped: ${redact(String(error.message || error))}`
    );
  }
  const { runs, day } = await intake({ dryRun, smoke, log: console.error });
  if (!runs) {
    process.exitCode = 1;
    return;
  }
  for (const event of monitorEvents(runs, smoke, day)) {
    console.log(JSON.stringify(event));
  }
}

const SKIP = new Set(["needs-owner", "wontfix", "duplicate", "invalid"]);
const TRIAGE_SIGNAL = /^(bug|bugsink|aidr-alert|source:.+)$/;

/** Issue numbers an open PR already claims. */
export function claimedByPrs(prs) {
  const claimed = new Set();
  for (const pr of prs) {
    const text = `${pr.title}\n${pr.body}\n${pr.headRefName}`;
    for (const match of text.matchAll(/(?:#|issue-)(\d+)\b/g)) {
      claimed.add(Number(match[1]));
    }
  }
  return claimed;
}

/**
 * ready: auto-fix issues, a claimed (auto-fix:wip) one first, then red CI,
 * then oldest. triage: untriaged bug-like issues, newest first.
 */
export function selectQueue(issues, prs, limit = 3) {
  const claimed = claimedByPrs(prs);
  const usable = issues.filter(
    (issue) =>
      issue.state === "OPEN" &&
      !claimed.has(issue.number) &&
      !names(issue).some((name) => SKIP.has(name))
  );
  const rank = (issue) =>
    (names(issue).includes("auto-fix:wip") ? 0 : 2) +
    (names(issue).includes("source:ci") ? 0 : 1);
  const short = (issue) => ({
    number: issue.number,
    title: issue.title,
    labels: names(issue),
    url: issue.url,
  });
  const ready = usable
    .filter((issue) => names(issue).includes("auto-fix"))
    .sort((a, b) => rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt))
    .slice(0, limit);
  const triage = usable
    .filter(
      (issue) =>
        !names(issue).includes("auto-fix") &&
        !(issue.assignees || []).length &&
        names(issue).some((name) => TRIAGE_SIGNAL.test(name))
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10);
  return { ready: ready.map(short), triage: triage.map(short) };
}

export const FORBIDDEN = [
  [/^apps\/web\/migrations\//, "D1 migration"],
  [/(^|\/)wrangler\.toml$/, "Worker config and model chains"],
  [/^apps\/web\/ALGORITHM\.md$/, "algorithm doc"],
  [/^apps\/web\/src\/content\/releases\/algorithm\.ts$/, "algorithm log"],
  [
    /^apps\/web\/worker\/(llm|ranking|importance-rubric|rescore|dedupe|cluster-[\w-]+|topic-learning|source-diversity|tldr|tldr-lang)\.ts$/,
    "ranking, scoring, clustering or a model chain",
  ],
  [/^apps\/web\/worker\/(jev-panel|digest)\//, "scoring or edition selection"],
  [
    /^apps\/web\/worker\/ingest\/(score|merge|dedupe|translate|backfill-score)\.ts$/,
    "scoring, clustering or prompts",
  ],
  [
    /(^|\/)(release-please-config\.json|\.release-please-manifest\.json|CHANGELOG\.md)$/,
    "release-please",
  ],
  [/(^|\/)\.env(\.|$)|^scripts\/sync-env\.ts$/, "secrets"],
  [
    /^\.github\/workflows\/(deploy-web|migrate-d1|release-please|secret-scan|issue-intake)\.yml$/,
    "deploy, D1, release or secret workflow",
  ],
  [/^apps\/ios\/scripts\/ci-signing\.mjs$/, "iOS signing"],
  [
    /^\.herdr-desk\.json$|^\.agents\/skills\/(aidr-issue-loop|bugsink-triage)\//,
    "the loop itself",
  ],
];
const LIMITS = { files: 12, lines: 400 };

/** Problems with a `git diff --numstat --no-renames` listing; [] is a pass. */
export function checkDiff(numstat) {
  const rows = String(numstat)
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [added, deleted, path] = line.split("\t");
      return { lines: (Number(added) || 0) + (Number(deleted) || 0), path };
    });
  if (!rows.length) return ["no changes against the base"];
  const problems = [];
  for (const { path } of rows) {
    for (const [pattern, why] of FORBIDDEN) {
      if (pattern.test(path)) problems.push(`${path}: ${why}`);
    }
  }
  if (rows.length > LIMITS.files) {
    problems.push(`${rows.length} files changed, limit ${LIMITS.files}`);
  }
  const total = rows.reduce((sum, row) => sum + row.lines, 0);
  if (total > LIMITS.lines) {
    problems.push(`${total} lines changed, limit ${LIMITS.lines}`);
  }
  return problems;
}

const git = (args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });

/** git with a working directory, for the readers in sweep, lanes and release. */
function runGit(args, { cwd } = {}) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** Path of the worktree that has master checked out, or null. */
export function masterHolder(porcelain) {
  for (const block of String(porcelain).split("\n\n")) {
    const lines = block.split("\n");
    if (lines.includes("branch refs/heads/master")) {
      return lines.find((l) => l.startsWith("worktree "))?.slice(9) || null;
    }
  }
  return null;
}

export function isWorktree(porcelain, path) {
  return String(porcelain).split("\n").includes(`worktree ${path}`);
}

function repoRoot() {
  return dirname(
    git(["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim()
  );
}

/**
 * The loop's worktree on master, at origin/master. It holds master only
 * during a run: SKILL.md step 7 detaches it, so the owner can check out
 * master elsewhere between runs.
 */
function shipRoot() {
  const root = repoRoot();
  const mine = join(root, ".claude", "worktrees", "issue-loop");
  const porcelain = git(["-C", root, "worktree", "list", "--porcelain"]);
  const holder = masterHolder(porcelain);
  if (holder && holder !== mine) {
    throw new Error(
      `master is checked out at ${holder}; the loop ships only from ${mine}`
    );
  }
  git(["-C", root, "fetch", "-q", "origin", "master"]);
  const ahead = git([
    "-C",
    root,
    "rev-list",
    "--count",
    "origin/master..master",
  ]);
  if (Number(ahead) > 0) {
    throw new Error(
      `local master has ${ahead.trim()} commits origin/master lacks; push or move them first`
    );
  }
  if (!isWorktree(porcelain, mine)) {
    git(["-C", root, "worktree", "add", "-q", mine, "master"]);
  } else if (holder !== mine) {
    git(["-C", mine, "switch", "-q", "master"]);
  }
  git(["-C", mine, "merge", "-q", "--ff-only", "origin/master"]);
  return mine;
}

function notify(message, dryRun) {
  if (dryRun) {
    console.log(`DRY_RUN notify: ${message}`);
    return;
  }
  const base = join(homedir(), ".config", "herdr", "plugins", "github");
  const dir = existsSync(base)
    ? readdirSync(base).find((name) => name.startsWith("herdr-desk-"))
    : null;
  const desk = dir ? join(base, dir, "bin", "desk") : "";
  if (!desk || !existsSync(desk)) {
    throw new Error(`herdr-desk not installed; message: ${message}`);
  }
  execFileSync(
    desk,
    ["notify", message, "--repo", repoRoot(), "--label", "issue-loop"],
    { stdio: "inherit" }
  );
}

/**
 * Issues for lane branches. `lanes` is every feat/* branch ahead of master,
 * already classified. A red lane files `[lane-red <branch>]`, then one comment
 * per new failing commit; it closes when the branch is no longer red.
 * `[lane-fail <branch>]` (a lane that could not ship) closes only when the
 * branch is no longer ahead of master.
 * `extra` is lanes that a caller reports as failed: {branch, sha, detail}.
 */
export function planLaneIssues(lanes, index, { textOf, extra = [] }) {
  const actions = [];
  const ahead = new Set(lanes.map((lane) => lane.branch));
  const failing = new Map();
  for (const lane of lanes) {
    if (lane.action === "fix") {
      failing.set(`lane-red ${lane.branch}`, {
        lane,
        detail: "CI is red on the branch head.",
      });
    }
  }
  for (const item of extra) {
    failing.set(`lane-fail ${item.branch}`, {
      lane: item,
      detail: item.detail,
    });
  }
  for (const [key, { lane, detail }] of failing) {
    const sha = lane.sha.slice(0, 8);
    const open = openOf(index, key);
    const body = [
      `**Branch:** ${lane.branch} · **Commit:** ${sha}`,
      "",
      "## What happens",
      "",
      detail,
      "",
      "## What to do",
      "",
      `Fix it on \`${lane.branch}\` (rebase on origin/master if it conflicts). local:lanes ships the branch once it is green and idle for 30 minutes.`,
    ].join("\n");
    if (!open) {
      actions.push({
        type: "create",
        key,
        title: `[${key}] ${lane.branch} cannot ship`,
        labels: labelsFor(key),
        body,
      });
    } else if (!textOf(open.number).includes(sha)) {
      actions.push({
        type: "comment",
        number: open.number,
        body: `Still blocked at ${sha}: ${detail}`,
      });
    }
  }
  for (const [key, issues] of index) {
    const [source, branch] = key.split(" ");
    if (source !== "lane-red" && source !== "lane-fail") continue;
    const open = issues.find((issue) => issue.state === "OPEN");
    if (!open || failing.has(key)) continue;
    // lane-fail stays until the branch is merged or gone; lane-red when CI is not red.
    if (source === "lane-fail" && ahead.has(branch)) continue;
    actions.push({
      type: "close",
      number: open.number,
      body: ahead.has(branch)
        ? `${branch} is no longer red.`
        : `${branch} is merged or gone.`,
    });
  }
  return actions;
}

function fetchMaster(root) {
  runGit(["fetch", "-q", "--tags", "origin", "master"], { cwd: root });
}

const allIssues = () =>
  ghJson([
    "issue",
    "list",
    "--repo",
    REPO,
    "--state",
    "all",
    "--limit",
    "1000",
    "--json",
    "number,title,state,labels",
  ]);

const HOLD_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  "lanes-hold.txt"
);

/** The herdr-desk watch for `local:lanes`; stdout is NDJSON, logs go to stderr. */
async function lanes({ dryRun }) {
  const root = repoRoot();
  fetchMaster(root);
  const ciRuns = (branch) =>
    ghJson([
      "run",
      "list",
      "--repo",
      REPO,
      "--branch",
      branch,
      "--limit",
      "10",
      "--json",
      "status,conclusion,headSha",
    ]) || [];
  const hold = existsSync(HOLD_FILE)
    ? readFileSync(HOLD_FILE, "utf8")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"))
    : [];
  const planned = planLanes(collectLanes(runGit, root, ciRuns, { hold }));
  const actions = planLaneIssues(planned, indexIssues(allIssues()), {
    textOf,
  });
  if (actions.length)
    apply(actions, writer({ dryRun, log: console.error }), console.error);
  const day = new Date().toISOString().slice(0, 10);
  for (const lane of planned) {
    console.error(`lane ${lane.branch}: ${lane.action} (${lane.reason})`);
  }
  for (const event of laneEvents(planned, day, dryRun)) {
    console.log(JSON.stringify(event));
  }
}

async function laneFail(branch, detail, { dryRun }) {
  const root = repoRoot();
  const sha = runGit(["rev-parse", branch], { cwd: root }).trim();
  const actions = planLaneIssues([], indexIssues(allIssues()), {
    textOf,
    extra: [{ branch, sha, detail }],
  }).filter((action) => action.type !== "close");
  apply(actions, writer({ dryRun }));
}

function sweep({ dryRun }) {
  const root = repoRoot();
  fetchMaster(root);
  const plan = planSweep(collectSweepFacts(runGit, root));
  const verb = dryRun ? "DRY_RUN would " : "";
  for (const tree of plan.removeWorktrees) {
    console.log(`${verb}remove worktree ${tree.path}`);
    if (!dryRun) runGit(["worktree", "remove", tree.path], { cwd: root });
  }
  for (const branch of plan.deleteBranches) {
    console.log(`${verb}delete branch ${branch}`);
    if (!dryRun) runGit(["branch", "-D", branch], { cwd: root });
  }
  if (!dryRun) runGit(["worktree", "prune"], { cwd: root });
  const keptTrees = plan.kept.filter((k) => k.type === "worktree");
  const keptBranches = plan.kept.filter((k) => k.type === "branch");
  console.log(`kept ${keptTrees.length} worktrees:`);
  for (const k of keptTrees) console.log(`  ${k.name} (${k.reason}) ${k.path}`);
  console.log(
    `kept ${keptBranches.length} branches with commits origin/master lacks:`
  );
  for (const k of keptBranches) console.log(`  ${k.name}`);
  console.log(
    `sweep: ${plan.removeWorktrees.length} worktrees, ${plan.deleteBranches.length} branches${dryRun ? " (dry run)" : " removed"}`
  );
}

function release({ dryRun }) {
  const root = repoRoot();
  fetchMaster(root);
  const prs = ghJson([
    "pr",
    "list",
    "--repo",
    REPO,
    "--state",
    "open",
    "--limit",
    "100",
    "--json",
    "number,title,headRefName,isDraft,mergeable,statusCheckRollup",
  ]);
  const iosRuns = ghJson([
    "run",
    "list",
    "--repo",
    REPO,
    "--workflow",
    "ios.yml",
    "--branch",
    "master",
    "--event",
    "push",
    "--limit",
    "20",
    "--json",
    "status,conclusion,headSha,createdAt",
  ])
    .filter((r) => r.status === "completed" && SETTLED.has(r.conclusion))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const tags = runGit(["tag", "--list"], { cwd: root })
    .split("\n")
    .filter(Boolean);
  const tag = latestTag(tags, "ios-v");
  const range = tag ? `${tag}..origin/master` : "origin/master";
  const subjectsSinceTag = runGit(["log", "--format=%s", range], { cwd: root })
    .split("\n")
    .filter(Boolean);
  const plan = planIosRelease({ prs, iosRuns, subjectsSinceTag, tag });
  let merged = false;
  if (plan.merge) {
    const pr = prs.find((p) => p.number === plan.merge);
    writer({ dryRun }).mergeIosRelease(pr);
    merged = !dryRun;
  }
  const files = runGit(
    [
      "ls-tree",
      "--name-only",
      "origin/master",
      "apps/web/src/content/releases/",
    ],
    { cwd: root }
  )
    .split("\n")
    .map((f) => f.split("/").pop());
  const missing = missingWebPages(tags, files);
  console.log(
    JSON.stringify(
      {
        dryRun,
        ios: { tag, ...plan, merged },
        web: { missingPages: missing.map((v) => `web-v${v}`) },
      },
      null,
      2
    )
  );
}

async function main(argv) {
  const [command, ...rest] = argv;
  const flag = (name) => rest.includes(name);
  const value = (name, fallback) => {
    const at = rest.indexOf(name);
    return at >= 0 ? rest[at + 1] : fallback;
  };
  const dryRun = flag("--dry-run") || process.env.DRY_RUN === "1";
  if (command === "intake") {
    const { failed } = await intake({ dryRun });
    if (failed) process.exitCode = 1;
    return;
  }
  if (command === "monitor") return monitor({ dryRun });
  if (command === "queue") {
    const issues = ghJson([
      "issue",
      "list",
      "--repo",
      REPO,
      "--state",
      "open",
      "--limit",
      "300",
      "--json",
      "number,title,state,labels,assignees,createdAt,url",
    ]);
    const prs = ghJson([
      "pr",
      "list",
      "--repo",
      REPO,
      "--state",
      "open",
      "--json",
      "title,body,headRefName",
    ]);
    const limit = Number(value("--limit", "3"));
    console.log(JSON.stringify(selectQueue(issues, prs, limit), null, 2));
    return;
  }
  if (command === "guard") {
    const branch = rest.find((arg) => !arg.startsWith("--"));
    if (!branch)
      throw new Error("usage: guard <branch> [--base origin/master]");
    const base = value("--base", "origin/master");
    const problems = checkDiff(
      git(["diff", "--numstat", "--no-renames", `${base}...${branch}`])
    );
    for (const problem of problems) console.log(`guard: ${problem}`);
    if (problems.length) process.exitCode = 1;
    else console.log(`guard: ${branch} ok`);
    return;
  }
  if (command === "sweep") return sweep({ dryRun });
  if (command === "lanes") return lanes({ dryRun });
  if (command === "lane-fail") {
    const [branch, ...why] = rest.filter((arg) => arg !== "--dry-run");
    if (!branch || !why.length) {
      throw new Error("usage: lane-fail <branch> <reason>");
    }
    return laneFail(branch, why.join(" "), { dryRun });
  }
  if (command === "release") return release({ dryRun });
  if (command === "ship-root") {
    console.log(shipRoot());
    return;
  }
  if (command === "notify") {
    notify(rest.filter((arg) => arg !== "--dry-run").join(" "), dryRun);
    return;
  }
  console.error(
    "usage: issue-loop.mjs intake [--dry-run] | monitor [--dry-run] | queue [--limit N] | guard <branch> [--base REF] | ship-root | notify <message> | sweep | lanes | lane-fail <branch> <reason> | release"
  );
  process.exitCode = 2;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(redact(error.message || error));
    process.exit(1);
  });
}

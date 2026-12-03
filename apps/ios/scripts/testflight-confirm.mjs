// After an upload, ask App Store Connect whether that build number exists.
// A missing or rejected build is a follow-up. PROCESSING and VALID are not.
//
//   node scripts/testflight-confirm.mjs preflight   tag check, and "uploaded" output
//   node scripts/testflight-confirm.mjs exists      exit 0 when the build is there
//   node scripts/testflight-confirm.mjs             wait for the build (confirm)
//   node scripts/testflight-confirm.mjs follow-up   open or update the ticket
//   node scripts/testflight-confirm.mjs resolve     close this tag's ticket

import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  marketingVersion,
  signAppStoreJwt,
  versionFromTag,
} from "./testflight-notes.mjs";

const ASC = "https://api.appstoreconnect.apple.com";
const APP_ID = "6840882766";
const REPO = "duyet/aidr";
const BAD = new Set(["FAILED", "INVALID"]);
// Successful confirms took 1.5 to 2.6 minutes. The uploads of 0.1.5, 0.1.7
// and 0.1.10 succeeded and a shorter check reported them missing (builds 166
// and 213 were in App Store Connect later), so wait well past that.
export const POLLS = 40;
export const POLL_SECONDS = 30;
export const WAIT_MINUTES = (POLLS * POLL_SECONDS) / 60;

/** Apple creates the build record after the upload returns. Keep asking. */
export async function waitForBuild(
  lookup,
  polls = POLLS,
  pause = () => {},
  log = () => {}
) {
  let status = { found: false, processingState: "" };
  for (let attempt = 1; attempt <= polls; attempt++) {
    try {
      status = await lookup();
    } catch (error) {
      // A 5xx or a dropped connection is not an answer. Ask again.
      status = {
        found: false,
        processingState: "",
        error: String(error.message || error),
      };
    }
    log(attempt, status);
    if (!followUpNeeded(status)) return status;
    if (status.found && BAD.has(status.processingState)) return status;
    if (attempt < polls) await pause();
  }
  return status;
}

export function followUpNeeded(
  { found, processingState },
  minutes = WAIT_MINUTES
) {
  if (!found) {
    return `The upload step passed, and App Store Connect still had no build with this number after ${minutes} minutes.`;
  }
  if (BAD.has(processingState)) {
    return `Apple marked the build ${processingState}.`;
  }
  return null;
}

/** Why a tag cannot ship from the checked-out source. Empty when it can. */
export function preflightProblems(tag, projectYml) {
  if (!tag) return [];
  const problems = [];
  const want = versionFromTag(tag);
  const have = marketingVersion(projectYml);
  if (want !== have) {
    problems.push(
      `${tag} wants MARKETING_VERSION ${want}, the checked-out project.yml says ${have}.`
    );
  }
  if (
    !/CODE_SIGN_STYLE:\s*Manual/.test(projectYml) ||
    !/AIDR_PROFILE/.test(projectYml)
  ) {
    problems.push(
      `${tag} predates manual signing in project.yml (ios-v0.1.9 is the first tag with it), so it would ask Apple for a new certificate. Cut the next ios release instead.`
    );
  }
  return problems;
}

/** The failed step, in job order, and what the next agent should do about it. */
export function failureReason(
  steps,
  { tag, build, runId, confirmReason } = {}
) {
  const label = tag || "this ref";
  const rerun = `Re-run the failed jobs: \`gh run rerun ${runId || "<run id>"} --failed\`. The rerun keeps build number ${build}, finds it in App Store Connect when it is there, and skips the archive and the upload.`;
  const reship = tag
    ? `If the fix is in the pipeline only, re-ship the tag with the current workflow: \`gh workflow run ios.yml --ref master -f release_tag=${tag} -f upload_only=true\`. If the app code needs the fix, cut the next ios release.`
    : "Fix it on master and cut the next ios release.";
  if (steps.preflight === "failure") {
    return {
      reason: `The preflight for ${label} failed: the tag does not match its project.yml, or App Store Connect did not answer.`,
      action: `Read the Preflight step. ${reship}`,
    };
  }
  if (steps.signing === "failure") {
    return {
      reason:
        "Signing setup failed: the IOS_DIST_P12 certificate or the App Store profile.",
      action: `Read the Signing step. If the certificate was revoked or expired, make a new one and update IOS_DIST_P12 and IOS_DIST_P12_PASSWORD. Then: ${rerun}`,
    };
  }
  if (steps.archive === "failure") {
    return {
      reason: "The signed archive failed with a compile or signing error.",
      action: reship,
    };
  }
  if (steps.upload === "failure") {
    return {
      reason: "xcodebuild -exportArchive failed on every attempt.",
      action: rerun,
    };
  }
  if (steps.confirm === "failure") {
    const reason = confirmReason || followUpNeeded({ found: false });
    if (/INVALID|FAILED/.test(reason)) {
      return {
        reason,
        action: `Read Apple's email for the ITMS code. ${reship}`,
      };
    }
    return {
      reason,
      action: `Apple can be slow. Check TestFlight for build ${build}. ${rerun}`,
    };
  }
  if (steps.notes === "failure") {
    return {
      reason: `Build ${build} is in App Store Connect, but What to Test or the tester groups failed.`,
      action: rerun,
    };
  }
  return {
    reason: "The TestFlight job failed before a build was confirmed.",
    action: `Read the run log. ${rerun}`,
  };
}

export function ticket({ runUrl, tag, build, reason, action, logExcerpt }) {
  const label = tag || "manual";
  const title = `[testflight-upload ${build}] ${label} did not land`.slice(
    0,
    240
  );
  const lines = [
    "An agent should pick this up and get the build onto TestFlight.",
    "",
    `**Run:** ${runUrl}`,
    `**Tag:** ${label}`,
    `**Build:** ${build}`,
    "",
    "## What happened",
    "",
    reason,
    "",
    "## What to do",
    "",
    "1. Read the run log. Do not copy secrets out of it.",
    `2. ${action || "Fix the cause on master and cut the next ios release."}`,
    "3. Confirm the build exists in App Store Connect and its processing state is PROCESSING or VALID.",
    "4. A later run that lands this tag closes this issue. Close it by hand when a newer tag has shipped instead.",
  ];
  if (logExcerpt) {
    lines.push("", "## Log", "", "```", logExcerpt.slice(0, 2000), "```");
  }
  return { title, body: lines.join("\n") };
}

/** The open ticket for this tag (any build of it), or for this build when there is no tag. */
export function matchTicket(issues, { tag, build }) {
  return (
    issues.find(({ title }) =>
      tag
        ? title.startsWith("[testflight-upload ") &&
          title.endsWith(`] ${tag} did not land`)
        : title.startsWith(`[testflight-upload ${build}] `)
    ) || null
  );
}

export function logExcerpt(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) =>
      /ITMS-|Upload failed|timed out|-19235|error:|ARCHIVE FAILED|Code Signing|No profiles/.test(
        line
      )
    )
    .slice(0, 8)
    .join("\n");
}

/** The log of the step that failed: the archive, or the last upload attempt. */
export function failedLog(steps, files) {
  if (steps.archive === "failure" && files.includes("archive.log"))
    return "archive.log";
  const uploads = files.filter((name) => /^upload-\d+\.log$/.test(name)).sort();
  return uploads.at(-1) || null;
}

function summary(line) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

function output(name, value) {
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

async function asc(token, path) {
  const response = await fetch(`${ASC}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${path} -> ${response.status} ${text.slice(0, 180)}`);
  }
  return text ? JSON.parse(text) : null;
}

function gh(args, options = {}) {
  return execFileSync("gh", [...args, "--repo", REPO], {
    encoding: "utf8",
    ...options,
  });
}

function openTickets() {
  return JSON.parse(
    gh([
      "issue",
      "list",
      "--state",
      "open",
      "--limit",
      "100",
      "--search",
      "testflight-upload in:title",
      "--json",
      "number,title",
    ])
  );
}

function comment(number, body) {
  const file = join(tmpdir(), `tf-follow-${number}.md`);
  writeFileSync(file, body);
  gh(["issue", "comment", String(number), "--body-file", file], {
    stdio: "inherit",
  });
}

async function lookup(build) {
  const keyId = process.env.ASC_KEY_ID || "";
  const issuer = process.env.ASC_ISSUER_ID || "";
  const keyPath = process.env.ASC_KEY_PATH || "";
  if (!keyId || !issuer || !keyPath) {
    throw new Error("ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_PATH are required");
  }
  const token = signAppStoreJwt(readFileSync(keyPath, "utf8"), {
    keyId,
    issuer,
  });
  const listed = await asc(
    token,
    `/v1/builds?filter[app]=${APP_ID}&filter[version]=${encodeURIComponent(build)}&limit=5&fields[builds]=version,processingState,uploadedDate`
  );
  const row = (listed?.data || []).find(
    (item) => item.attributes?.version === String(build)
  );
  return {
    found: Boolean(row),
    processingState: row?.attributes?.processingState || "",
  };
}

function requireBuild() {
  const build = process.env.BUILD_NUMBER || "";
  if (!/^\d+$/.test(build))
    throw new Error(`BUILD_NUMBER must be digits, got ${build}`);
  return build;
}

/** Fails on a tag that cannot ship from this source. Sets uploaded=true when a rerun finds its build already there. */
async function preflight() {
  const build = requireBuild();
  const tag = process.env.RELEASE_TAG || "";
  const problems = preflightProblems(tag, readFileSync("project.yml", "utf8"));
  if (problems.length) {
    for (const problem of problems) summary(`Preflight: ${problem}`);
    process.exitCode = 1;
    return;
  }
  let status;
  try {
    status = await lookup(build);
  } catch (error) {
    // Unknown is "not uploaded": the upload step treats a duplicate as done.
    summary(
      `Preflight: App Store Connect lookup failed (${error.message}). Uploading.`
    );
    output("uploaded", "false");
    return;
  }
  if (status.found && !BAD.has(status.processingState)) {
    summary(
      `Build ${build} is already in App Store Connect (${status.processingState || "present"}). Skipping the archive and the upload.`
    );
    output("uploaded", "true");
    return;
  }
  output("uploaded", "false");
  summary(
    `Build ${build} for ${tag || "this ref"} is not in App Store Connect yet. Archiving and uploading.`
  );
}

/** One lookup between upload attempts: an attempt can fail after Apple took the file. */
async function exists() {
  const build = requireBuild();
  const status = await lookup(build).catch(() => ({ found: false }));
  if (!status.found) process.exitCode = 1;
}

async function confirm() {
  const build = requireBuild();
  const started = Date.now();
  const status = await waitForBuild(
    () => lookup(build),
    POLLS,
    () => new Promise((resolve) => setTimeout(resolve, POLL_SECONDS * 1000)),
    (attempt, s) => {
      const seconds = Math.round((Date.now() - started) / 1000);
      const state = s.found
        ? s.processingState || "present"
        : s.error
          ? `lookup failed: ${s.error}`
          : "not there yet";
      console.log(
        `[${attempt}/${POLLS}, ${seconds}s] build ${build}: ${state}`
      );
    }
  );
  const minutes = ((Date.now() - started) / 60000).toFixed(1);
  const reason = followUpNeeded(status);
  if (!reason) {
    summary(
      `Build ${build} is in App Store Connect (${status.processingState || "present"}) after ${minutes} minutes.`
    );
    return;
  }
  summary(`Confirm: ${reason}`);
  output("reason", reason);
  process.exitCode = 2;
}

function stepOutcomes() {
  const read = (name) => process.env[`OUTCOME_${name.toUpperCase()}`] || "";
  return Object.fromEntries(
    ["preflight", "signing", "archive", "upload", "confirm", "notes"].map(
      (name) => [name, read(name)]
    )
  );
}

function followUp() {
  const build = process.env.BUILD_NUMBER || "unknown";
  const tag = process.env.RELEASE_TAG || "";
  const steps = stepOutcomes();
  const { reason, action } = failureReason(steps, {
    tag,
    build,
    runId: process.env.GITHUB_RUN_ID,
    confirmReason: process.env.CONFIRM_REASON,
  });
  const files = existsSync("build") ? readdirSync("build") : [];
  const log = failedLog(steps, files);
  const item = ticket({
    runUrl: process.env.RUN_URL || "",
    tag,
    build,
    reason,
    action,
    logExcerpt: log ? logExcerpt(readFileSync(join("build", log), "utf8")) : "",
  });
  summary(`TestFlight follow-up: ${reason}`);
  const open = matchTicket(openTickets(), { tag, build });
  if (open) {
    comment(
      open.number,
      `Another run for ${tag || `build ${build}`} did not land.\n\n${item.body}`
    );
    console.log(`commented on #${open.number}`);
    return;
  }
  const file = join(tmpdir(), `tf-follow-${build}.md`);
  writeFileSync(file, item.body);
  console.log(
    gh(["issue", "create", "--title", item.title, "--body-file", file]).trim()
  );
}

/** A run that landed the build closes the ticket an earlier run opened for the same tag. */
function resolve() {
  const build = process.env.BUILD_NUMBER || "unknown";
  const tag = process.env.RELEASE_TAG || "";
  const open = matchTicket(openTickets(), { tag, build });
  if (!open) return;
  comment(
    open.number,
    `Build ${build} for ${tag || "this ref"} is in App Store Connect and with testers: ${process.env.RUN_URL || ""}`
  );
  gh(["issue", "close", String(open.number)], { stdio: "inherit" });
  summary(`Closed #${open.number}: ${tag || `build ${build}`} landed.`);
}

const commands = { preflight, exists, "follow-up": followUp, resolve, confirm };
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const run = commands[process.argv[2] || "confirm"];
  if (!run) {
    console.error(
      "usage: testflight-confirm.mjs [preflight|exists|confirm|follow-up|resolve]"
    );
    process.exit(2);
  }
  Promise.resolve(run()).catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

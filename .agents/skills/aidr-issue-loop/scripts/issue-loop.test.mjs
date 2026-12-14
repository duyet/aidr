import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  apply,
  ascKeyPem,
  buildTicket,
  checkDiff,
  claimedByPrs,
  crashTicket,
  DEPLOY_LAG_MS,
  DEPLOY_PATHS,
  deployLagCheck,
  doctorCheck,
  feedbackTicket,
  fingerprint,
  indexIssues,
  isWorktree,
  LABELS,
  labelsFor,
  masterHolder,
  monitorEvents,
  planCi,
  planLabels,
  planLaneIssues,
  planSmoke,
  planTickets,
  recent,
  selectQueue,
  writer,
} from "./issue-loop.mjs";

const issue = (number, title, state = "OPEN", labels = [], extra = {}) => ({
  number,
  title,
  state,
  labels: labels.map((name) => ({ name })),
  createdAt: `2026-11-${String(number % 28 || 1).padStart(2, "0")}T00:00:00Z`,
  ...extra,
});

const ticket = (key, dedupe = "all") => ({
  key,
  title: `[${key}] something broke`,
  body: "body",
  labels: ["bug", "source:testflight", "area:ios"],
  dedupe,
});

test("the title prefix is the dedupe key, also for older filers", () => {
  assert.equal(
    fingerprint("[bugsink AIDR-7] Telegram rejects"),
    "bugsink AIDR-7"
  );
  assert.equal(
    fingerprint("[testflight-upload 188] ios-v0.1.7 did not land"),
    "testflight-upload 188"
  );
  assert.equal(fingerprint("perf: serve story pages"), null);
});

test("a code-review finding keys on commit and file as one token", () => {
  const title = "[review 1a2b3c4/apps/web/worker/step.ts] drops the last row";
  assert.equal(fingerprint(title), "review 1a2b3c4/apps/web/worker/step.ts");
  // A key with a space between sha and file would not parse and never dedupe.
  assert.equal(fingerprint("[review 1a2b3c4 step.ts] x"), null);
  const index = indexIssues([
    { number: 5, title, state: "CLOSED", labels: [] },
  ]);
  const again = {
    key: fingerprint(title),
    title,
    body: "",
    labels: ["bug"],
    dedupe: "all",
  };
  assert.deepEqual(planTickets([again], index), []);
});

test("a finding that already has an issue files nothing new", () => {
  const index = indexIssues([
    issue(1, "[testflight-crash aa] crash", "OPEN", [
      "bug",
      "source:testflight",
      "area:ios",
    ]),
    issue(2, "[testflight-crash bb] crash", "CLOSED"),
  ]);
  const actions = planTickets(
    [ticket("testflight-crash aa"), ticket("testflight-crash bb")],
    index
  );
  assert.deepEqual(actions, []);
});

test("an open issue filed by an older script gains the loop's labels", () => {
  const actions = planLabels([
    issue(1198, "[testflight-upload 188] did not land"),
    issue(1200, "[testflight-upload 192] did not land", "OPEN", ["bug"]),
    issue(1201, "[ci-failure ios] ios is red on master"),
    issue(900, "[testflight-upload 100] did not land", "CLOSED"),
    issue(1144, "[bugsink AIDR-131] Telegram", "OPEN", ["bug"]),
  ]);
  assert.deepEqual(actions, [
    {
      type: "label",
      number: 1198,
      labels: ["bug", "source:testflight", "area:ios"],
    },
    { type: "label", number: 1200, labels: ["source:testflight", "area:ios"] },
    { type: "label", number: 1201, labels: ["bug", "source:ci", "area:ios"] },
  ]);
  assert.equal(labelsFor("bugsink AIDR-1"), null);
});

test("the same finding twice in one run is one issue", () => {
  const actions = planTickets(
    [ticket("testflight-crash cc"), ticket("testflight-crash cc")],
    indexIssues([])
  );
  assert.equal(actions.length, 1);
  assert.equal(actions[0].type, "create");
});

const run = (workflowName, conclusion, headSha, createdAt, extra = {}) => ({
  databaseId: 7,
  workflowName,
  status: "completed",
  conclusion,
  headSha,
  url: `https://github.com/duyet/aidr/actions/runs/${headSha}`,
  createdAt,
  ...extra,
});
const ciDeps = (text = "") => ({
  failedJobs: () => ["Lint, test, types: Test"],
  textOf: () => text,
});

test("red master CI files one issue per workflow, from the newest run", () => {
  const actions = planCi(
    [
      run("CI", "failure", "bbbbbbbb11", "2026-12-03T02:00:00Z"),
      run("CI", "success", "aaaaaaaa11", "2026-12-03T01:00:00Z"),
      run("Daily Reel", "failure", "cccccccc11", "2026-12-03T03:00:00Z"),
      run("ios", "cancelled", "dddddddd11", "2026-12-03T03:00:00Z"),
    ],
    indexIssues([]),
    ciDeps()
  );
  assert.equal(actions.length, 1);
  assert.equal(actions[0].type, "create");
  assert.equal(actions[0].title, "[ci-failure ci] CI is red on master");
  assert.deepEqual(actions[0].labels, ["bug", "source:ci", "area:ci"]);
  assert.match(actions[0].body, /Lint, test, types: Test/);
});

test("a red run with no failed job is rerun once, then filed if still red", () => {
  const noJobs = { failedJobs: () => [], textOf: () => "" };
  const first = [run("ios", "failure", "99999999aa", "2026-12-03T06:00:00Z")];
  const [rerun] = planCi(first, indexIssues([]), noJobs);
  assert.equal(rerun.type, "rerun");
  assert.equal(rerun.runId, 7);
  const second = [
    run("ios", "failure", "99999999aa", "2026-12-03T06:00:00Z", { attempt: 2 }),
  ];
  assert.equal(planCi(second, indexIssues([]), noJobs)[0].type, "create");
});

test("a red run that lists a failed job is filed without a rerun", () => {
  const [action] = planCi(
    [run("CI", "failure", "88888888aa", "2026-12-03T06:00:00Z")],
    indexIssues([]),
    ciDeps()
  );
  assert.equal(action.type, "create");
});

test("a red workflow with an open issue gets one comment per new commit", () => {
  const index = indexIssues([issue(50, "[ci-failure ci] CI is red on master")]);
  const red = [run("CI", "failure", "bbbbbbbb11", "2026-12-03T02:00:00Z")];
  assert.deepEqual(planCi(red, index, ciDeps("Still red at bbbbbbbb")), []);
  const [comment] = planCi(red, index, ciDeps("first at aaaaaaaa"));
  assert.equal(comment.type, "comment");
  assert.equal(comment.number, 50);
  assert.match(comment.body, /bbbbbbbb/);
});

test("a green run closes the open CI issue, and a closed one is filed again", () => {
  const open = indexIssues([issue(50, "[ci-failure ci] CI is red on master")]);
  const green = [run("CI", "success", "eeeeeeee11", "2026-12-03T04:00:00Z")];
  assert.equal(planCi(green, open, ciDeps())[0].type, "close");
  const closed = indexIssues([
    issue(50, "[ci-failure ci] CI is red on master", "CLOSED"),
  ]);
  const red = [run("CI", "failure", "ffffffff11", "2026-12-03T05:00:00Z")];
  assert.equal(planCi(red, closed, ciDeps())[0].type, "create");
});

test("the App Store key is read from ASC_KEY_P8_PATH, the name .env.local uses", () => {
  const files = { "/keys/AuthKey.p8": "pem-from-file" };
  const read = (path) => files[path] || "";
  assert.equal(
    ascKeyPem({ ASC_KEY_P8_PATH: "/keys/AuthKey.p8" }, read),
    "pem-from-file"
  );
  assert.equal(
    ascKeyPem({ ASC_KEY_PATH: "/keys/AuthKey.p8" }, read),
    "pem-from-file"
  );
  assert.equal(
    ascKeyPem(
      { ASC_KEY_P8: "inline", ASC_KEY_P8_PATH: "/keys/AuthKey.p8" },
      read
    ),
    "inline"
  );
  assert.equal(ascKeyPem({}, read), "");
  const home = [];
  ascKeyPem({ ASC_KEY_P8_PATH: "~/keys/AuthKey.p8" }, (path) =>
    home.push(path)
  );
  assert.ok(
    !home[0].startsWith("~"),
    "a leading ~ is expanded like sync-env does"
  );
});

const smoke = (id, ok, detail = [`${id} broke`]) => ({ id, ok, detail });
const DAY = "2026-12-03";

test("a failing smoke check files one issue, then one comment a day while red", () => {
  const [created] = planSmoke([smoke("health", false)], indexIssues([]), {
    textOf: () => "",
    day: DAY,
  });
  assert.equal(created.type, "create");
  assert.equal(fingerprint(created.title), "live-smoke health");
  assert.deepEqual(created.labels, ["bug", "source:monitor", "area:web"]);
  assert.match(created.body, /health broke/);

  const open = indexIssues([issue(70, created.title)]);
  assert.deepEqual(
    planSmoke([smoke("health", false)], open, {
      textOf: () => `First seen: ${DAY}`,
      day: DAY,
    }),
    []
  );
  const [comment] = planSmoke([smoke("health", false)], open, {
    textOf: () => "First seen: 2026-12-02",
    day: DAY,
  });
  assert.equal(comment.type, "comment");
  assert.equal(comment.number, 70);
});

test("a passing smoke check closes its open issue and files nothing", () => {
  const open = indexIssues([
    issue(71, "[live-smoke doctor] verify-aidr doctor fails on aidr.today"),
  ]);
  const [closed] = planSmoke([smoke("doctor", true, [])], open, {
    textOf: () => "",
    day: DAY,
  });
  assert.equal(closed.type, "close");
  assert.equal(closed.number, 71);
  assert.deepEqual(
    planSmoke([smoke("doctor", true, [])], indexIssues([]), {
      textOf: () => "",
      day: DAY,
    }),
    []
  );
});

test("doctor says which part failed, and unreadable output still fails", () => {
  const report = {
    ok: false,
    publicApi: { ok: true, url: "https://aidr.today/api/public", status: 200 },
    homepage: { url: "https://aidr.today/", status: 503 },
    pipeline: {
      warnings: ["summarize LLM chain down in 2 run(s) in the last 2h"],
    },
  };
  const red = doctorCheck(1, JSON.stringify(report));
  assert.equal(red.ok, false);
  assert.deepEqual(red.detail, [
    "homepage: https://aidr.today/ returned 503",
    "pipeline: summarize LLM chain down in 2 run(s) in the last 2h",
  ]);
  assert.equal(doctorCheck(0, JSON.stringify({ ok: true })).ok, true);
  assert.equal(doctorCheck(null, "").ok, false);
});

test("the monitor wakes once per red commit and once a day per red smoke check", () => {
  const events = monitorEvents(
    [
      run("ios", "failure", "abcdef0011", "2026-12-03T02:00:00Z"),
      run("Deploy Web Worker", "success", "abcdef0011", "2026-12-03T02:00:00Z"),
    ],
    [smoke("health", true, []), smoke("doctor", false, ["pipeline: down"])],
    DAY
  );
  assert.deepEqual(
    events.map((event) => event.id),
    ["ci-failure ios@abcdef00", `live-smoke doctor@${DAY}`]
  );
});

test("dry run never reaches GitHub, labels included", () => {
  const calls = [];
  const lines = [];
  const w = writer({
    dryRun: true,
    run: (args) => calls.push(args),
    log: (line) => lines.push(line),
  });
  apply(
    [
      {
        type: "create",
        title: "[ci-failure ci] x",
        body: "b",
        labels: ["source:ci"],
      },
      { type: "comment", number: 1, body: "b" },
      { type: "close", number: 2, body: "b" },
      { type: "label", number: 3, labels: ["area:ios"] },
    ],
    w,
    () => {}
  );
  assert.equal(calls.length, 0);
  assert.equal(lines.length, Object.keys(LABELS).length + 4);
  assert.ok(lines.every((line) => line.startsWith("DRY_RUN gh ")));
});

test("every run creates the loop's own labels, even with nothing to file", () => {
  const calls = [];
  apply(
    [],
    writer({ dryRun: false, run: (args) => calls.push(args) }),
    () => {}
  );
  const created = calls.map((args) => args[2]);
  for (const label of [
    "auto-fix",
    "auto-fix:wip",
    "auto-fix:failed",
    "needs-owner",
  ]) {
    assert.ok(created.includes(label), label);
  }
  assert.ok(calls.every((args) => args.includes("--force")));
});

test("a live write sends the body on stdin, not on the command line", () => {
  const calls = [];
  const w = writer({
    dryRun: false,
    run: (args, input) => calls.push({ args, input }),
  });
  w.create({ title: "t", body: "secret-free body", labels: ["bug"] });
  assert.deepEqual(calls[0].args.slice(0, 2), ["issue", "create"]);
  assert.ok(calls[0].args.includes("-"));
  assert.equal(calls[0].input, "secret-free body");
});

test("tester feedback is one issue per submission, without addresses", () => {
  const item = feedbackTicket({
    id: "AbC123",
    attributes: {
      createdDate: "2026-12-01T00:00:00Z",
      comment: "Text overlaps the header, write me at tester@example.com",
      deviceModel: "iPhone17,1",
    },
  });
  assert.equal(item.key, "testflight-feedback AbC123");
  assert.equal(fingerprint(item.title), item.key);
  assert.doesNotMatch(item.title + item.body, /example\.com/);
  assert.equal(
    recent("2026-12-01T00:00:00Z", Date.parse("2026-12-03T00:00:00Z")),
    true
  );
  assert.equal(
    recent("2026-10-01T00:00:00Z", Date.parse("2026-12-03T00:00:00Z")),
    false
  );
});

test("a failed App Store build keeps the ios.yml title, so both filers dedupe", () => {
  const item = buildTicket({
    attributes: { version: "193", processingState: "INVALID" },
  });
  assert.equal(item.key, "testflight-upload 193");
  assert.equal(fingerprint(item.title), item.key);
  assert.match(item.body, /INVALID/);
  const crash = crashTicket({
    key: "abc",
    title: "[testflight-crash abc] x",
    body: "",
  });
  assert.equal(fingerprint(crash.title), crash.key);
});

test("the queue skips claimed, owner-held and untriaged issues", () => {
  const issues = [
    issue(10, "old fix", "OPEN", ["auto-fix"]),
    issue(11, "red ci", "OPEN", ["auto-fix", "source:ci"]),
    issue(12, "resumed", "OPEN", ["auto-fix", "auto-fix:wip"]),
    issue(13, "has a PR", "OPEN", ["auto-fix"]),
    issue(14, "owner call", "OPEN", ["bug", "needs-owner"]),
    issue(15, "new bug", "OPEN", ["bug"]),
    issue(16, "assigned bug", "OPEN", ["bug"], { assignees: [{ login: "x" }] }),
    issue(17, "feature idea", "OPEN", []),
  ];
  const prs = [
    { title: "fix: thing", body: "Fixes #13", headRefName: "fix/x" },
  ];
  const { ready, triage } = selectQueue(issues, prs, 3);
  assert.deepEqual(
    ready.map((i) => i.number),
    [12, 11, 10]
  );
  assert.deepEqual(
    triage.map((i) => i.number),
    [15]
  );
  assert.deepEqual(
    [...claimedByPrs([{ title: "", body: "", headRefName: "fix/issue-42" }])],
    [42]
  );
});

test("the guard refuses what the loop must never ship", () => {
  const blocked = [
    "apps/web/migrations/0090_x.sql",
    "apps/web/wrangler.toml",
    "apps/web/ALGORITHM.md",
    "apps/web/src/content/releases/algorithm.ts",
    "apps/web/worker/ranking.ts",
    "apps/web/worker/llm.ts",
    "apps/web/worker/ingest/score.ts",
    "apps/web/worker/jev-panel/core.ts",
    ".release-please-manifest.json",
    "apps/web/CHANGELOG.md",
    ".env.local",
    ".github/workflows/deploy-web.yml",
    ".agents/skills/aidr-issue-loop/SKILL.md",
  ];
  for (const path of blocked) {
    assert.equal(checkDiff(`1\t1\t${path}`).length, 1, path);
  }
  assert.deepEqual(
    checkDiff(
      "10\t2\tapps/web/src/routes/index.tsx\n5\t0\tapps/web/src/routes/index.test.tsx"
    ),
    []
  );
});

test("the guard keeps fixes small and non-empty", () => {
  assert.equal(checkDiff("").length, 1);
  const wide = Array.from(
    { length: 13 },
    (_, i) => `1\t0\tapps/web/src/f${i}.ts`
  ).join("\n");
  assert.match(checkDiff(wide)[0], /13 files/);
  assert.match(checkDiff("300\t200\tapps/web/src/a.ts")[0], /500 lines/);
});

test("ship-root finds who holds master", () => {
  const porcelain = [
    "worktree /repo",
    "HEAD 1",
    "branch refs/heads/integ/trial",
    "",
    "worktree /repo/.claude/worktrees/issue-loop",
    "HEAD 2",
    "branch refs/heads/master",
    "",
  ].join("\n");
  assert.equal(masterHolder(porcelain), "/repo/.claude/worktrees/issue-loop");
  assert.equal(masterHolder("worktree /repo\nHEAD 1\ndetached\n"), null);
  assert.equal(
    isWorktree(porcelain, "/repo/.claude/worktrees/issue-loop"),
    true
  );
  assert.equal(isWorktree(porcelain, "/repo/.claude/worktrees/issue"), false);
});

const NOW = Date.parse("2026-12-04T12:00:00Z");
const lagFacts = (over = {}) => ({
  masterSha: "bbbbbbbb11",
  lastGreenSha: "aaaaaaaa11",
  pendingSinceMs: NOW - 2 * 60 * 60 * 1000,
  now: NOW,
  latest: {
    status: "completed",
    conclusion: "failure",
    headSha: "bbbbbbbb11",
    url: "u",
  },
  ...over,
});

test("deploy lag: an undeployed code change older than an hour is red and says how old", () => {
  const check = deployLagCheck(lagFacts());
  assert.equal(check.ok, false);
  assert.equal(check.id, "deploy-lag");
  assert.match(check.detail[0], /bbbbbbbb.*aaaaaaaa/);
  assert.match(check.detail[1], /120 min/);
  assert.match(check.detail[2], /failure/);
  const [created] = planSmoke([check], indexIssues([]), {
    textOf: () => "",
    day: "2026-12-04",
  });
  assert.equal(fingerprint(created.title), "live-smoke deploy-lag");
  assert.match(created.title, /production is behind master/);
  assert.deepEqual(created.labels, ["bug", "source:monitor", "area:web"]);
  assert.match(created.body, /gh workflow run deploy-web.yml/);
});

test("deploy lag: within the hour, deployed, or docs-only pushes are green", () => {
  assert.equal(
    deployLagCheck(lagFacts({ pendingSinceMs: NOW - (DEPLOY_LAG_MS - 1) })).ok,
    true
  );
  assert.equal(
    deployLagCheck(lagFacts({ pendingSinceMs: NOW - DEPLOY_LAG_MS })).ok,
    true
  );
  assert.equal(deployLagCheck(lagFacts({ pendingSinceMs: null })).ok, true);
  assert.equal(
    deployLagCheck(lagFacts({ lastGreenSha: "bbbbbbbb11" })).ok,
    true
  );
  assert.equal(deployLagCheck(lagFacts({ lastGreenSha: null })).ok, true);
});

test("deploy lag closes its issue once the deploy catches up", () => {
  const open = indexIssues([
    issue(90, "[live-smoke deploy-lag] production is behind master"),
  ]);
  const [closed] = planSmoke(
    [deployLagCheck(lagFacts({ pendingSinceMs: null }))],
    open,
    {
      textOf: () => "",
      day: "2026-12-04",
    }
  );
  assert.equal(closed.type, "close");
  assert.equal(closed.number, 90);
});

test("the deploy-lag path list is the one deploy-web.yml triggers on", () => {
  const yml = readFileSync(
    new URL("../../../../.github/workflows/deploy-web.yml", import.meta.url),
    "utf8"
  );
  const push = yml.slice(
    yml.indexOf("paths:"),
    yml.indexOf("workflow_dispatch")
  );
  const paths = [...push.matchAll(/- "([^"]+)"/g)].map((m) =>
    m[1].replace(/\/\*\*$/, "")
  );
  assert.deepEqual(DEPLOY_PATHS, paths);
});

const planned = (branch, action, ci = "green", sha = "abcdef0123") => ({
  branch,
  action,
  ci,
  sha,
});

test("a red lane files one issue, then one comment per new failing commit", () => {
  const [created] = planLaneIssues(
    [planned("feat/a", "fix", "red")],
    indexIssues([]),
    { textOf: () => "" }
  );
  assert.equal(created.type, "create");
  assert.equal(fingerprint(created.title), "lane-red feat/a");
  assert.deepEqual(created.labels, ["bug", "source:lanes", "area:ci"]);
  const open = indexIssues([issue(5, created.title)]);
  assert.deepEqual(
    planLaneIssues([planned("feat/a", "fix", "red")], open, {
      textOf: () => "sha abcdef01",
    }),
    []
  );
  const [comment] = planLaneIssues(
    [planned("feat/a", "fix", "red", "1234567890")],
    open,
    { textOf: () => "sha abcdef01" }
  );
  assert.equal(comment.type, "comment");
});

test("a lane-red issue closes when the branch is green again or gone", () => {
  const open = indexIssues([issue(6, "[lane-red feat/a] feat/a cannot ship")]);
  assert.equal(
    planLaneIssues([planned("feat/a", "ship")], open, { textOf: () => "" })[0]
      .type,
    "close"
  );
  assert.equal(planLaneIssues([], open, { textOf: () => "" })[0].type, "close");
});

test("a lane-fail issue (conflict, red pnpm ship) survives CI turning green and closes only when the branch lands", () => {
  const open = indexIssues([issue(7, "[lane-fail feat/a] feat/a cannot ship")]);
  assert.deepEqual(
    planLaneIssues([planned("feat/a", "ship")], open, { textOf: () => "" }),
    []
  );
  assert.equal(planLaneIssues([], open, { textOf: () => "" })[0].type, "close");
  const [created] = planLaneIssues([], indexIssues([]), {
    textOf: () => "",
    extra: [{ branch: "feat/a", sha: "abcdef0123", detail: "merge conflict" }],
  });
  assert.equal(fingerprint(created.title), "lane-fail feat/a");
  assert.match(created.body, /merge conflict/);
});

test("the only merge the script can make is the iOS release PR", () => {
  const calls = [];
  const w = writer({
    dryRun: false,
    run: (args) => {
      calls.push(args);
      return "";
    },
  });
  const prs = {
    web: {
      number: 1,
      title: "chore(web): release 0.1.23",
      headRefName: "release-please--branches--master--components--web",
    },
    ext: {
      number: 2,
      title: "chore(extension): release 0.1.30",
      headRefName: "release-please--branches--master--components--aidr",
    },
    email: {
      number: 3,
      title: "chore(email): release 0.1.2",
      headRefName: "release-please--branches--master--components--email",
    },
    main: {
      number: 4,
      title: "chore(main): release 1.0.0",
      headRefName: "release-please--branches--master",
    },
    feat: { number: 5, title: "feat(ios): x", headRefName: "feat/ios-x" },
  };
  for (const pr of Object.values(prs))
    assert.throws(() => w.mergeIosRelease(pr), /not the iOS release PR/);
  assert.deepEqual(calls, []);
  w.mergeIosRelease({
    number: 9,
    title: "chore(ios): release 0.1.13",
    headRefName: "release-please--branches--master--components--ios",
  });
  assert.deepEqual(calls[0].slice(0, 3), ["pr", "merge", "9"]);
  const lines = [];
  writer({ dryRun: true, log: (l) => lines.push(l) }).mergeIosRelease({
    number: 9,
    title: "chore(ios): release 0.1.13",
    headRefName: "release-please--branches--master--components--ios",
  });
  assert.match(lines[0], /^DRY_RUN gh pr merge 9/);
});

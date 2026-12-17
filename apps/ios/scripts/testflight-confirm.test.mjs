import assert from "node:assert/strict";
import test from "node:test";
import {
  failedLog,
  failureReason,
  followUpNeeded,
  logExcerpt,
  matchTicket,
  preflightProblems,
  ticket,
  WAIT_MINUTES,
  waitForBuild,
} from "./testflight-confirm.mjs";

const manualProject = [
  "    MARKETING_VERSION: 0.1.10 # x-release-please-version",
  "          CODE_SIGN_STYLE: Manual",
  "          PROVISIONING_PROFILE_SPECIFIER: $(AIDR_PROFILE)",
].join("\n");

test("a build Apple is still processing does not need a ticket", () => {
  assert.equal(
    followUpNeeded({ found: true, processingState: "PROCESSING" }),
    null
  );
  assert.equal(followUpNeeded({ found: true, processingState: "VALID" }), null);
});

test("a missing or rejected build needs a ticket", () => {
  assert.match(
    followUpNeeded({ found: false, processingState: "" }),
    /no build/
  );
  assert.match(
    followUpNeeded({ found: true, processingState: "FAILED" }),
    /FAILED/
  );
});

test("a build that appears after the upload returns is accepted", async () => {
  let calls = 0;
  const status = await waitForBuild(async () => {
    calls += 1;
    return calls < 3
      ? { found: false, processingState: "" }
      : { found: true, processingState: "VALID" };
  });
  assert.equal(status.processingState, "VALID");
  assert.equal(calls, 3);
});

// 0.1.5, 0.1.7 and 0.1.10 uploaded fine, and a 3 minute confirm reported
// them missing. 0.1.48's build record appeared 24 minutes after the upload
// returned, so the wait has to cover that.
test("the confirm waits well past the time Apple has needed", () => {
  assert.ok(WAIT_MINUTES >= 45, `waits only ${WAIT_MINUTES} minutes`);
});

test("an App Store Connect error mid-wait is asked again, not fatal", async () => {
  let calls = 0;
  const status = await waitForBuild(async () => {
    calls += 1;
    if (calls === 1) throw new Error("/v1/builds -> 503");
    return { found: true, processingState: "PROCESSING" };
  });
  assert.equal(status.found, true);
  assert.equal(calls, 2);
});

test("an INVALID build stops the wait at once", async () => {
  let calls = 0;
  const status = await waitForBuild(async () => {
    calls += 1;
    return { found: true, processingState: "INVALID" };
  }, 5);
  assert.equal(calls, 1);
  assert.match(followUpNeeded(status), /INVALID/);
});

test("preflight accepts a tag whose project.yml matches and signs manually", () => {
  assert.deepEqual(preflightProblems("ios-v0.1.10", manualProject), []);
  assert.deepEqual(preflightProblems("", "anything"), []);
});

test("preflight refuses a tag that would ship the wrong version", () => {
  const [problem] = preflightProblems("ios-v0.1.9", manualProject);
  assert.match(problem, /0\.1\.9.*0\.1\.10/);
});

// ios-v0.1.7 and ios-v0.1.8 use automatic signing, which hit Apple's
// certificate cap in runs 188 and 192.
test("preflight refuses a tag from before manual signing", () => {
  const problems = preflightProblems(
    "ios-v0.1.8",
    "    MARKETING_VERSION: 0.1.8 # x-release-please-version\n"
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0], /manual signing/);
});

test("a failed archive tells the next agent to re-ship with the current workflow", () => {
  const { reason, action } = failureReason(
    { preflight: "success", signing: "success", archive: "failure" },
    { tag: "ios-v0.1.10", build: "213", runId: "9" }
  );
  assert.match(reason, /archive/);
  assert.match(
    action,
    /--ref master -f release_tag=ios-v0\.1\.10 -f upload_only=true/
  );
});

test("a confirm timeout says to re-run, which skips the upload", () => {
  const { reason, action } = failureReason(
    {
      preflight: "success",
      signing: "success",
      archive: "success",
      upload: "success",
      confirm: "failure",
    },
    { tag: "ios-v0.1.10", build: "213", runId: "47048570347" }
  );
  assert.match(reason, /no build/);
  assert.match(action, /gh run rerun 47048570347 --failed/);
  assert.match(action, /skips the archive and the upload/);
});

test("a rejected build points at Apple's email, not a rerun", () => {
  const { action } = failureReason(
    { confirm: "failure" },
    {
      tag: "ios-v0.1.10",
      build: "213",
      confirmReason: "Apple marked the build INVALID.",
    }
  );
  assert.match(action, /ITMS/);
  assert.doesNotMatch(action, /rerun/);
});

test("a failed tester step is named, so nobody re-uploads", () => {
  const { reason } = failureReason(
    {
      preflight: "success",
      upload: "success",
      confirm: "success",
      notes: "failure",
    },
    { tag: "ios-v0.1.10", build: "213" }
  );
  assert.match(reason, /Build 213 is in App Store Connect/);
});

test("the ticket tells the next agent where to look and what to run", () => {
  const item = ticket({
    runUrl: "https://github.com/duyet/aidr/actions/runs/1",
    tag: "ios-v0.1.4",
    build: "160",
    reason: "The upload timed out.",
    action: "Re-run the failed jobs.",
    logExcerpt: "error: exportArchive The request timed out.\nnoise",
  });
  assert.equal(item.title, "[testflight-upload 160] ios-v0.1.4 did not land");
  assert.match(item.body, /Re-run the failed jobs/);
  assert.match(item.body, /PROCESSING or VALID/);
  assert.match(item.body, /timed out/);
  assert.equal(
    logExcerpt("ok\nerror: exportArchive The request timed out."),
    "error: exportArchive The request timed out."
  );
});

// #1197 and #1198 were two tickets for ios-v0.1.7 (builds 187 and 188).
test("a second failed run for the same tag finds the first ticket", () => {
  const issues = [
    { number: 1, title: "[testflight-upload 213] ios-v0.1.10 did not land" },
    { number: 2, title: "[testflight-upload 187] ios-v0.1.7 did not land" },
  ];
  assert.equal(
    matchTicket(issues, { tag: "ios-v0.1.7", build: "188" }).number,
    2
  );
  assert.equal(matchTicket(issues, { tag: "ios-v0.1.1", build: "5" }), null);
  assert.equal(matchTicket(issues, { tag: "", build: "213" }).number, 1);
});

test("the excerpt comes from the step that failed", () => {
  const files = ["archive.log", "upload-1.log", "upload-2.log"];
  assert.equal(failedLog({ archive: "failure" }, files), "archive.log");
  assert.equal(
    failedLog({ archive: "success", upload: "failure" }, files),
    "upload-2.log"
  );
  assert.equal(failedLog({ signing: "failure" }, []), null);
});

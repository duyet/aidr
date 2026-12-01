import assert from "node:assert/strict";
import test from "node:test";
import {
  followUpNeeded,
  logExcerpt,
  ticket,
  waitForBuild,
} from "./testflight-confirm.mjs";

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

test("the ticket tells the next agent where to look and what to re-run", () => {
  const item = ticket({
    runUrl: "https://github.com/duyet/aidr/actions/runs/1",
    tag: "ios-v0.1.4",
    build: "160",
    reason: "The upload timed out.",
    logExcerpt: "error: exportArchive The request timed out.\nnoise",
  });
  assert.equal(item.title, "[testflight-upload 160] ios-v0.1.4 did not land");
  assert.match(item.body, /upload_only=true/);
  assert.match(item.body, /PROCESSING or VALID/);
  assert.match(item.body, /timed out/);
  assert.equal(
    logExcerpt("ok\nerror: exportArchive The request timed out."),
    "error: exportArchive The request timed out."
  );
});

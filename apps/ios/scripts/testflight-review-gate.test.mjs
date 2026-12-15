import assert from "node:assert/strict";
import test from "node:test";
import {
  QUIET_MS,
  countFeedbackSince,
  doneAtFromRuns,
  pickCandidate,
  reviewGateDecision,
} from "./testflight-review-gate.mjs";

const done = "2026-12-15T12:00:00.000Z";
const at = (minutes) => new Date(Date.parse(done) + minutes * 60_000);

const build = (over = {}) => ({
  id: "B",
  build: "600",
  version: "0.1.44",
  processing: "VALID",
  internal: "IN_BETA_TESTING",
  uploaded: done,
  ...over,
});

test("a build testers cannot open yet is not a candidate", () => {
  assert.deepEqual(pickCandidate([]), { wait: "no TestFlight build yet" });
  const waiting = pickCandidate([
    build({ processing: "PROCESSING", internal: null }),
  ]);
  assert.match(waiting.wait, /PROCESSING/);
  assert.equal(pickCandidate([build()]).build.build, "600");
});

test("the quiet clock starts when the TestFlight workflow finishes", () => {
  const runs = [
    {
      conclusion: "success",
      headBranch: "ios-v0.1.43",
      updatedAt: "2026-12-15T11:00:00.000Z",
      displayTitle: "ios",
    },
    {
      conclusion: "success",
      headBranch: "ios-v0.1.44",
      updatedAt: done,
      displayTitle: "ios",
    },
    {
      conclusion: "failure",
      headBranch: "ios-v0.1.44",
      updatedAt: "2026-12-15T13:00:00.000Z",
      displayTitle: "ios",
    },
  ];
  assert.equal(doneAtFromRuns(runs, "0.1.44"), done);
  assert.equal(doneAtFromRuns(runs, "0.1.45"), null);
});

test("only feedback after TestFlight finished counts", () => {
  assert.equal(
    countFeedbackSince(
      ["2026-12-15T11:00:00.000Z", "2026-12-15T12:05:00.000Z"],
      done
    ),
    1
  );
  assert.equal(countFeedbackSince([], done), 0);
});

test("thirty quiet minutes submits, feedback or an in-flight version holds", () => {
  const base = { doneAt: done, feedbackCount: 0, editable: true };
  assert.equal(
    reviewGateDecision({ ...base, now: at(10) }).action,
    "wait"
  );
  assert.equal(
    reviewGateDecision({ ...base, now: at(30) }).action,
    "submit"
  );
  assert.match(
    reviewGateDecision({ ...base, now: at(30) }).reason,
    /30 minutes/
  );
  assert.equal(
    reviewGateDecision({ ...base, now: at(40), feedbackCount: 1 }).action,
    "hold"
  );
  assert.equal(
    reviewGateDecision({ ...base, now: at(40), inFlight: true }).action,
    "wait"
  );
  assert.equal(
    reviewGateDecision({ ...base, now: at(40), alreadySent: true }).action,
    "skip"
  );
  assert.equal(
    reviewGateDecision({ ...base, now: at(40), editable: false }).action,
    "prepare"
  );
  assert.equal(reviewGateDecision({ now: at(40) }).action, "wait");
  assert.equal(QUIET_MS, 30 * 60 * 1000);
});

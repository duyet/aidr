import assert from "node:assert/strict";
import test from "node:test";
import {
  QUIET_MS,
  canReplace,
  describeInFlight,
  withdrawSubmission,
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

const sentAt = (minutesAgo) =>
  new Date(Date.parse(done) - minutesAgo * 60_000).toISOString();
const manual = {
  enabled: true,
  event: "workflow_dispatch",
  now: new Date(done),
  inFlight: ["WAITING_FOR_REVIEW"],
  submittedAt: sentAt(60),
};

test("replace is allowed only for a fresh waiting version on a manual run", () => {
  assert.equal(canReplace(manual).ok, true);
  assert.equal(canReplace({ ...manual, submittedAt: sentAt(23 * 60 + 59) }).ok, true);
});

test("replace refuses each unsafe case", () => {
  const no = (over, re) => {
    const r = canReplace({ ...manual, ...over });
    assert.equal(r.ok, false);
    assert.match(r.reason, re);
  };
  no({ enabled: false }, /off/);
  no({ event: "schedule" }, /manual/);
  no({ event: undefined }, /manual/);
  no({ inFlight: ["IN_REVIEW"] }, /IN_REVIEW/);
  no({ inFlight: ["PENDING_DEVELOPER_RELEASE"] }, /not waiting/);
  no({ inFlight: [] }, /found 0/);
  no({ inFlight: ["WAITING_FOR_REVIEW", "IN_REVIEW"] }, /found 2/);
  no({ submittedAt: sentAt(24 * 60) }, /24h/);
  no({ submittedAt: sentAt(30 * 60) }, /24h/);
  no({ submittedAt: null }, /unknown/);
  no({ submittedAt: "junk" }, /unknown/);
});

test("the gate replaces only when replace is ok, after the quiet rules", () => {
  const base = { doneAt: done, now: at(40), feedbackCount: 0, inFlight: true, editable: true };
  const ok = canReplace(manual);
  assert.equal(reviewGateDecision({ ...base, replace: ok }).action, "replace");
  // the schedule passes a refused replace: it waits, and says why
  const sched = reviewGateDecision({
    ...base,
    replace: canReplace({ ...manual, event: "schedule" }),
  });
  assert.equal(sched.action, "wait");
  assert.match(sched.reason, /not replacing/);
  assert.equal(reviewGateDecision(base).action, "wait");
  // feedback and the quiet period still come first
  assert.equal(
    reviewGateDecision({ ...base, replace: ok, feedbackCount: 1 }).action,
    "hold"
  );
  assert.equal(
    reviewGateDecision({ ...base, replace: ok, now: at(5) }).action,
    "wait"
  );
  assert.equal(
    reviewGateDecision({ ...base, replace: ok, alreadySent: true }).action,
    "skip"
  );
});

test("the log line names version, state and UTC time only", () => {
  assert.equal(
    describeInFlight("0.1.44", "WAITING_FOR_REVIEW", done),
    "with Apple: version 0.1.44, state WAITING_FOR_REVIEW, submitted 2026-12-15T12:00:00.000Z (UTC)"
  );
  assert.match(describeInFlight("0.1.44", "IN_REVIEW", null), /unknown/);
});

test("withdrawing sends canceled true and waits for CANCELING to end", async () => {
  const calls = [];
  const states = ["CANCELING", "COMPLETING"];
  const asc = async (method, path, body) => {
    calls.push([method, path, body]);
    if (method === "GET") return { data: { attributes: { state: states.shift() } } };
    return {};
  };
  const state = await withdrawSubmission(asc, "S1", { sleep: async () => {}, log: () => {} });
  assert.equal(state, "COMPLETING");
  assert.deepEqual(calls[0], [
    "PATCH",
    "/v1/reviewSubmissions/S1",
    { data: { type: "reviewSubmissions", id: "S1", attributes: { canceled: true } } },
  ]);
  const stuck = async (method) =>
    method === "GET" ? { data: { attributes: { state: "CANCELING" } } } : {};
  await assert.rejects(
    withdrawSubmission(stuck, "S1", { sleep: async () => {}, tries: 2, log: () => {} }),
    /did not finish/
  );
});

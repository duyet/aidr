import assert from "node:assert/strict";
import test from "node:test";
import {
  bareSubject,
  ciState,
  classifyLane,
  laneEvents,
  planLanes,
} from "./lanes.mjs";

const lane = (over = {}) => ({
  branch: "feat/x",
  sha: "abcdef0123456789",
  ahead: 2,
  ageMin: 45,
  ci: "green",
  busy: false,
  unrelated: false,
  touchesIos: false,
  ...over,
});

test("ciState: any red run is red, any unfinished run is running, runs of other commits do not count", () => {
  const ok = { headSha: "a", status: "completed", conclusion: "success" };
  assert.equal(ciState([], "a"), "none");
  assert.equal(ciState([{ ...ok, headSha: "b" }], "a"), "none");
  assert.equal(ciState([ok], "a"), "green");
  assert.equal(ciState([ok, { ...ok, conclusion: "failure" }], "a"), "red");
  assert.equal(
    ciState([ok, { ...ok, status: "in_progress", conclusion: "" }], "a"),
    "running"
  );
  assert.equal(ciState([{ ...ok, conclusion: "cancelled" }], "a"), "none");
});

test("a green lane idle for 30 minutes ships; a younger one waits", () => {
  assert.equal(classifyLane(lane()).action, "ship");
  assert.equal(classifyLane(lane({ ageMin: 29 })).action, "wait");
  assert.equal(classifyLane(lane({ ageMin: 30 })).action, "ship");
});

test("work in progress is never shipped: a dirty or live worktree, or CI still running", () => {
  assert.equal(classifyLane(lane({ busy: true })).action, "wait");
  assert.equal(classifyLane(lane({ ci: "running" })).action, "wait");
});

test("a red lane is for the fix issue, never for shipping", () => {
  assert.equal(classifyLane(lane({ ci: "red" })).action, "fix");
});

test("a stale lane or one with no common history is left alone even when its CI is green or red", () => {
  assert.equal(classifyLane(lane({ ageMin: 4 * 24 * 60 })).action, "wait");
  assert.equal(
    classifyLane(lane({ ageMin: 4 * 24 * 60, ci: "red" })).action,
    "wait"
  );
  assert.equal(classifyLane(lane({ unrelated: true })).action, "wait");
  assert.equal(classifyLane(lane({ ahead: 51 })).action, "wait");
});

test("iOS work with no CI goes through the iOS drive; other work with no CI relies on pnpm ship", () => {
  assert.equal(
    classifyLane(lane({ ci: "none", touchesIos: true })).action,
    "verify-ios"
  );
  assert.equal(classifyLane(lane({ ci: "none" })).action, "ship");
  assert.equal(
    classifyLane(lane({ ci: "green", touchesIos: true })).action,
    "ship"
  );
});

test("lanes ship oldest first and the watch event carries the dry-run flag and a per-day id", () => {
  const planned = planLanes([
    lane({ branch: "feat/new", ageMin: 60 }),
    lane({ branch: "feat/old", ageMin: 600 }),
    lane({ branch: "feat/red", ci: "red" }),
    lane({ branch: "feat/wait", ageMin: 1 }),
  ]);
  const events = laneEvents(planned, "2026-12-04", true);
  assert.deepEqual(
    events.map((e) => e.branch),
    ["feat/old", "feat/new"]
  );
  assert.equal(events[0].id, "lane feat/old@abcdef01:2026-12-04");
  assert.equal(events[0].dryRun, true);
});

test("a squash-merge suffix does not hide a landed subject", () => {
  assert.equal(bareSubject("fix(web): a thing (#1219)"), "fix(web): a thing");
  assert.equal(bareSubject("fix(web): a thing"), "fix(web): a thing");
});

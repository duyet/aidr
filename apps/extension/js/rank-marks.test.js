import assert from "node:assert/strict";
import test from "node:test";
import { rankMarks } from "./rank-marks.js";

test("the first list is quiet", () => {
  assert.equal(rankMarks([], ["a"]).size, 0);
});

test("a new id and a climb into the top five are marked", () => {
  const marks = rankMarks(["a", "b", "c", "d", "e", "f"], ["f", "a", "g"]);
  assert.equal(marks.get("g"), "new");
  assert.equal(marks.get("f"), "up");
  assert.equal(marks.has("a"), false);
});

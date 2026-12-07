import assert from "node:assert/strict";
import test from "node:test";
import { parseTsv, sumByDay } from "./asc-analytics.mjs";

const tsv = [
  "Date\tEvent\tCounts",
  "2026-12-05\tInstall\t4",
  "2026-12-05\tInstall\t3",
  "2026-12-05\tDelete\t1",
  "2026-12-06\tInstall\t2",
].join("\n");

test("a day's installs add up across territories and deletions stay apart", () => {
  const out = sumByDay(parseTsv(tsv), "Counts");
  assert.deepEqual(out["2026-12-05"], { Install: 7, Delete: 1 });
  assert.deepEqual(out["2026-12-06"], { Install: 2 });
});

test("rows without a date are ignored, not counted as a day", () => {
  assert.deepEqual(sumByDay([{ Counts: "9" }], "Counts"), {});
});

import { describe, expect, it } from "vitest";
import { planRelatedWrites, type RelatedRow } from "../related/step.js";

const row = (
  itemId: string,
  relatedId: string,
  score: number,
  reason: RelatedRow["reason"] = "follow_up"
): RelatedRow => ({ itemId, relatedId, reason, org: null, score });

const stored = (n: number) =>
  Array.from({ length: n }, (_, i) => row("a", `r${i}`, 10 - i));

describe("planRelatedWrites", () => {
  it("writes every match when nothing is stored", () => {
    const matched = [row("a", "b", 5), row("b", "a", 5)];
    expect(planRelatedWrites([], matched, 8)).toEqual({
      upserts: matched,
      deletes: [],
    });
  });

  it("writes nothing for a replay of what is stored", () => {
    const rows = [row("a", "b", 5), row("a", "c", 4)];
    expect(planRelatedWrites(rows, rows, 8)).toEqual({
      upserts: [],
      deletes: [],
    });
  });

  it("rewrites only the match whose score, reason or org changed", () => {
    const had = [row("a", "b", 5), row("a", "c", 4)];
    const next = [row("a", "b", 5), { ...row("a", "c", 4), org: "OpenAI" }];
    expect(planRelatedWrites(had, next, 8).upserts).toEqual([next[1]]);
  });

  it("sends no match that would be pruned in the same batch", () => {
    const plan = planRelatedWrites(stored(8), [row("a", "new", 0.5)], 8);
    expect(plan).toEqual({ upserts: [], deletes: [] });
  });

  it("replaces the worst stored row when a better match arrives", () => {
    const better = row("a", "new", 9.5);
    const plan = planRelatedWrites(stored(8), [better], 8);
    expect(plan.upserts).toEqual([better]);
    expect(plan.deletes).toEqual([{ itemId: "a", relatedId: "r7" }]);
  });

  it("breaks a score tie by related id, as the SQL prune did", () => {
    const tied = row("a", "r0x", 3);
    const had = stored(7).concat(row("a", "r9", 3));
    const plan = planRelatedWrites(had, [tied], 8);
    expect(plan.upserts).toEqual([tied]);
    expect(plan.deletes).toEqual([{ itemId: "a", relatedId: "r9" }]);
  });

  it("trims a story that already holds more than the limit", () => {
    const plan = planRelatedWrites(stored(10), [row("a", "r0", 10)], 8);
    expect(plan.deletes.map((d) => d.relatedId)).toEqual(["r8", "r9"]);
  });

  it("leaves a story with no new match alone", () => {
    expect(
      planRelatedWrites(stored(10), [row("b", "a", 5)], 8).deletes
    ).toEqual([]);
  });
});

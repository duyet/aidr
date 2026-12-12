import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  DANGLING_MERGES_SQL,
  danglingMergesFromRows,
  evaluateDanglingMerges,
} from "../dangling-merges.js";
import { DANGLING_MERGE_KEY } from "../owner-alerts.js";

const found = (total: number) => ({
  total,
  sample: [
    { id: "a".repeat(64), sourceId: "huggingnews", duplicateOf: "abc123" },
  ],
});

describe("evaluateDanglingMerges", () => {
  it("alerts once a recent merge points at no item", () => {
    const issues = evaluateDanglingMerges(found(2), new Set());
    expect(issues.map((i) => i.key)).toEqual([DANGLING_MERGE_KEY]);
    expect(issues[0].detail).toContain("2 merged rows");
    expect(issues[0].evidence?.[0]).toBe(
      'aaaaaaaa [huggingnews] duplicate_of "abc123"'
    );
  });

  it("stays quiet with nothing found, or after the day's alert", () => {
    expect(evaluateDanglingMerges(found(0), new Set())).toEqual([]);
    expect(
      evaluateDanglingMerges(found(2), new Set([DANGLING_MERGE_KEY]))
    ).toEqual([]);
  });
});

describe("DANGLING_MERGES_SQL", () => {
  function run(
    rows: [id: string, status: string, dup: string | null, fetched: string][]
  ) {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(
        "CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT, duplicate_of TEXT, source_id TEXT, fetched_at INTEGER)"
      );
      const insert = db.prepare(
        "INSERT INTO items VALUES (?, ?, ?, 'hn', unixepoch('now', ?))"
      );
      for (const row of rows) insert.run(...row);
      return danglingMergesFromRows(db.prepare(DANGLING_MERGES_SQL).all());
    } finally {
      db.close();
    }
  }

  it("counts a recent dangling merge and not the old holds", () => {
    const result = run([
      ["live", "published", null, "-1 days"],
      ["good", "merged", "live", "-1 hours"],
      ["fresh", "merged", "abc123", "-3 hours"],
      ["old1", "merged", "abc123", "-60 days"],
      ["old2", "merged", "22", "-45 days"],
    ]);
    expect(result.total).toBe(1);
    expect(result.sample).toEqual([
      { id: "fresh", sourceId: "hn", duplicateOf: "abc123" },
    ]);
  });

  it("reports the full count and a short sample", () => {
    const rows: Parameters<typeof run>[0] = [];
    for (let i = 0; i < 8; i++)
      rows.push([`m${i}`, "merged", "ghost", `-${i + 1} hours`]);
    const result = run(rows);
    expect(result.total).toBe(8);
    expect(result.sample.map((r) => r.id)).toEqual([
      "m0",
      "m1",
      "m2",
      "m3",
      "m4",
    ]);
  });

  it("finds nothing when no merge dangles", () => {
    expect(
      run([
        ["live", "published", null, "-1 days"],
        ["good", "merged", "live", "-1 hours"],
        ["null-dup", "merged", null, "-1 hours"],
      ])
    ).toEqual({ total: 0, sample: [] });
  });
});

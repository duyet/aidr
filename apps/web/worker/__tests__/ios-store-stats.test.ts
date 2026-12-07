import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  listStoreStats,
  MAX_STORE_ROWS,
  parseStoreStats,
  storeStatsDays,
  upsertStoreStats,
} from "../ios-store-stats.js";

type Arg = string | number | null;

/** D1 over node:sqlite, built from the real migration file. */
function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(
      new URL("../../migrations/0086_ios_store_stats.sql", import.meta.url),
      "utf8"
    )
  );
  const handle = {
    prepare(sql: string) {
      // Like D1, bind returns a new statement and leaves this one alone.
      const make = (args: Arg[]) => ({
        sql,
        args: () => args,
        bind: (...values: Arg[]) => make(values),
        async all() {
          return { results: db.prepare(sql).all(...args) };
        },
      });
      return make([]);
    },
    async batch(stmts: { sql: string; args: () => Arg[] }[]) {
      for (const s of stmts) db.prepare(s.sql).run(...s.args());
      return [];
    },
  } as unknown as Pick<D1Database, "prepare" | "batch">;
  return { db, handle };
}

const NOW = Date.UTC(2026, 11, 7, 12);

describe("parseStoreStats", () => {
  it("flattens the asc-analytics --json file into one row per day and metric", () => {
    const out = parseStoreStats({
      generatedAt: "2026-12-07T06:17:00Z",
      days: [{ day: "2026-12-05", installs: 7, deletions: 1 }],
    });
    expect(out).toEqual({
      rows: [
        { day: "2026-12-05", metric: "installs", value: 7 },
        { day: "2026-12-05", metric: "deletions", value: 1 },
      ],
    });
  });

  it.each([
    [
      "a day that is not a date",
      { days: [{ day: "2026-13-40", installs: 1 }] },
    ],
    [
      "a day in the wrong shape",
      { days: [{ day: "12/05/2026", installs: 1 }] },
    ],
    [
      "a metric outside the allowlist",
      { days: [{ day: "2026-12-05", revenue: 1 }] },
    ],
    ["a negative value", { days: [{ day: "2026-12-05", installs: -1 }] }],
    ["a fractional value", { days: [{ day: "2026-12-05", installs: 1.5 }] }],
    ["a string value", { days: [{ day: "2026-12-05", installs: "7" }] }],
    ["no days array", { generatedAt: "x" }],
  ])("rejects %s", (_name, body) => {
    expect("error" in parseStoreStats(body)).toBe(true);
  });

  it("rejects the whole body when one day is bad, so a half-written day never lands", () => {
    const out = parseStoreStats({
      days: [
        { day: "2026-12-05", installs: 1 },
        { day: "nope", installs: 1 },
      ],
    });
    expect("error" in out).toBe(true);
  });

  it("caps one post at the row limit", () => {
    const days = Array.from({ length: 101 }, (_, i) => ({
      day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
      installs: 1,
      deletions: 1,
      sessions: 1,
      devices: 1,
    }));
    expect(404 > MAX_STORE_ROWS).toBe(true);
    expect(parseStoreStats({ days })).toEqual({
      error: `at most ${MAX_STORE_ROWS} rows`,
    });
    expect("rows" in parseStoreStats({ days: days.slice(0, 100) })).toBe(true);
  });
});

describe("upsertStoreStats", () => {
  it("is idempotent: posting a day twice leaves one row per metric with the latest value", async () => {
    const { db, handle } = d1();
    const first = [
      { day: "2026-12-05", metric: "installs" as const, value: 3 },
    ];
    await upsertStoreStats(handle, first, NOW);
    await upsertStoreStats(handle, first, NOW);
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM ios_store_stats").get()
    ).toEqual({ n: 1 });
    // Apple revises a day upward as late counts arrive: the rerun must win.
    await upsertStoreStats(handle, [{ ...first[0], value: 9 }], NOW + 5000);
    expect(
      db.prepare("SELECT value, updated_at FROM ios_store_stats").get()
    ).toEqual({
      value: 9,
      updated_at: Math.floor((NOW + 5000) / 1000),
    });
  });

  it("lists newest day first with a metric Apple has not sent as null, not zero", async () => {
    const { handle } = d1();
    await upsertStoreStats(
      handle,
      [
        { day: "2026-12-04", metric: "installs", value: 2 },
        { day: "2026-12-05", metric: "installs", value: 7 },
        { day: "2026-12-05", metric: "sessions", value: 30 },
        { day: "2026-10-01", metric: "installs", value: 99 },
      ],
      NOW
    );
    const report = await listStoreStats(handle, 30, NOW);
    expect(report.days).toEqual([
      {
        day: "2026-12-05",
        installs: 7,
        deletions: null,
        sessions: 30,
        devices: null,
      },
      {
        day: "2026-12-04",
        installs: 2,
        deletions: null,
        sessions: null,
        devices: null,
      },
    ]);
    expect(report.updatedAt).toBe(Math.floor(NOW / 1000));
  });
});

describe("storeStatsDays", () => {
  it("defaults to 30 and clamps to 90", () => {
    expect(storeStatsDays(null)).toBe(30);
    expect(storeStatsDays("abc")).toBe(30);
    expect(storeStatsDays("-3")).toBe(30);
    expect(storeStatsDays("14")).toBe(14);
    expect(storeStatsDays("5000")).toBe(90);
  });
});

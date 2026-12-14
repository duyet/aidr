/**
 * The daily trend rows over a real D1 database (Miniflare): one set per UTC
 * day, a rerun writes nothing, only the top 100 are kept.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { recordTrendDay } from "../papers/trend-day.js";
import type { TrendCandidate } from "../papers/trend-load.js";

const ROOT = path.resolve(__dirname, "../..");
const DAY1 = Date.parse("2026-12-14T08:00:00Z");
const DAY2 = Date.parse("2026-12-15T00:30:00Z");

let mf: Miniflare;
let db: D1Database;

const cand = (n: number, score: number) =>
  ({
    paperId: `p${String(n).padStart(3, "0")}`,
    trend: { score },
  }) as unknown as TrendCandidate;
const list = (n: number) =>
  Array.from({ length: n }, (_, i) => cand(i, 10 - i * 0.00001234));
const rows = async (day: string) =>
  (
    await db
      .prepare(
        "SELECT paper_id, score, rank FROM paper_trend_days WHERE day = ? ORDER BY rank"
      )
      .bind(day)
      .all<{ paper_id: string; score: number; rank: number }>()
  ).results ?? [];

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "paper-trend-day-d1",
    workers: [
      {
        config: {
          name: "paper-trend-day-d1",
          compatibilityDate: "2026-09-25",
          manifest: {
            mainModule: "main.mjs",
            modules: {
              "main.mjs": {
                type: "esm",
                contents: "export default { fetch: () => new Response('ok') };",
              },
            },
          },
          env: { DB: { type: "d1" } },
        },
      },
    ],
  });
  db = (await mf.getD1Database("DB")) as unknown as D1Database;
});
afterAll(async () => {
  await mf.dispose();
});
beforeEach(async () => {
  await db.prepare("DROP TABLE IF EXISTS paper_trend_days").run();
  const sql = readFileSync(
    path.join(ROOT, "migrations/0109_paper_trend_days.sql"),
    "utf8"
  );
  await db
    .prepare(
      sql
        .slice(
          sql.indexOf("CREATE TABLE IF NOT EXISTS paper_trend_days"),
          sql.indexOf(";", sql.indexOf("PRIMARY KEY")) + 1
        )
        .replace(/\s+/g, " ")
    )
    .run();
});

describe("recordTrendDay", () => {
  it("writes ranks 1..N in candidate order with the score to 4 decimals", async () => {
    expect(await recordTrendDay(db, list(3), DAY1)).toBe(3);
    expect(await rows("2026-12-14")).toEqual([
      { paper_id: "p000", score: 10, rank: 1 },
      { paper_id: "p001", score: 10, rank: 2 },
      { paper_id: "p002", score: 10, rank: 3 },
    ]);
  });

  it("writes nothing on a rerun the same day, even with a changed ranking", async () => {
    await recordTrendDay(db, list(3), DAY1);
    const before = await rows("2026-12-14");
    expect(
      await recordTrendDay(db, [cand(9, 99), ...list(3)], DAY1 + 3_600_000)
    ).toBe(0);
    expect(await rows("2026-12-14")).toEqual(before);
  });

  it("writes a new set the next UTC day and keeps the old one", async () => {
    await recordTrendDay(db, list(2), DAY1);
    expect(await recordTrendDay(db, list(2), DAY2)).toBe(2);
    expect((await rows("2026-12-14")).length).toBe(2);
    expect((await rows("2026-12-15")).length).toBe(2);
  });

  it("keeps only the top 100", async () => {
    expect(await recordTrendDay(db, list(130), DAY1)).toBe(100);
    const r = await rows("2026-12-14");
    expect(r.length).toBe(100);
    expect(r[99]?.rank).toBe(100);
  });
});

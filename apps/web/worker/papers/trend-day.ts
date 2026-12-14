/**
 * The day's trend score and rank per paper, one row per paper and UTC day
 * (`paper_trend_days`, migration 0109). /papers draws a sparkline from it.
 */
import type { TrendCandidate } from "./trend-load.js";

export const TREND_DAY_TOP = 100;

/** Writes the top ranks once a UTC day; returns the rows written (0 on a rerun). */
export async function recordTrendDay(
  db: D1Database,
  candidates: TrendCandidate[],
  nowMs: number
): Promise<number> {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const top = candidates.slice(0, TREND_DAY_TOP);
  if (top.length === 0) return 0;
  const exists = await db
    .prepare("SELECT 1 FROM paper_trend_days WHERE day = ? LIMIT 1")
    .bind(day)
    .first();
  if (exists) return 0;
  const insert = db.prepare(
    "INSERT INTO paper_trend_days (paper_id, day, score, rank) VALUES (?, ?, ?, ?) ON CONFLICT(paper_id, day) DO NOTHING"
  );
  const results = await db.batch(
    top.map((c, i) =>
      insert.bind(
        c.paperId,
        day,
        Math.round(c.trend.score * 10_000) / 10_000,
        i + 1
      )
    )
  );
  return results.reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
}

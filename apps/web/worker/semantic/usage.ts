type UsageKind =
  "texts" | "queries" | "search" | "agent" | "agent_web" | "paper_firecrawl";

const KEEP_DAYS = 90;
export const SEARCH_CACHE_SEC = 6 * 3600;
const PAIR_KEEP_SEC = 30 * 86_400;

export function usageDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Takes `units` from the day's allowance, or none of it. One statement, so two
 * callers cannot both take the last units. Units are never handed back: a
 * failed call may still have been billed.
 */
export async function reserveUsage(
  db: D1Database,
  kind: UsageKind,
  units: number,
  limit: number,
  nowMs: number
): Promise<boolean> {
  if (units <= 0) return true;
  if (units > limit) return false;
  const row = await db
    .prepare(
      `INSERT INTO semantic_usage (day, kind, used) VALUES (?, ?, ?)
       ON CONFLICT(day, kind) DO UPDATE SET used = used + excluded.used
         WHERE used + excluded.used <= ?
       RETURNING used`
    )
    .bind(usageDay(nowMs), kind, units, limit)
    .first<{ used: number }>();
  return row !== null && row !== undefined;
}

/** Units the day has taken so far. */
export async function usageToday(
  db: D1Database,
  kind: UsageKind,
  nowMs: number
): Promise<number> {
  const row = await db
    .prepare("SELECT used FROM semantic_usage WHERE day = ? AND kind = ?")
    .bind(usageDay(nowMs), kind)
    .first<{ used: number }>();
  return row?.used ?? 0;
}

/**
 * Drops rows past their keep time. Runs on every ingest, whatever the flags
 * say: switching a part off, or a quiet day, must not keep its rows. A failure
 * waits for the next run.
 */
export async function pruneSemantic(
  db: D1Database,
  nowMs: number = Date.now()
): Promise<void> {
  const nowSec = Math.floor(nowMs / 1000);
  try {
    await db.batch([
      db
        .prepare("DELETE FROM semantic_usage WHERE day < ?")
        .bind(usageDay(nowMs - KEEP_DAYS * 86_400_000)),
      db
        .prepare("DELETE FROM semantic_searches WHERE created_at <= ?")
        .bind(nowSec - SEARCH_CACHE_SEC),
      db
        .prepare("DELETE FROM semantic_pairs WHERE created_at < ?")
        .bind(nowSec - PAIR_KEEP_SEC),
    ]);
  } catch (error) {
    console.error("semantic retention delete failed:", error);
  }
}

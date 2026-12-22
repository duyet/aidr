type UsageKind = "texts" | "queries" | "search" | "agent" | "agent_web";

const KEEP_DAYS = 90;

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

export async function pruneUsage(db: D1Database, nowMs: number) {
  await db
    .prepare("DELETE FROM semantic_usage WHERE day < ?")
    .bind(usageDay(nowMs - KEEP_DAYS * 86_400_000))
    .run();
}

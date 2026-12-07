/**
 * App Store Connect numbers for the iPhone app, pushed once a day by the
 * ios-analytics workflow (apps/ios/scripts/asc-analytics.mjs --json) and shown
 * in the admin Clients panel next to the Worker's own counters. One D1 row per
 * UTC day and metric. Apple withholds small counts, so every value is a floor.
 */

type Db = Pick<D1Database, "prepare" | "batch">;

export const STORE_METRICS = [
  "installs",
  "deletions",
  "sessions",
  "devices",
] as const;
export type StoreMetric = (typeof STORE_METRICS)[number];

/** 30 days of 4 metrics is 120 rows; the cap leaves room for a longer backfill. */
export const MAX_STORE_ROWS = 400;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface StoreStatRow {
  day: string;
  metric: StoreMetric;
  value: number;
}

export interface StoreStatDay {
  day: string;
  /** A metric Apple has not reported for that day is null, not zero. */
  installs: number | null;
  deletions: number | null;
  sessions: number | null;
  devices: number | null;
}

export interface StoreStatsReport {
  days: StoreStatDay[];
  /** Newest write, unix seconds; null when nothing was ever stored. */
  updatedAt: number | null;
}

const isMetric = (key: string): key is StoreMetric =>
  (STORE_METRICS as readonly string[]).includes(key);

function isRealDay(day: unknown): day is string {
  if (typeof day !== "string" || !DAY_RE.test(day)) return false;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(day);
}

/**
 * Reads the `--json` file of asc-analytics.mjs: `{ generatedAt, days: [{ day,
 * installs?, deletions?, sessions?, devices? }] }`. All or nothing: one bad
 * row rejects the whole body, so a half-written day never lands.
 */
export function parseStoreStats(
  body: unknown
): { rows: StoreStatRow[] } | { error: string } {
  const days = (body as { days?: unknown } | null)?.days;
  if (!Array.isArray(days)) return { error: "days must be an array" };
  const rows: StoreStatRow[] = [];
  for (const entry of days) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry))
      return { error: "each day must be an object" };
    const { day, ...metrics } = entry as Record<string, unknown>;
    if (!isRealDay(day)) return { error: "day must be YYYY-MM-DD" };
    for (const [metric, value] of Object.entries(metrics)) {
      if (!isMetric(metric))
        return { error: `unknown metric: ${metric.slice(0, 40)}` };
      if (
        typeof value !== "number" ||
        !Number.isSafeInteger(value) ||
        value < 0
      )
        return { error: `${metric} must be a non-negative integer` };
      rows.push({ day, metric, value });
    }
    if (rows.length > MAX_STORE_ROWS)
      return { error: `at most ${MAX_STORE_ROWS} rows` };
  }
  return { rows };
}

/** Idempotent: a second post of the same day replaces its values. */
export async function upsertStoreStats(
  db: Db,
  rows: StoreStatRow[],
  now = Date.now()
): Promise<number> {
  if (rows.length === 0) return 0;
  const at = Math.floor(now / 1000);
  const statement = db.prepare(
    "INSERT INTO ios_store_stats (day, metric, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(day, metric) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
  );
  await db.batch(
    rows.map((row) => statement.bind(row.day, row.metric, row.value, at))
  );
  return rows.length;
}

export const STORE_STATS_DEFAULT_DAYS = 30;
export const STORE_STATS_MAX_DAYS = 90;

/** `?days=` as a whole number in 1..90; anything else is the default. */
export function storeStatsDays(raw: string | null): number {
  const n = Number(raw);
  if (!raw || !Number.isInteger(n) || n < 1) return STORE_STATS_DEFAULT_DAYS;
  return Math.min(n, STORE_STATS_MAX_DAYS);
}

/** Newest day first. */
export async function listStoreStats(
  db: Db,
  days: number,
  now = Date.now()
): Promise<StoreStatsReport> {
  const since = new Date(now - (days - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const { results } = await db
    .prepare(
      "SELECT day, metric, value, updated_at FROM ios_store_stats WHERE day >= ? ORDER BY day DESC"
    )
    .bind(since)
    .all<{ day: string; metric: string; value: number; updated_at: number }>();
  const byDay = new Map<string, StoreStatDay>();
  let updatedAt: number | null = null;
  for (const row of results ?? []) {
    if (!isMetric(row.metric)) continue;
    const entry = byDay.get(row.day) ?? {
      day: row.day,
      installs: null,
      deletions: null,
      sessions: null,
      devices: null,
    };
    entry[row.metric] = Number(row.value);
    byDay.set(row.day, entry);
    updatedAt = Math.max(updatedAt ?? 0, Number(row.updated_at));
  }
  return { days: [...byDay.values()], updatedAt };
}

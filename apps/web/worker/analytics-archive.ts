/**
 * Closed analytics days live in Basin (Iceberg on R2), not in Analytics Engine.
 * Analytics Engine is the live window. Basin is the forever copy: the old
 * account's history plus each settled day after that. Readers add the two.
 * The same account and key keeps the newer row. A different account is summed,
 * so the old account's archive and the new account's live traffic both show.
 */

import type { ClientBucket } from "../src/lib/usage.js";
import { fetchWithApiKeys, parseApiKeys } from "./api-keys.js";
import type { Env } from "./types.js";

/** Basin Catalog warehouse on the AI;DR account. Not the account the Worker
 *  is deployed to: the lake stays put when the custom domain moves. */
export const BASIN_ACCOUNT_ID = "18bb51bef63a88086717388ed7f3008e";
export const BASIN_BUCKET = "aidr-analytics";
export const BASIN_NAMESPACE = "default";
export const BASIN_TABLE = "aidr_analytics";
export const ARCHIVE_INTERVAL_DAYS = 92;

const SQL_TIMEOUT_MS = 10_000;
const ARCHIVE_DAY_KEY = "analytics_archive_day";

/** Same expression as the live usage queries. A row written before `ios-dev`
 *  existed reads as `ios-app` with a CI or smoke-test version. */
export const CLIENT_BUCKET_SQL =
  "if(blob4 = 'ios-app' AND (blob5 LIKE '%+1' OR blob5 LIKE '%-verify'), 'ios-dev', blob4)";

export type ArchiveKind =
  "usage_daily" | "usage_version" | "usage_active" | "traffic_hour";

/** One pipeline schema. Unused numbers are 0 and unused strings are empty. */
export interface BasinRecord {
  kind: ArchiveKind;
  account: string;
  bucket: string;
  dim: string;
  hits: number;
  requests: number;
  errors: number;
  wall_p50_us: number;
  wall_p99_us: number;
  duration_p99_us: number;
  dau: number;
  mau: number;
  installs: number;
  last_seen: string;
  as_of: string;
}

export interface UsageDailyPoint {
  day: string;
  client: string;
  hits: number;
  account: string;
  asOf: string;
}

export interface UsageVersionPoint {
  /** UTC day of this slice. Empty for a legacy snapshot that has no day. */
  day: string;
  client: string;
  version: string;
  hits: number;
  lastSeen: string;
  account: string;
  asOf: string;
}

export interface UsageActivePoint {
  day: string;
  dau: number;
  mau: number;
  installs: number;
  account: string;
  asOf: string;
}

export interface TrafficSample {
  hour: string;
  status: string;
  requests: number;
  errors: number;
  wallP50Us: number | null;
  wallP99Us: number | null;
  durationP99Us: number | null;
  account: string;
  asOf: string;
}

export interface AnalyticsRollup {
  usageDaily: UsageDailyPoint[];
  usageVersions: UsageVersionPoint[];
  usageActive: UsageActivePoint[];
  traffic: TrafficSample[];
}

export function emptyRollup(): AnalyticsRollup {
  return { usageDaily: [], usageVersions: [], usageActive: [], traffic: [] };
}

function dayFilter(day: string | undefined): string {
  if (!day) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("bad archive day");
  return ` AND toDate(timestamp) = '${day}'`;
}

export function usageDailySql(intervalDays: number, day?: string): string {
  return `SELECT toDate(timestamp) AS day, ${CLIENT_BUCKET_SQL} AS client,
       SUM(_sample_interval * double1) AS hits
FROM aidr_usage
WHERE timestamp > NOW() - INTERVAL '${intervalDays}' DAY${dayFilter(day)}
GROUP BY day, client
ORDER BY day DESC, hits DESC`;
}

export function usageVersionSql(intervalDays: number, day?: string): string {
  return `SELECT toDate(timestamp) AS day, ${CLIENT_BUCKET_SQL} AS client, blob5 AS version,
       SUM(_sample_interval * double1) AS hits, MAX(timestamp) AS last_seen
FROM aidr_usage
WHERE timestamp > NOW() - INTERVAL '${intervalDays}' DAY AND blob5 != ''${dayFilter(day)}
GROUP BY day, client, version
ORDER BY day DESC, hits DESC`;
}

export function usageActiveSql(intervalDays: number, day?: string): string {
  return `SELECT toDate(timestamp) AS day,
       SUM(_sample_interval * if(blob6 IN ('d', 'dm', 'n'), 1, 0)) AS dau,
       SUM(_sample_interval * if(blob6 IN ('dm', 'n'), 1, 0)) AS mau,
       SUM(_sample_interval * if(blob6 = 'n', 1, 0)) AS installs
FROM aidr_usage
WHERE timestamp > NOW() - INTERVAL '${intervalDays}' DAY
  AND blob4 = 'ios-app' AND blob6 != ''
  AND blob5 NOT LIKE '%+1' AND blob5 NOT LIKE '%-verify'${dayFilter(day)}
GROUP BY day
ORDER BY day DESC`;
}

/** The UTC day whose numbers have settled. Before 01:00 UTC that is two
 *  days ago, because yesterday is still receiving late points. */
export function settledArchiveDay(nowMs: number): string {
  const now = new Date(nowMs);
  const shift = now.getUTCHours() < 1 ? 2 : 1;
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - shift)
  )
    .toISOString()
    .slice(0, 10);
}

export function basinRecord(partial: {
  kind: ArchiveKind;
  account: string;
  bucket: string;
  dim?: string;
  hits?: number;
  requests?: number;
  errors?: number;
  wallP50Us?: number | null;
  wallP99Us?: number | null;
  durationP99Us?: number | null;
  dau?: number;
  mau?: number;
  installs?: number;
  lastSeen?: string;
  asOf: string;
}): BasinRecord {
  return {
    kind: partial.kind,
    account: partial.account,
    bucket: partial.bucket,
    dim: partial.dim ?? "",
    hits: partial.hits ?? 0,
    requests: partial.requests ?? 0,
    errors: partial.errors ?? 0,
    wall_p50_us: partial.wallP50Us ?? 0,
    wall_p99_us: partial.wallP99Us ?? 0,
    duration_p99_us: partial.durationP99Us ?? 0,
    dau: partial.dau ?? 0,
    mau: partial.mau ?? 0,
    installs: partial.installs ?? 0,
    last_seen: partial.lastSeen ?? "",
    as_of: partial.asOf,
  };
}

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function rollupFromBasinRows(
  rows: readonly Record<string, unknown>[]
): AnalyticsRollup {
  const rollup = emptyRollup();
  for (const row of rows) {
    const kind = text(row.kind);
    const account = text(row.account);
    const asOf = text(row.as_of);
    if (kind === "usage_daily") {
      rollup.usageDaily.push({
        day: text(row.bucket).slice(0, 10),
        client: text(row.dim),
        hits: num(row.hits),
        account,
        asOf,
      });
    } else if (kind === "usage_version") {
      const identity = versionIdentity(text(row.bucket));
      rollup.usageVersions.push({
        day: identity.day,
        client: identity.client,
        version: text(row.dim),
        hits: num(row.hits),
        lastSeen: text(row.last_seen),
        account,
        asOf,
      });
    } else if (kind === "usage_active") {
      rollup.usageActive.push({
        day: text(row.bucket).slice(0, 10),
        dau: num(row.dau),
        mau: num(row.mau),
        installs: num(row.installs),
        account,
        asOf,
      });
    } else if (kind === "traffic_hour") {
      rollup.traffic.push({
        hour: text(row.bucket),
        status: text(row.dim),
        requests: num(row.requests),
        errors: num(row.errors),
        wallP50Us: num(row.wall_p50_us) || null,
        wallP99Us: num(row.wall_p99_us) || null,
        durationP99Us: num(row.duration_p99_us) || null,
        account,
        asOf,
      });
    }
  }
  return rollup;
}

function latestBy<T>(
  rows: readonly T[],
  key: (row: T) => string,
  asOf: (row: T) => string
): T[] {
  const best = new Map<string, T>();
  for (const row of rows) {
    const id = key(row);
    const prev = best.get(id);
    if (!prev || asOf(row) >= asOf(prev)) best.set(id, row);
  }
  return [...best.values()];
}

interface DailyLive {
  day: string;
  client: ClientBucket | string;
  hits: number;
}

/** Live wins for the same account and key. Other accounts add. */
export function mergeUsageDaily(
  basin: readonly UsageDailyPoint[],
  live: readonly DailyLive[],
  liveAccount: string
): DailyLive[] {
  const kept = latestBy(
    basin,
    (row) => `${row.account}\0${row.day}\0${row.client}`,
    (row) => row.asOf
  );
  const liveKeys = new Set(live.map((row) => `${row.day}\0${row.client}`));
  const sums = new Map<string, DailyLive>();
  const add = (day: string, client: string, hits: number) => {
    const id = `${day}\0${client}`;
    const current = sums.get(id) ?? { day, client, hits: 0 };
    current.hits += hits;
    sums.set(id, current);
  };
  for (const row of kept) {
    if (
      row.account === liveAccount &&
      liveKeys.has(`${row.day}\0${row.client}`)
    ) {
      continue;
    }
    add(row.day, row.client, row.hits);
  }
  for (const row of live) add(row.day, row.client, row.hits);
  return [...sums.values()].sort((a, b) => {
    if (a.day !== b.day) return a.day < b.day ? 1 : -1;
    return b.hits - a.hits;
  });
}

interface VersionLive {
  client: string;
  version: string;
  hits: number;
  lastSeen: string;
}

const VERSION_DAY = /^(\d{4}-\d{2}-\d{2})\|(.*)$/;

/** One day's version count. A bucket with no day is a legacy snapshot. */
export function versionBucket(day: string, client: string): string {
  return `${day}|${client}`;
}

export function versionIdentity(bucket: string): {
  day: string;
  client: string;
} {
  const match = VERSION_DAY.exec(bucket);
  if (!match?.[1] || match[2] === undefined) return { day: "", client: bucket };
  return { day: match[1], client: match[2] };
}

/** Dated slices add. A snapshot stays the total, and a day after its as-of
 *  date adds on top. A day already inside the snapshot does not add again. */
export function sumVersionDays(
  rows: readonly UsageVersionPoint[]
): UsageVersionPoint[] {
  const dated = latestBy(
    rows.filter((row) => row.day),
    (row) => `${row.account}\0${row.day}\0${row.client}\0${row.version}`,
    (row) => row.asOf
  );
  const undated = latestBy(
    rows.filter((row) => !row.day),
    (row) => `${row.account}\0${row.client}\0${row.version}`,
    (row) => row.asOf
  );
  const sums = new Map<string, UsageVersionPoint>();
  for (const row of undated) {
    sums.set(`${row.account}\0${row.client}\0${row.version}`, { ...row });
  }
  const extra = new Map<string, UsageVersionPoint[]>();
  for (const row of dated) {
    const id = `${row.account}\0${row.client}\0${row.version}`;
    const list = extra.get(id) ?? [];
    list.push(row);
    extra.set(id, list);
  }
  for (const [id, days] of extra) {
    const snap = sums.get(id);
    const snapDay = snap?.asOf.slice(0, 10) ?? "";
    const add = snap ? days.filter((row) => row.day > snapDay) : days;
    if (!snap) {
      const first = add[0];
      if (!first) continue;
      const latest = (values: string[]) => [...values].sort().at(-1) ?? "";
      sums.set(id, {
        day: "",
        client: first.client,
        version: first.version,
        hits: add.reduce((total, row) => total + row.hits, 0),
        lastSeen: latest(add.map((row) => row.lastSeen)),
        account: first.account,
        asOf: latest(add.map((row) => row.asOf)),
      });
      continue;
    }
    for (const row of add) {
      snap.hits += row.hits;
      if (row.lastSeen > snap.lastSeen) snap.lastSeen = row.lastSeen;
      if (row.asOf > snap.asOf) snap.asOf = row.asOf;
    }
  }
  return [...sums.values()];
}

export function mergeUsageVersions(
  basin: readonly UsageVersionPoint[],
  live: readonly VersionLive[],
  liveAccount: string
): VersionLive[] {
  const kept = sumVersionDays(basin);
  const liveKeys = new Set(live.map((row) => `${row.client}\0${row.version}`));
  const sums = new Map<string, VersionLive>();
  const add = (
    client: string,
    version: string,
    hits: number,
    lastSeen: string
  ) => {
    const id = `${client}\0${version}`;
    const current = sums.get(id);
    if (!current) {
      sums.set(id, { client, version, hits, lastSeen });
      return;
    }
    current.hits += hits;
    if (lastSeen > current.lastSeen) current.lastSeen = lastSeen;
  };
  for (const row of kept) {
    if (
      row.account === liveAccount &&
      liveKeys.has(`${row.client}\0${row.version}`)
    ) {
      continue;
    }
    add(row.client, row.version, row.hits, row.lastSeen);
  }
  for (const row of live) add(row.client, row.version, row.hits, row.lastSeen);
  return [...sums.values()].sort((a, b) => b.hits - a.hits);
}

interface ActiveLive {
  day: string;
  dau: number;
  mau: number;
  installs: number;
}

export function mergeUsageActive(
  basin: readonly UsageActivePoint[],
  live: readonly ActiveLive[],
  liveAccount: string
): ActiveLive[] {
  const kept = latestBy(
    basin,
    (row) => `${row.account}\0${row.day}`,
    (row) => row.asOf
  );
  const liveKeys = new Set(live.map((row) => row.day));
  const sums = new Map<string, ActiveLive>();
  const add = (day: string, dau: number, mau: number, installs: number) => {
    const current = sums.get(day) ?? { day, dau: 0, mau: 0, installs: 0 };
    current.dau += dau;
    current.mau += mau;
    current.installs += installs;
    sums.set(day, current);
  };
  for (const row of kept) {
    if (row.account === liveAccount && liveKeys.has(row.day)) continue;
    add(row.day, row.dau, row.mau, row.installs);
  }
  for (const row of live) add(row.day, row.dau, row.mau, row.installs);
  return [...sums.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
}

/** Requests and errors add across accounts. A percentile cannot be added, so
 *  the side with more requests that hour keeps its percentile. */
export function mergeTraffic(
  basin: readonly TrafficSample[],
  live: readonly TrafficSample[],
  liveAccount: string
): TrafficSample[] {
  const kept = latestBy(
    basin,
    (row) => `${row.account}\0${row.hour}\0${row.status}`,
    (row) => row.asOf
  );
  const liveKeys = new Set(live.map((row) => `${row.hour}\0${row.status}`));
  const sums = new Map<string, TrafficSample>();
  const add = (row: TrafficSample) => {
    const id = `${row.hour}\0${row.status}`;
    const current = sums.get(id);
    if (!current) {
      sums.set(id, { ...row, account: "merged", asOf: row.asOf });
      return;
    }
    const incoming = row.requests;
    const take = incoming > current.requests;
    current.requests += row.requests;
    current.errors += row.errors;
    if (take) {
      current.wallP50Us = row.wallP50Us;
      current.wallP99Us = row.wallP99Us;
      current.durationP99Us = row.durationP99Us;
    }
    if (row.asOf > current.asOf) current.asOf = row.asOf;
  };
  for (const row of kept) {
    if (
      row.account === liveAccount &&
      liveKeys.has(`${row.hour}\0${row.status}`)
    ) {
      continue;
    }
    add(row);
  }
  for (const row of live) add({ ...row, account: liveAccount });
  return [...sums.values()];
}

export function windowDaysOf(
  days: readonly string[],
  fallback: number
): number {
  const sorted = [...new Set(days.filter(Boolean))].sort();
  const first = sorted[0];
  const last = sorted.at(-1);
  if (!first || !last || first === last) return fallback;
  const span =
    (Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) /
    86_400_000;
  if (!Number.isFinite(span)) return fallback;
  return Math.max(fallback, Math.round(span) + 1);
}

export function recordsFromRollup(
  rollup: AnalyticsRollup,
  asOf: string
): BasinRecord[] {
  return [
    ...rollup.usageDaily.map((row) =>
      basinRecord({
        kind: "usage_daily",
        account: row.account,
        bucket: row.day,
        dim: row.client,
        hits: row.hits,
        asOf: row.asOf || asOf,
      })
    ),
    ...rollup.usageVersions.map((row) =>
      basinRecord({
        kind: "usage_version",
        account: row.account,
        bucket: row.day ? versionBucket(row.day, row.client) : row.client,
        dim: row.version,
        hits: row.hits,
        lastSeen: row.lastSeen,
        asOf: row.asOf || asOf,
      })
    ),
    ...rollup.usageActive.map((row) =>
      basinRecord({
        kind: "usage_active",
        account: row.account,
        bucket: row.day,
        dau: row.dau,
        mau: row.mau,
        installs: row.installs,
        asOf: row.asOf || asOf,
      })
    ),
    ...rollup.traffic.map((row) =>
      basinRecord({
        kind: "traffic_hour",
        account: row.account,
        bucket: row.hour,
        dim: row.status,
        requests: row.requests,
        errors: row.errors,
        wallP50Us: row.wallP50Us,
        wallP99Us: row.wallP99Us,
        durationP99Us: row.durationP99Us,
        asOf: row.asOf || asOf,
      })
    ),
  ];
}

export function basinSqlUrl(
  accountId = BASIN_ACCOUNT_ID,
  bucket = BASIN_BUCKET
): string {
  return `https://api.sql.cloudflarestorage.com/api/v1/accounts/${accountId}/basin-sql/query/${bucket}`;
}

export const BASIN_ROLLUP_SQL = `SELECT kind, account, bucket, dim, hits, requests, errors,
       wall_p50_us, wall_p99_us, duration_p99_us, dau, mau, installs, last_seen, as_of
FROM ${BASIN_NAMESPACE}.${BASIN_TABLE}`;

/** The largest LIMIT Basin SQL takes. It has no OFFSET, so a longer result is
 *  read on from the last bucket of the page before. */
const BASIN_MAX_ROWS = 10_000;
/** Pages one read may take. Past this the read fails instead of answering short. */
const BASIN_MAX_PAGES = 10;

/** Traffic hours are most of the table and only the traffic report reads them,
 *  from `trafficSinceMs` on. Every other reader takes the usage rows. Newest
 *  buckets come first; `fromBucket` is where the next page starts, included. */
export function basinRollupSql(
  trafficSinceMs?: number,
  fromBucket?: string
): string {
  const where =
    trafficSinceMs === undefined
      ? "kind != 'traffic_hour'"
      : `kind = 'traffic_hour' AND bucket >= '${new Date(trafficSinceMs).toISOString().slice(0, 10)}'`;
  const page =
    fromBucket === undefined
      ? ""
      : ` AND bucket <= '${fromBucket.replaceAll("'", "''")}'`;
  return `${BASIN_ROLLUP_SQL}
WHERE ${where}${page}
ORDER BY bucket DESC, kind, account, dim, as_of DESC
LIMIT ${BASIN_MAX_ROWS}`;
}

async function queryBasin(
  token: string,
  query: string
): Promise<Record<string, unknown>[] | null> {
  const response = await fetchWithApiKeys(
    "basin-sql",
    parseApiKeys(token, "BASIN_SQL_TOKEN"),
    (key) =>
      fetch(basinSqlUrl(), {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          warehouse: `${BASIN_ACCOUNT_ID}_${BASIN_BUCKET}`,
          query,
        }),
        signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
      })
  );
  if (!response.ok) return null;
  const body = (await response.json()) as {
    success?: boolean;
    result?: { rows?: Record<string, unknown>[] };
  };
  const rows = body.result?.rows;
  return body.success && Array.isArray(rows) ? rows : null;
}

/** Null when Basin is not configured, a query fails, or the rows do not fit in
 *  `BASIN_MAX_PAGES`: a short history must not read as a complete one, and a
 *  failure must not hide the live Analytics Engine numbers. */
export async function readBasinRollup(
  env: Pick<Env, "BASIN_SQL_TOKEN">,
  trafficSinceMs?: number
): Promise<AnalyticsRollup | null> {
  const token = env.BASIN_SQL_TOKEN;
  if (!token) return null;
  try {
    const all: Record<string, unknown>[] = [];
    let from: string | undefined;
    for (let page = 0; page < BASIN_MAX_PAGES; page += 1) {
      const rows = await queryBasin(
        token,
        basinRollupSql(trafficSinceMs, from)
      );
      if (!rows) return null;
      if (rows.length < BASIN_MAX_ROWS) {
        for (const row of rows) all.push(row);
        return rollupFromBasinRows(all);
      }
      // The last bucket may be cut in half: drop it here, read it whole next.
      const last = text(rows.at(-1)?.bucket);
      if (last === from) break;
      for (const row of rows) if (text(row.bucket) !== last) all.push(row);
      from = last;
    }
    console.error(
      `basin rollup does not fit in ${BASIN_MAX_PAGES} pages of ${BASIN_MAX_ROWS} rows`
    );
    return null;
  } catch {
    return null;
  }
}

export function basinIngestHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}

export async function postBasinRecords(
  url: string,
  records: readonly BasinRecord[],
  token?: string
): Promise<void> {
  if (records.length === 0) return;
  const response = await fetch(url, {
    method: "POST",
    headers: basinIngestHeaders(token),
    body: JSON.stringify(records),
    signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`basin ingest HTTP ${response.status}`);
}

export { ARCHIVE_DAY_KEY };

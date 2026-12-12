import type { ClientBucket } from "../src/lib/usage.js";
import { sanitizeText } from "./telemetry-safe.js";
import { CF_ACCOUNT_ID } from "./traffic.js";
import type { Env } from "./types.js";

const CLIENT_USAGE_DAYS = 14;
const SQL_URL = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/analytics_engine/sql`;
const SQL_TIMEOUT_MS = 10_000;

const CLIENT_BUCKET =
  "if(blob4 = 'ios-app' AND (blob5 LIKE '%+1' OR blob5 LIKE '%-verify'), 'ios-dev', blob4)";

export const CLIENT_DAILY_SQL = `SELECT toDate(timestamp) AS day, ${CLIENT_BUCKET} AS client,
       SUM(_sample_interval * double1) AS hits
FROM aidr_usage
WHERE timestamp > NOW() - INTERVAL '${CLIENT_USAGE_DAYS}' DAY
GROUP BY day, client
ORDER BY day DESC, hits DESC`;

export const CLIENT_VERSIONS_SQL = `SELECT ${CLIENT_BUCKET} AS client, blob5 AS version,
       SUM(_sample_interval * double1) AS hits, MAX(timestamp) AS last_seen
FROM aidr_usage
WHERE timestamp > NOW() - INTERVAL '${CLIENT_USAGE_DAYS}' DAY AND blob5 != ''
GROUP BY client, version
ORDER BY hits DESC`;

export const CLIENT_ACTIVE_SQL = `SELECT toDate(timestamp) AS day,
       SUM(_sample_interval * if(blob6 IN ('d', 'dm', 'n'), 1, 0)) AS dau,
       SUM(_sample_interval * if(blob6 IN ('dm', 'n'), 1, 0)) AS mau,
       SUM(_sample_interval * if(blob6 = 'n', 1, 0)) AS installs
FROM aidr_usage
WHERE timestamp > NOW() - INTERVAL '${CLIENT_USAGE_DAYS}' DAY
  AND blob4 = 'ios-app' AND blob6 != ''
  AND blob5 NOT LIKE '%+1' AND blob5 NOT LIKE '%-verify'
GROUP BY day
ORDER BY day DESC`;

export interface ClientActiveRow {
  day: string;
  dau: number;
  mau: number;
  installs: number;
}

export interface ClientDailyRow {
  day: string;
  client: ClientBucket;
  hits: number;
}

export interface ClientVersionRow {
  client: ClientBucket;
  version: string;
  hits: number;
  lastSeen: string;
}

export type ClientUsageReport =
  | {
      status: "ok";
      windowDays: number;
      daily: ClientDailyRow[];
      versions: ClientVersionRow[];
      active: ClientActiveRow[];
    }
  | { status: "unconfigured" | "error"; reason: string };

type SqlRow = Record<string, unknown>;

async function runSql(token: string, sql: string): Promise<SqlRow[]> {
  const response = await fetch(SQL_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: sql,
    signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
  });
  if (!response.ok) {
    const detail = sanitizeText(await response.text().catch(() => ""), 120);
    throw new Error(`HTTP ${response.status}${detail ? `: ${detail}` : ""}`);
  }
  const body = (await response.json()) as { data?: unknown };
  if (!Array.isArray(body.data)) throw new Error("unexpected shape");
  return body.data as SqlRow[];
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

function hitsOf(row: SqlRow): number {
  const hits = Number(row.hits);
  if (!Number.isFinite(hits)) throw new Error("unexpected shape");
  return hits;
}

function countOf(row: SqlRow, key: string): number {
  const value = Number(row[key]);
  if (!Number.isFinite(value)) throw new Error("unexpected shape");
  return value;
}

function isoUtc(value: unknown): string {
  const raw = text(value);
  const ms = Date.parse(raw.includes("T") ? raw : `${raw.replace(" ", "T")}Z`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

export async function fetchClientUsage(
  env: Pick<Env, "CF_ANALYTICS_API_TOKEN">
): Promise<ClientUsageReport> {
  const token = env.CF_ANALYTICS_API_TOKEN;
  if (!token) {
    return { status: "unconfigured", reason: "CF_ANALYTICS_API_TOKEN unset" };
  }
  try {
    const [daily, versions, active] = await Promise.all([
      runSql(token, CLIENT_DAILY_SQL),
      runSql(token, CLIENT_VERSIONS_SQL),
      runSql(token, CLIENT_ACTIVE_SQL),
    ]);
    return {
      status: "ok",
      windowDays: CLIENT_USAGE_DAYS,
      daily: daily.map((row) => ({
        day: text(row.day).slice(0, 10),
        client: text(row.client) as ClientBucket,
        hits: hitsOf(row),
      })),
      versions: versions.map((row) => ({
        client: text(row.client) as ClientBucket,
        version: text(row.version),
        hits: hitsOf(row),
        lastSeen: isoUtc(row.last_seen),
      })),
      active: active.map((row) => ({
        day: text(row.day).slice(0, 10),
        dau: countOf(row, "dau"),
        mau: countOf(row, "mau"),
        installs: countOf(row, "installs"),
      })),
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    return {
      status: "error",
      reason: `analytics SQL API: ${sanitizeText(reason, 160) ?? "unknown"}`,
    };
  }
}

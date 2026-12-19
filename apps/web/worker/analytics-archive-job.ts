import {
  type AnalyticsRollup,
  emptyRollup,
  postBasinRecords,
  recordsFromRollup,
  settledArchiveDay,
  usageActiveSql,
  usageDailySql,
  usageVersionSql,
} from "./analytics-archive.js";
import { fetchWithApiKeys, parseApiKeys } from "./api-keys.js";
import {
  CF_ACCOUNT_ID,
  TRAFFIC_GRAPHQL,
  TRAFFIC_SCRIPT_NAME,
} from "./traffic.js";
import type { Env } from "./types.js";

const SQL_TIMEOUT_MS = 20_000;
const GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql";

type SqlRow = Record<string, unknown>;

async function runSql(
  token: string,
  accountId: string,
  sql: string
): Promise<SqlRow[]> {
  const response = await fetchWithApiKeys(
    "cf-analytics",
    parseApiKeys(token, "CF_ANALYTICS_API_TOKEN"),
    (key) =>
      fetch(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${key}` },
          body: sql,
          signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
        }
      )
  );
  if (!response.ok) {
    throw new Error(`analytics SQL HTTP ${response.status}`);
  }
  const body = (await response.json()) as { data?: unknown };
  if (!Array.isArray(body.data)) throw new Error("analytics SQL shape");
  return body.data as SqlRow[];
}

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Analytics Engine stores `YYYY-MM-DD HH:MM:SS` in UTC. */
function isoUtc(value: unknown): string {
  const raw = text(value);
  const ms = Date.parse(raw.includes("T") ? raw : `${raw.replace(" ", "T")}Z`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

export async function collectRollup(opts: {
  token: string;
  accountId?: string;
  asOf: string;
  intervalDays: number;
  day?: string;
  trafficFrom: string;
  trafficTo: string;
}): Promise<AnalyticsRollup> {
  const accountId = opts.accountId ?? CF_ACCOUNT_ID;
  const [daily, versions, active, traffic] = await Promise.all([
    runSql(opts.token, accountId, usageDailySql(opts.intervalDays, opts.day)),
    runSql(opts.token, accountId, usageVersionSql(opts.intervalDays, opts.day)),
    runSql(opts.token, accountId, usageActiveSql(opts.intervalDays, opts.day)),
    fetchTrafficRows(opts.token, accountId, opts.trafficFrom, opts.trafficTo),
  ]);
  const rollup = emptyRollup();
  for (const row of daily) {
    rollup.usageDaily.push({
      day: text(row.day).slice(0, 10),
      client: text(row.client),
      hits: num(row.hits),
      account: accountId,
      asOf: opts.asOf,
    });
  }
  for (const row of versions) {
    rollup.usageVersions.push({
      day: text(row.day).slice(0, 10),
      client: text(row.client),
      version: text(row.version),
      hits: num(row.hits),
      lastSeen: isoUtc(row.last_seen),
      account: accountId,
      asOf: opts.asOf,
    });
  }
  for (const row of active) {
    rollup.usageActive.push({
      day: text(row.day).slice(0, 10),
      dau: num(row.dau),
      mau: num(row.mau),
      installs: num(row.installs),
      account: accountId,
      asOf: opts.asOf,
    });
  }
  rollup.traffic = traffic.map((row) => ({
    ...row,
    account: accountId,
    asOf: opts.asOf,
  }));
  return rollup;
}

const TRAFFIC_SLICE_MS = 28 * 86_400_000;

async function fetchTrafficRows(
  token: string,
  accountId: string,
  from: string,
  to: string
): Promise<AnalyticsRollup["traffic"]> {
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end - start <= TRAFFIC_SLICE_MS
  ) {
    return fetchTrafficSlice(token, accountId, from, to);
  }
  const rows: AnalyticsRollup["traffic"] = [];
  for (let cursor = start; cursor < end; cursor += TRAFFIC_SLICE_MS) {
    const sliceEnd = Math.min(end, cursor + TRAFFIC_SLICE_MS);
    rows.push(
      ...(await fetchTrafficSlice(
        token,
        accountId,
        new Date(cursor).toISOString(),
        new Date(sliceEnd).toISOString()
      ))
    );
  }
  return rows;
}

async function fetchTrafficSlice(
  token: string,
  accountId: string,
  from: string,
  to: string
): Promise<AnalyticsRollup["traffic"]> {
  const response = await fetchWithApiKeys(
    "cf-analytics",
    parseApiKeys(token, "CF_ANALYTICS_API_TOKEN"),
    (key) =>
      fetch(GRAPHQL_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          query: TRAFFIC_GRAPHQL,
          variables: {
            account: accountId,
            script: TRAFFIC_SCRIPT_NAME,
            from,
            to,
          },
        }),
        signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
      })
  );
  if (!response.ok)
    throw new Error(`analytics graphql HTTP ${response.status}`);
  const body = (await response.json()) as {
    data?: {
      viewer?: {
        accounts?: {
          workersInvocationsAdaptive?: {
            dimensions?: { datetimeHour?: unknown; status?: unknown };
            sum?: { requests?: unknown; errors?: unknown };
            quantiles?: {
              wallTimeP50?: unknown;
              wallTimeP99?: unknown;
              requestDurationP99?: unknown;
            };
          }[];
        }[];
      };
    };
    errors?: { message?: unknown }[] | null;
  };
  if (body.errors?.length) {
    const message =
      typeof body.errors[0]?.message === "string"
        ? body.errors[0].message.slice(0, 180)
        : "unknown";
    throw new Error(`analytics graphql: ${message}`);
  }
  const rows =
    body.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive ?? [];
  return rows.flatMap((row) => {
    const hour = text(row.dimensions?.datetimeHour);
    const status = text(row.dimensions?.status);
    if (!hour || !status) return [];
    const us = (value: unknown) => {
      const n = num(value);
      return n === 0 && value !== 0 ? null : n;
    };
    return [
      {
        hour,
        status,
        requests: num(row.sum?.requests),
        errors: num(row.sum?.errors),
        wallP50Us: us(row.quantiles?.wallTimeP50),
        wallP99Us: us(row.quantiles?.wallTimeP99),
        durationP99Us: us(row.quantiles?.requestDurationP99),
        account: accountId,
        asOf: "",
      },
    ];
  });
}

/** Appends one settled day to the Basin stream. Returns the day stored, or
 *  null when the stream is unset, the day was already sent, or the read failed. */
export async function maybeArchiveAnalytics(
  env: Pick<
    Env,
    | "BASIN_INGEST_URL"
    | "BASIN_INGEST_TOKEN"
    | "CF_ANALYTICS_API_TOKEN"
    | "ANALYTICS_STREAM"
  >,
  storedDay: string | null,
  nowMs: number
): Promise<string | null> {
  const stream = env.ANALYTICS_STREAM;
  const url = env.BASIN_INGEST_URL;
  const token = env.CF_ANALYTICS_API_TOKEN;
  if ((!stream && !url) || !token) return null;
  const day = settledArchiveDay(nowMs);
  if (storedDay === day) return null;
  const from = `${day}T00:00:00.000Z`;
  const to = new Date(Date.parse(from) + 86_400_000).toISOString();
  const rollup = await collectRollup({
    token,
    asOf: new Date(nowMs).toISOString(),
    intervalDays: 3,
    day,
    trafficFrom: from,
    trafficTo: to,
  });
  const records = recordsFromRollup(rollup, new Date(nowMs).toISOString());
  if (stream) await stream.send(records);
  else if (url) await postBasinRecords(url, records, env.BASIN_INGEST_TOKEN);
  return day;
}

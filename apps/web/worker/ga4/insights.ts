import { toEpochSeconds } from "../time.js";
import {
  ga4DateFromCompact,
  type RunReportRequest,
  runGa4Report,
} from "./report.js";
import {
  fetchGa4AccessToken,
  parseGa4ServiceAccount,
} from "./service-account.js";
import {
  GA4_SERIES_DAYS,
  GA4_TOP_ROWS,
  GA4_TOTALS_DAYS,
  type Ga4DayPoint,
  type Ga4NamedRow,
  type Ga4SessionRow,
  type Ga4Snapshot,
  type Ga4Totals,
  landingPagePath,
  topSessionRows,
} from "./snapshot.js";

export const GA4_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const GA4_SNAPSHOT_ID = "current";

const GA4_SNAPSHOT_SQL = `INSERT INTO ga4_insights (
  id, property_id, fetched_at, payload
) VALUES (?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  property_id = excluded.property_id,
  fetched_at = excluded.fetched_at,
  payload = excluded.payload`;

interface Ga4SyncEnv {
  DB?: Pick<D1Database, "prepare">;
  GA4_PROPERTY_ID?: string;
  GA4_SERVICE_ACCOUNT_JSON?: string;
}

type Ga4SyncStatus = "ok" | "skipped" | "unconfigured" | "error";

type Ga4RowCounts = Record<
  "daily" | "topPages" | "channels" | "sourceMedium" | "landingPages",
  number
>;

interface Ga4SyncResult {
  status: Ga4SyncStatus;
  reason?: string;
  fetchedAt?: number;
  rows?: Ga4RowCounts;
}

export function normalizeGa4PropertyId(raw: string | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  const id = trimmed.startsWith("properties/")
    ? trimmed.slice("properties/".length)
    : trimmed;
  return /^\d{1,20}$/.test(id) ? id : null;
}

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function dailyPoints(
  rows: {
    dimensions: string[];
    metrics: (number | null)[];
  }[]
): Ga4DayPoint[] {
  const points: Ga4DayPoint[] = [];
  for (const row of rows) {
    const date = ga4DateFromCompact(row.dimensions[0] ?? "");
    const views = finite(row.metrics[0]);
    const users = finite(row.metrics[1]);
    const sessions = finite(row.metrics[2]);
    if (!date || views === null || users === null || sessions === null) {
      continue;
    }
    points.push({ date, views, users, sessions });
  }
  return points.sort((a, b) => (a.date < b.date ? -1 : 1));
}

function namedRows(
  rows: { dimensions: string[]; metrics: (number | null)[] }[]
): Ga4NamedRow[] {
  const out: Ga4NamedRow[] = [];
  for (const row of rows) {
    const name = (row.dimensions[0] ?? "").trim();
    const views = finite(row.metrics[0]);
    const users = finite(row.metrics[1] ?? 0);
    if (!name || views === null) continue;
    out.push({ name: name.slice(0, 300), views, users: users ?? 0 });
  }
  return out.sort((a, b) => b.views - a.views).slice(0, GA4_TOP_ROWS);
}

function sessionRows(
  rows: { dimensions: string[]; metrics: (number | null)[] }[],
  name: (dimensions: string[]) => string
): Ga4SessionRow[] {
  const out: Ga4SessionRow[] = [];
  for (const row of rows) {
    const rowName = name(row.dimensions).slice(0, 300);
    const sessions = finite(row.metrics[0]);
    const users = finite(row.metrics[1] ?? 0);
    if (!rowName || sessions === null) continue;
    out.push({ name: rowName, sessions, users: users ?? 0 });
  }
  return topSessionRows(out);
}

function sourceMediumName([source, medium]: string[]): string {
  const sourceName = (source ?? "").trim();
  if (!sourceName) return "";
  return `${sourceName} / ${(medium ?? "").trim() || "(not set)"}`;
}

function totalsFromRows(
  rows: { dimensions: string[]; metrics: (number | null)[] }[]
): Ga4Totals | null {
  const row = rows[0];
  if (!row) return null;
  const views = finite(row.metrics[0]);
  const users = finite(row.metrics[1]);
  const sessions = finite(row.metrics[2]);
  const newUsers = finite(row.metrics[3]);
  if (
    views === null ||
    users === null ||
    sessions === null ||
    newUsers === null
  ) {
    return null;
  }
  return { views, users, sessions, newUsers };
}

const DAILY_REQUEST: RunReportRequest = {
  dateRanges: [
    { startDate: `${GA4_SERIES_DAYS - 1}daysAgo`, endDate: "today" },
  ],
  dimensions: [{ name: "date" }],
  metrics: [
    { name: "screenPageViews" },
    { name: "activeUsers" },
    { name: "sessions" },
  ],
  orderBys: [{ dimension: { dimensionName: "date" } }],
  limit: String(GA4_SERIES_DAYS + 10),
  keepEmptyRows: false,
};

const TOTALS_REQUEST: RunReportRequest = {
  dateRanges: [
    { startDate: `${GA4_TOTALS_DAYS - 1}daysAgo`, endDate: "today" },
  ],
  dimensions: [],
  metrics: [
    { name: "screenPageViews" },
    { name: "totalUsers" },
    { name: "sessions" },
    { name: "newUsers" },
  ],
  keepEmptyRows: false,
};

function topByRequest(dimension: string): RunReportRequest {
  return {
    dateRanges: [
      { startDate: `${GA4_TOTALS_DAYS - 1}daysAgo`, endDate: "today" },
    ],
    dimensions: [{ name: dimension }],
    metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }],
    orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
    limit: String(GA4_TOP_ROWS * 5),
    keepEmptyRows: false,
  };
}

function sessionsByRequest(dimensions: string[]): RunReportRequest {
  return {
    dateRanges: [
      { startDate: `${GA4_TOTALS_DAYS - 1}daysAgo`, endDate: "today" },
    ],
    dimensions: dimensions.map((name) => ({ name })),
    metrics: [{ name: "sessions" }, { name: "activeUsers" }],
    orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    limit: String(GA4_TOP_ROWS * 5),
    keepEmptyRows: false,
  };
}

async function writeGa4Snapshot(
  db: Pick<D1Database, "prepare">,
  snapshot: Ga4Snapshot
): Promise<void> {
  await db
    .prepare(GA4_SNAPSHOT_SQL)
    .bind(
      GA4_SNAPSHOT_ID,
      snapshot.propertyId,
      snapshot.fetchedAt,
      JSON.stringify(snapshot)
    )
    .run();
}

async function readGa4SnapshotFetchedAt(
  db: Pick<D1Database, "prepare">,
  id: string = GA4_SNAPSHOT_ID
): Promise<number | null> {
  const row = await db
    .prepare("SELECT fetched_at FROM ga4_insights WHERE id = ?")
    .bind(id)
    .first<{ fetched_at: number | null }>();
  const value = row?.fetched_at;
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

export async function syncGa4Insights(
  env: Ga4SyncEnv,
  opts: { now?: number; fetcher?: typeof fetch } = {}
): Promise<Ga4SyncResult> {
  const propertyId = normalizeGa4PropertyId(env.GA4_PROPERTY_ID);
  if (!propertyId)
    return { status: "unconfigured", reason: "property id unset" };

  const account = parseGa4ServiceAccount(env.GA4_SERVICE_ACCOUNT_JSON);
  if (!account) {
    return { status: "unconfigured", reason: "service account unset" };
  }
  if (!env.DB) {
    return { status: "unconfigured", reason: "D1 binding DB not configured" };
  }

  const fetcher = opts.fetcher ?? fetch;
  const nowSec = toEpochSeconds(opts.now ?? Date.now());

  try {
    const token = await fetchGa4AccessToken(account, {
      now: nowSec,
      fetcher,
    });

    const report = (request: RunReportRequest) =>
      runGa4Report(propertyId, token, request, fetcher);
    const [daily, totals, pages, channels, sourceMedium, landingPages] =
      await Promise.all([
        report(DAILY_REQUEST),
        report(TOTALS_REQUEST),
        report(topByRequest("pagePath")),
        report(sessionsByRequest(["sessionDefaultChannelGroup"])),
        report(sessionsByRequest(["sessionSource", "sessionMedium"])),
        report(sessionsByRequest(["landingPage"])),
      ]);

    const totalsRow = totalsFromRows(totals.rows);
    if (!totalsRow) {
      return { status: "error", reason: "GA4 returned no totals row" };
    }

    const snapshot: Ga4Snapshot = {
      version: 1,
      propertyId,
      fetchedAt: nowSec,
      daily: dailyPoints(daily.rows),
      totals: totalsRow,
      topPages: namedRows(pages.rows),
      channels: sessionRows(channels.rows, ([group]) => (group ?? "").trim()),
      sourceMedium: sessionRows(sourceMedium.rows, sourceMediumName),
      landingPages: sessionRows(landingPages.rows, ([page]) =>
        landingPagePath(page ?? "")
      ),
    };

    await writeGa4Snapshot(env.DB, snapshot);
    return {
      status: "ok",
      fetchedAt: nowSec,
      rows: {
        daily: snapshot.daily.length,
        topPages: snapshot.topPages.length,
        channels: snapshot.channels.length,
        sourceMedium: snapshot.sourceMedium.length,
        landingPages: snapshot.landingPages.length,
      },
    };
  } catch (error) {
    console.error("ga4 sync failed:", error);
    return {
      status: "error",
      reason:
        error instanceof Error &&
        (error.name === "Ga4AuthError" || error.name === "Ga4ReportError")
          ? error.message
          : "GA4 request failed",
    };
  }
}

export async function maybeSyncGa4Insights(
  env: Ga4SyncEnv,
  opts: {
    now?: number;
    fetcher?: typeof fetch;
    intervalMs?: number;
  } = {}
): Promise<Ga4SyncResult> {
  if (!normalizeGa4PropertyId(env.GA4_PROPERTY_ID)) {
    return { status: "unconfigured", reason: "property id unset" };
  }
  if (!parseGa4ServiceAccount(env.GA4_SERVICE_ACCOUNT_JSON)) {
    return { status: "unconfigured", reason: "service account unset" };
  }
  if (!env.DB) {
    return { status: "unconfigured", reason: "D1 binding DB not configured" };
  }

  const nowMs = opts.now ?? Date.now();
  const intervalMs = opts.intervalMs ?? GA4_SYNC_INTERVAL_MS;
  const last = await readGa4SnapshotFetchedAt(env.DB);
  if (last !== null && nowMs - last * 1000 < intervalMs) {
    return { status: "skipped", reason: "synced recently" };
  }
  return syncGa4Insights(env, { now: nowMs, fetcher: opts.fetcher });
}

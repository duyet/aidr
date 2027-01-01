import { GA4_SNAPSHOT_ID } from "../../worker/ga4/insights.js";
import {
  type Ga4Audience,
  type Ga4SessionRow,
  type Ga4Snapshot,
  ga4Audience,
  parseGa4Snapshot,
} from "../../worker/ga4/snapshot.js";
import { PAGE_VIEWS_SQL } from "../../worker/pageview.js";
import type { DbReader } from "./db";
import type { DayCount, NamedCount } from "./system-queries";
import type { UsageHistory } from "./usage-history";

type Ga4AudienceStatus = "available" | "stale" | "unconfigured" | "error";

export interface Ga4AudienceView {
  status: Ga4AudienceStatus;
  fetchedAt: number | null;
  audience: Ga4Audience | null;
  viewsPerDay: DayCount[];
  usersPerDay: DayCount[];
  topPages: NamedCount[];
  channels: NamedCount[];
  sourceMedium: NamedCount[];
  landingPages: NamedCount[];
}

interface DigestSizeCount {
  size: number;
  count: number;
}

export interface SubscriberAudience {
  confirmed: number;
  unconfirmed: number;
  bySource: NamedCount[];
  byLang: NamedCount[];
  byDigestSize: DigestSizeCount[];
  newPerDay: DayCount[];
  new7d: number;
  new28d: number;
}

export interface PageViewDay {
  date: string;
  human: number;
  bot: number;
  unsure: number;
}

export interface PageViewAudience {
  days: PageViewDay[];
  human: number;
  bot: number;
  unsure: number;
}

export interface AudienceStats {
  ga4: Ga4AudienceView;
  subscribers: SubscriberAudience;
  pageViews: PageViewAudience;
  usage?: UsageHistory;
}

export const GA4_STALE_AFTER_SECONDS = 48 * 60 * 60;

const WINDOW_DAYS = 90;

const SQL = {
  confirmedCount: "SELECT COUNT(*) AS c FROM subscribers WHERE confirmed = 1",
  totalCount: "SELECT COUNT(*) AS c FROM subscribers",
  new7d: `SELECT COUNT(*) AS c FROM subscribers
    WHERE confirmed = 1 AND created_at >= unixepoch('now', '-7 days')`,
  new28d: `SELECT COUNT(*) AS c FROM subscribers
    WHERE confirmed = 1 AND created_at >= unixepoch('now', '-28 days')`,
  newPerDay: `SELECT date(created_at, 'unixepoch') AS date, COUNT(*) AS count
    FROM subscribers
    WHERE confirmed = 1
      AND created_at IS NOT NULL
      AND created_at >= unixepoch('now', '-${WINDOW_DAYS} days')
    GROUP BY date ORDER BY date ASC`,
  byLang: `SELECT lang AS name, COUNT(*) AS count FROM subscribers
    WHERE confirmed = 1 GROUP BY name ORDER BY count DESC`,
} as const;

const BY_SOURCE_SQL = `SELECT COALESCE(src.source, 'unknown') AS name,
  COUNT(*) AS count
  FROM subscribers s
  LEFT JOIN subscriber_sources src ON src.email = s.email
  WHERE s.confirmed = 1
  GROUP BY name
  ORDER BY count DESC`;

const BY_DIGEST_SIZE_SQL = `SELECT COALESCE(digest_size, 5) AS size,
  COUNT(*) AS count
  FROM subscribers
  WHERE confirmed = 1
  GROUP BY size
  ORDER BY size ASC`;

const GA4_SELECT_SQL = `SELECT property_id, fetched_at, payload
  FROM ga4_insights
  WHERE id = ?`;

function firstRow<T>(res: { results?: unknown[] } | undefined): T | null {
  return ((res?.results ?? [])[0] as T) ?? null;
}

function resultRows<T>(res: { results?: unknown[] } | undefined): T[] {
  return (res?.results ?? []) as T[];
}

function scalar(res: { results?: unknown[] } | undefined): number {
  const value = firstRow<{ c: number | null }>(res)?.c;
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

let digestSizeSupported: boolean | null = null;

export function resetAudienceProbes(): void {
  digestSizeSupported = null;
}

async function hasDigestSize(db: DbReader): Promise<boolean> {
  if (digestSizeSupported !== null) return digestSizeSupported;
  try {
    await db.prepare("SELECT digest_size FROM subscribers LIMIT 1").all();
    digestSizeSupported = true;
  } catch {
    digestSizeSupported = false;
  }
  return digestSizeSupported;
}

function emptyGa4(status: Ga4AudienceStatus): Ga4AudienceView {
  return {
    status,
    fetchedAt: null,
    audience: null,
    viewsPerDay: [],
    usersPerDay: [],
    topPages: [],
    channels: [],
    sourceMedium: [],
    landingPages: [],
  };
}

function sessionCounts(rows: Ga4SessionRow[]): NamedCount[] {
  return rows.map((row) => ({ name: row.name, count: row.sessions }));
}

function ga4View(snapshot: Ga4Snapshot, nowSec: number): Ga4AudienceView {
  const stale = nowSec - snapshot.fetchedAt > GA4_STALE_AFTER_SECONDS;
  return {
    status: stale ? "stale" : "available",
    fetchedAt: snapshot.fetchedAt,
    audience: ga4Audience(snapshot),
    viewsPerDay: snapshot.daily.map((d) => ({ date: d.date, count: d.views })),
    usersPerDay: snapshot.daily.map((d) => ({ date: d.date, count: d.users })),
    topPages: snapshot.topPages.map((p) => ({ name: p.name, count: p.views })),
    channels: sessionCounts(snapshot.channels),
    sourceMedium: sessionCounts(snapshot.sourceMedium),
    landingPages: sessionCounts(snapshot.landingPages),
  };
}

async function loadGa4Audience(
  db: DbReader,
  nowSec: number
): Promise<Ga4AudienceView> {
  let row: { property_id: string; fetched_at: number; payload: string } | null;
  try {
    row = await db
      .prepare(GA4_SELECT_SQL)
      .bind(GA4_SNAPSHOT_ID)
      .first<{ property_id: string; fetched_at: number; payload: string }>();
  } catch (error) {
    console.error("audience/ga4 read failed:", error);
    return emptyGa4("error");
  }

  if (!row) return emptyGa4("unconfigured");

  const snapshot = parseGa4Snapshot(row.payload);
  if (!snapshot) {
    console.error("audience/ga4 snapshot failed validation");
    return { ...emptyGa4("error"), fetchedAt: row.fetched_at ?? null };
  }
  return ga4View(snapshot, nowSec);
}

async function loadSubscribers(
  db: DbReader,
  withDigestSize: boolean
): Promise<SubscriberAudience> {
  const plan: [keyof SubscriberAudience, string][] = [
    ["confirmed", SQL.confirmedCount],
    ["unconfirmed", SQL.totalCount],
    ["new7d", SQL.new7d],
    ["new28d", SQL.new28d],
    ["newPerDay", SQL.newPerDay],
    ["byLang", SQL.byLang],
    ["bySource", BY_SOURCE_SQL],
  ];
  if (withDigestSize) {
    plan.push(["byDigestSize", BY_DIGEST_SIZE_SQL]);
  }

  const results = await db.batch(plan.map(([, sql]) => db.prepare(sql)));
  const rows = new Map<string, { results?: unknown[] }>();
  for (const [index, [key]] of plan.entries()) {
    rows.set(key, results[index] ?? {});
  }

  const confirmed = scalar(rows.get("confirmed"));
  const all = scalar(rows.get("unconfirmed"));

  return {
    confirmed,
    unconfirmed: Math.max(all - confirmed, 0),
    bySource: resultRows<NamedCount>(rows.get("bySource")),
    byLang: resultRows<NamedCount>(rows.get("byLang")),
    byDigestSize: resultRows<{ size: number; count: number }>(
      rows.get("byDigestSize")
    ).map((row) => ({
      size: Number(row.size) || 0,
      count: Number(row.count) || 0,
    })),
    newPerDay: resultRows<DayCount>(rows.get("newPerDay")),
    new7d: scalar(rows.get("new7d")),
    new28d: scalar(rows.get("new28d")),
  };
}

export function pageViewsFrom(
  rows: { date?: string; class?: string; count?: number }[]
): PageViewAudience {
  const days = new Map<string, PageViewDay>();
  const totals = { human: 0, bot: 0, unsure: 0 };
  for (const row of rows) {
    const cls = row.class;
    if (cls !== "human" && cls !== "bot" && cls !== "unsure") continue;
    if (typeof row.date !== "string" || row.date.length === 0) continue;
    const n = typeof row.count === "number" && row.count > 0 ? row.count : 0;
    if (n === 0) continue;
    const day = days.get(row.date) ?? {
      date: row.date,
      human: 0,
      bot: 0,
      unsure: 0,
    };
    day[cls] += n;
    days.set(row.date, day);
    totals[cls] += n;
  }
  return { days: [...days.values()], ...totals };
}

async function loadPageViews(db: DbReader): Promise<PageViewAudience> {
  const res = await db
    .prepare(PAGE_VIEWS_SQL)
    .all<{ date: string; class: string; count: number }>();
  return pageViewsFrom(res.results ?? []);
}

export async function loadAudienceStats(
  db: DbReader,
  opts: { now?: number } = {}
): Promise<AudienceStats> {
  const nowSec = Math.floor((opts.now ?? Date.now()) / 1000);
  const [ga4, subscribers, pageViews] = await Promise.all([
    loadGa4Audience(db, nowSec),
    hasDigestSize(db).then((withDigestSize) =>
      loadSubscribers(db, withDigestSize)
    ),
    loadPageViews(db),
  ]);
  return { ga4, subscribers, pageViews };
}

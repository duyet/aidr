import type { PageType } from "../src/lib/analytics/events.js";
import { pageType } from "../src/lib/analytics/landing.js";
import {
  isBotUserAgent,
  isVerifiedBot,
  READ_ROW_CAP,
  READ_SIGNALS,
  type ReadSignal,
  type ViewClass,
} from "./reads.js";

export interface PageBeacon {
  path: string;
  signal: ReadSignal | null;
  webdriver: boolean;
}

function oneOf<T extends string>(
  values: readonly T[],
  value: unknown
): value is T {
  return (
    typeof value === "string" && (values as readonly string[]).includes(value)
  );
}

/** A page report, not a story read. The path is mapped and never stored. */
export function isPageViewRequest(body: string): boolean {
  try {
    const raw = JSON.parse(body) as Record<string, unknown>;
    return (
      typeof raw === "object" &&
      raw !== null &&
      "path" in raw &&
      !("item_id" in raw)
    );
  } catch {
    return false;
  }
}

export function parsePageBeacon(raw: unknown): PageBeacon | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { path, signal, webdriver } = raw as Record<string, unknown>;
  if (typeof path !== "string" || !isPagePath(path)) return null;
  if (signal !== undefined && !oneOf(READ_SIGNALS, signal)) return null;
  if (webdriver !== undefined && typeof webdriver !== "boolean") return null;
  return {
    path,
    signal: signal === undefined ? null : signal,
    webdriver: webdriver === true,
  };
}

function isPagePath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 200 &&
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("?") &&
    !path.includes("#") &&
    !path.includes("\\") &&
    !/\s/.test(path)
  );
}

export function pageViewClass(input: {
  ua: string | null;
  webdriver: boolean;
  cf: unknown;
  signal: ReadSignal | null;
}): ViewClass {
  if (isBotUserAgent(input.ua) || input.webdriver || isVerifiedBot(input.cf)) {
    return "bot";
  }
  if (input.signal === "act" || input.signal === "upgrade") return "human";
  return "unsure";
}

const COUNT_PAGE = `INSERT INTO page_views (date, page_type, class, count)
  VALUES (?, ?, ?, 1)
  ON CONFLICT(date, page_type, class) DO UPDATE SET count = count + 1
  WHERE page_views.count < ?`;

/** Move one unsure view only when the human row still has room. */
const MOVE_PAGE = `UPDATE page_views SET count = count - 1
  WHERE date = ? AND page_type = ? AND class = 'unsure' AND count > 0
    AND COALESCE((
      SELECT p.count FROM page_views p
      WHERE p.date = ? AND p.page_type = ? AND p.class = 'human'
    ), 0) < ?`;

export const PAGE_VIEWS_SQL = `SELECT date, class, SUM(count) AS count
  FROM page_views
  WHERE date >= date('now', '-27 days') AND count > 0
  GROUP BY date, class
  ORDER BY date ASC`;

export async function decidePageView(input: {
  ua: string | null;
  fetchSite: string | null;
  cf?: unknown;
  ip: string | null;
  limiter: RateLimit | undefined;
  body: string;
  db: D1Database;
  day: string;
}): Promise<204 | 400> {
  if (input.fetchSite === "cross-site") return 204;
  let raw: unknown;
  try {
    raw = JSON.parse(input.body);
  } catch {
    return isBotUserAgent(input.ua) ? 204 : 400;
  }
  const beacon = parsePageBeacon(raw);
  if (!beacon) return isBotUserAgent(input.ua) ? 204 : 400;
  const type = pageType(beacon.path);
  const visitor = pageViewClass({
    ua: input.ua,
    webdriver: beacon.webdriver,
    cf: input.cf,
    signal: beacon.signal,
  });
  if (input.limiter) {
    if (!input.ip) return 204;
    const signal = beacon.signal === "upgrade" ? "upgrade" : visitor;
    const { success } = await input.limiter.limit({
      key: `${input.ip}|page|${type}|${signal}`,
    });
    if (!success) return 204;
  }
  if (visitor === "bot" && beacon.signal === "upgrade") return 204;
  if (beacon.signal === "upgrade" && visitor === "human") {
    const moved = await input.db
      .prepare(MOVE_PAGE)
      .bind(input.day, type, input.day, type, READ_ROW_CAP)
      .run();
    if ((moved.meta.changes ?? 0) === 0) return 204;
    await input.db
      .prepare(COUNT_PAGE)
      .bind(input.day, type, "human", READ_ROW_CAP)
      .run();
    return 204;
  }
  await input.db
    .prepare(COUNT_PAGE)
    .bind(input.day, type, visitor, READ_ROW_CAP)
    .run();
  return 204;
}

export type { PageType };

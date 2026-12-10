/**
 * Pure date rules for the day archive page (`/date/YYYY-MM-DD`).
 *
 * A day is the audience calendar day (`AUDIENCE_TIMEZONE`,
 * Asia/Ho_Chi_Minh) — the key `tldr_snapshots.date` is written under and the
 * day the Telegram and email editions are sent for (ALGORITHM.md §10–12), so
 * the page's digest and story list describe the same day.
 */
import {
  AUDIENCE_TIMEZONE,
  AUDIENCE_UTC_OFFSET,
  localCalendarDate,
} from "../../worker/time.js";
import { withLang } from "./locale-url";
import type { Lang } from "./types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_SEC = 86_400;

/** Ranks still move for 72h after publish (ALGORITHM.md §7); then a day freezes. */
const DAY_ARCHIVE_SETTLE_DAYS = 3;

/**
 * Settled past days: the stories and digest no longer change. The cached HTML
 * still names a build's `/assets/*` chunks, so s-maxage plus
 * stale-while-revalidate stays inside `ASSET_RETENTION_MS` (html-cache.test.ts).
 */
export const DAY_ARCHIVE_SETTLED_CACHE_CONTROL =
  "public, max-age=3600, s-maxage=86400, stale-while-revalidate=43200";
/**
 * The settled day's HTML page. It also asks the Worker cache and its R2 copy
 * for the settled window (`EDGE_FRESH_HINT_HEADER`), which is the long
 * layer, so the CDN and browser layers on top stay short and the sum stays
 * inside retention.
 */
export const DAY_PAGE_SETTLED_CACHE_CONTROL =
  "public, max-age=3600, s-maxage=3600, stale-while-revalidate=3600";
export const DAY_ARCHIVE_RECENT_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

export function latestArchiveDate(nowMs: number): string {
  return localCalendarDate(nowMs, AUDIENCE_TIMEZONE);
}

/**
 * A real calendar date in `YYYY-MM-DD` that is not in the future, else
 * null. `2026-02-30` does not round-trip and is rejected.
 */
export function parseArchiveDate(raw: unknown, nowMs: number): string | null {
  if (typeof raw !== "string" || !DATE_RE.test(raw)) return null;
  const ms = Date.parse(`${raw}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  if (new Date(ms).toISOString().slice(0, 10) !== raw) return null;
  if (raw > latestArchiveDate(nowMs)) return null;
  return raw;
}

export function dayBoundsSec(date: string): { start: number; end: number } {
  const start = Math.floor(
    Date.parse(`${date}T00:00:00${AUDIENCE_UTC_OFFSET}`) / 1000
  );
  return { start, end: start + DAY_SEC };
}

export function archiveDateOfSec(sec: number): string | null {
  const ms = sec * 1000;
  return Number.isFinite(new Date(ms).getTime())
    ? localCalendarDate(ms, AUDIENCE_TIMEZONE)
    : null;
}

export function dayArchivePath(date: string, lang?: Lang): string {
  const path = `/date/${date}`;
  return lang ? withLang(path, lang) : path;
}

export function dayArchiveOgPath(date: string, lang?: Lang): string {
  const path = `/api/og/date/${date}.png`;
  return lang ? withLang(path, lang) : path;
}

export function dayArchiveMarkdownPath(date: string, lang?: Lang): string {
  const path = `/date/${date}.md`;
  return lang ? withLang(path, lang) : path;
}

export function isSettledArchiveDate(date: string, nowMs: number): boolean {
  const settledBefore = localCalendarDate(
    nowMs - DAY_ARCHIVE_SETTLE_DAYS * DAY_SEC * 1000,
    AUDIENCE_TIMEZONE
  );
  return date < settledBefore;
}

export function dayArchiveCacheControl(date: string, nowMs: number): string {
  return isSettledArchiveDate(date, nowMs)
    ? DAY_ARCHIVE_SETTLED_CACHE_CONTROL
    : DAY_ARCHIVE_RECENT_CACHE_CONTROL;
}

/** `dayArchiveCacheControl` for the day's HTML page (settled hint on top). */
export function dayPageCacheControl(date: string, nowMs: number): string {
  return isSettledArchiveDate(date, nowMs)
    ? DAY_PAGE_SETTLED_CACHE_CONTROL
    : DAY_ARCHIVE_RECENT_CACHE_CONTROL;
}

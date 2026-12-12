import {
  AUDIENCE_TIMEZONE,
  AUDIENCE_UTC_OFFSET,
  localCalendarDate,
} from "../../worker/time.js";
import { withLang } from "./locale-url";
import type { Lang } from "./types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_SEC = 86_400;

const DAY_ARCHIVE_SETTLE_DAYS = 3;

export const DAY_ARCHIVE_SETTLED_CACHE_CONTROL =
  "public, max-age=3600, s-maxage=86400, stale-while-revalidate=43200";
export const DAY_PAGE_SETTLED_CACHE_CONTROL =
  "public, max-age=3600, s-maxage=3600, stale-while-revalidate=3600";
export const DAY_ARCHIVE_RECENT_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

export function latestArchiveDate(nowMs: number): string {
  return localCalendarDate(nowMs, AUDIENCE_TIMEZONE);
}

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

export function dayPageCacheControl(date: string, nowMs: number): string {
  return isSettledArchiveDate(date, nowMs)
    ? DAY_PAGE_SETTLED_CACHE_CONTROL
    : DAY_ARCHIVE_RECENT_CACHE_CONTROL;
}

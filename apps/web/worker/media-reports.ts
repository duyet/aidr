/**
 * `POST /api/report`: a reader of the iPhone app reports a bad story picture
 * or video (wrong, broken or offensive). One row per story, media URL and
 * reporter IP hash in `media_reports` (0087); the owner and agents read them
 * through `GET /api/admin/media-reports` and the `list_media_reports` MCP tool.
 *
 * Only the iOS app (release or dev build) is read: its custom header forces
 * a CORS preflight no browser passes. The raw IP is never stored; each hash
 * may file `MAX_REPORTS_PER_IP_PER_DAY` reports a day, and a repeat report of
 * the same media is a no-op.
 */
import { classifyClient } from "../src/lib/usage.js";
import { hashIp, ONE_DAY_SEC } from "./rate-limit.js";
import type { Env } from "./types.js";
import { isStoryId } from "./votes.js";

export const MEDIA_REPORT_KINDS = ["image", "video"] as const;
export type MediaReportKind = (typeof MEDIA_REPORT_KINDS)[number];

export const MAX_REPORTS_PER_IP_PER_DAY = 30;
export const MAX_MEDIA_URL_LENGTH = 2048;
export const MAX_REPORT_BODY_BYTES = 4096;

export interface MediaReport {
  itemId: string;
  kind: MediaReportKind;
  url: string;
}

function isMediaUrl(value: string): boolean {
  if (value.length > MAX_MEDIA_URL_LENGTH) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** `{ item_id, kind, url }`, or null for anything else. */
export function parseMediaReport(body: string): MediaReport | null {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const { item_id, kind, url } = raw as Record<string, unknown>;
  if (typeof item_id !== "string" || !isStoryId(item_id)) return null;
  if (
    typeof kind !== "string" ||
    !(MEDIA_REPORT_KINDS as readonly string[]).includes(kind)
  ) {
    return null;
  }
  if (typeof url !== "string" || !isMediaUrl(url)) return null;
  return { itemId: item_id, kind: kind as MediaReportKind, url };
}

export type MediaReportStatus = 204 | 400 | 404 | 413 | 429;

export async function decideMediaReport(input: {
  headers: Headers;
  ip: string | null;
  body: string;
  db: D1Database;
  now: number;
}): Promise<MediaReportStatus> {
  const identity = classifyClient(input.headers);
  const fromApp =
    identity.client === "ios-app" || identity.client === "ios-dev";
  if (!fromApp || !input.ip) return 204;
  if (new TextEncoder().encode(input.body).byteLength > MAX_REPORT_BODY_BYTES) {
    return 413;
  }
  const report = parseMediaReport(input.body);
  if (!report) return 400;
  const item = await input.db
    .prepare("SELECT 1 FROM items WHERE id = ? AND status = 'published'")
    .bind(report.itemId)
    .first();
  if (!item) return 404;
  const ipHash = await hashIp(input.ip);
  const since = input.now - ONE_DAY_SEC * 1000;
  // The cap and the insert are one statement, so parallel taps cannot all
  // read the same count. A repeat of the same media is ignored, not counted.
  const result = await input.db
    .prepare(
      `INSERT OR IGNORE INTO media_reports (item_id, kind, media_url, ip_hash, app_version, created_at)
       SELECT ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM media_reports WHERE ip_hash = ? AND created_at >= ?) < ?`
    )
    .bind(
      report.itemId,
      report.kind,
      report.url,
      ipHash,
      identity.appVersion || null,
      input.now,
      ipHash,
      since,
      MAX_REPORTS_PER_IP_PER_DAY
    )
    .run();
  if (result.meta.changes > 0) return 204;
  const repeat = await input.db
    .prepare(
      "SELECT 1 FROM media_reports WHERE item_id = ? AND media_url = ? AND ip_hash = ?"
    )
    .bind(report.itemId, report.url, ipHash)
    .first();
  return repeat ? 204 : 429;
}

/** The newest reports of the last `days` (1 to 90, default 7), with the
 *  story's title, newest first, and how many readers reported each media URL. */
export async function listMediaReports(env: Env, daysParam?: unknown) {
  const parsed = Number(daysParam);
  const days =
    Number.isInteger(parsed) && parsed >= 1 ? Math.min(parsed, 90) : 7;
  const since = Date.now() - days * ONE_DAY_SEC * 1000;
  const { results } = await env.DB.prepare(
    `SELECT r.item_id, r.kind, r.media_url, COUNT(*) AS reports,
            MAX(r.created_at) AS last_reported_at, i.title, i.url
     FROM media_reports r
     LEFT JOIN items i ON i.id = r.item_id
     WHERE r.created_at >= ?
     GROUP BY r.item_id, r.media_url
     ORDER BY last_reported_at DESC
     LIMIT 200`
  )
    .bind(since)
    .all();
  return { days, reports: results ?? [] };
}

/**
 * `POST /api/report`: one table, `reader_reports` (0094), for every report a
 * reader can send from the iPhone app or the website: a wrong summary or
 * translation, a bad picture or video, a broken link, a wrong Explain answer,
 * or free-text feedback. The iPhone is read by its client header; the website
 * by `Sec-Fetch-Site: same-origin` and the site's `Origin`. No CORS is added,
 * so no other site can post. The extension sends readers to the site's sheet.
 *
 * Three body shapes parse: v2 (`{ v: 2, target, reason, ... }`) and the two
 * bodies installed iPhone builds still send, `{ item_id, kind: image|video,
 * url }` and `{ item_id, kind: "explain", ... }`. Any unknown key in a v2 or
 * Explain body is a 400, so answer text cannot arrive by accident (privacy
 * rule C6). Only `feedback` may carry a note (500 characters), which is never
 * sent to a model or copied into a public issue and is nulled after 90 days.
 *
 * The raw IP is never stored: the reporter is its hash. A reader may file
 * `MAX_REPORTS_PER_READER_PER_DAY` reports and `MAX_NOTES_PER_READER_PER_DAY`
 * notes a day; a repeat report of the same thing is a no-op.
 */
import { EXPLAIN_KINDS } from "../src/lib/explain.js";
import { SITE_URL } from "../src/lib/site.js";
import { classifyClient } from "../src/lib/usage.js";
import { hashIp } from "./rate-limit.js";
import type { Env } from "./types.js";
import { isStoryId } from "./votes.js";

export const REPORT_REASONS = {
  summary: ["wrong_fact", "wrong_number", "unclear", "too_long", "too_short"],
  translation: ["bad_translation", "wrong_fact", "english_left"],
  picture: ["wrong_picture", "broken", "offensive"],
  video: ["wrong_picture", "broken", "offensive"],
  link: ["broken", "paywall", "wrong_page"],
  explain: ["wrong"],
  feedback: ["bug", "idea", "other"],
} as const;

export type ReportTarget = keyof typeof REPORT_REASONS;
export const REPORT_TARGETS = Object.keys(REPORT_REASONS) as ReportTarget[];

const LENGTHS = ["very_short", "short", "medium"] as const;
const PROVENANCES = ["prepared", "on_device"] as const;
const REPORT_STATUSES = [
  "new",
  "acted",
  "escalated",
  "filed",
  "dismissed",
] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export const MAX_REPORTS_PER_READER_PER_DAY = 30;
export const MAX_NOTES_PER_READER_PER_DAY = 3;
export const MAX_NOTE_CHARS = 500;
export const MAX_MEDIA_URL_LENGTH = 2048;
// A media URL may be 2048 characters, so the body cap leaves room for it.
export const MAX_REPORT_BODY_BYTES = 4096;
export const NOTE_RETENTION_DAYS = 90;
export const REPORT_RETENTION_DAYS = 365;

type Field =
  | "item_id"
  | "lang"
  | "length"
  | "prompt_version"
  | "media_url"
  | "explain_kind"
  | "provenance"
  | "note";

/** Which keys each target takes beyond `v`, `target` and `reason`. */
const TARGET_FIELDS: Record<
  ReportTarget,
  { required: readonly Field[]; optional: readonly Field[] }
> = {
  summary: {
    required: ["item_id", "lang"],
    optional: ["length", "prompt_version"],
  },
  translation: {
    required: ["item_id", "lang"],
    optional: ["length", "prompt_version"],
  },
  picture: { required: ["item_id"], optional: ["lang", "media_url"] },
  video: { required: ["item_id"], optional: ["lang", "media_url"] },
  link: { required: ["item_id"], optional: ["lang"] },
  explain: {
    required: ["item_id", "lang", "explain_kind", "provenance"],
    optional: [],
  },
  feedback: { required: [], optional: ["item_id", "note"] },
};

export interface ReaderReport {
  itemId: string | null;
  lang: "en" | "vi" | null;
  target: ReportTarget;
  reason: string;
  length: (typeof LENGTHS)[number] | null;
  promptVersion: number | null;
  mediaUrl: string | null;
  explainKind: string | null;
  provenance: (typeof PROVENANCES)[number] | null;
  note: string | null;
}

function parseObject(body: string): Record<string, unknown> | null {
  try {
    const raw: unknown = JSON.parse(body);
    return typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isMediaUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_MEDIA_URL_LENGTH) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function oneOf<T extends string>(
  list: readonly T[],
  value: unknown
): value is T {
  return (
    typeof value === "string" && (list as readonly string[]).includes(value)
  );
}

const EMPTY: ReaderReport = {
  itemId: null,
  lang: null,
  target: "feedback",
  reason: "",
  length: null,
  promptVersion: null,
  mediaUrl: null,
  explainKind: null,
  provenance: null,
  note: null,
};

function parseV2(raw: Record<string, unknown>): ReaderReport | null {
  const { target, reason } = raw;
  if (raw.v !== 2 || !oneOf(REPORT_TARGETS, target)) return null;
  if (!oneOf(REPORT_REASONS[target], reason)) return null;
  const spec = TARGET_FIELDS[target];
  const allowed = new Set<string>([
    "v",
    "target",
    "reason",
    ...spec.required,
    ...spec.optional,
  ]);
  if (Object.keys(raw).some((key) => !allowed.has(key))) return null;
  if (spec.required.some((key) => raw[key] === undefined)) return null;

  const report: ReaderReport = { ...EMPTY, target, reason };
  if (raw.item_id !== undefined) {
    if (typeof raw.item_id !== "string" || !isStoryId(raw.item_id)) return null;
    report.itemId = raw.item_id;
  }
  if (raw.lang !== undefined) {
    if (raw.lang !== "en" && raw.lang !== "vi") return null;
    if (target === "translation" && raw.lang !== "vi") return null;
    report.lang = raw.lang;
  }
  if (raw.length !== undefined) {
    if (!oneOf(LENGTHS, raw.length)) return null;
    report.length = raw.length;
  }
  if (raw.prompt_version !== undefined) {
    if (!Number.isInteger(raw.prompt_version)) return null;
    report.promptVersion = raw.prompt_version as number;
  }
  if (raw.media_url !== undefined) {
    if (!isMediaUrl(raw.media_url)) return null;
    report.mediaUrl = raw.media_url;
  }
  if (raw.explain_kind !== undefined) {
    if (!oneOf(EXPLAIN_KINDS, raw.explain_kind)) return null;
    report.explainKind = raw.explain_kind;
  }
  if (raw.provenance !== undefined) {
    if (!oneOf(PROVENANCES, raw.provenance)) return null;
    report.provenance = raw.provenance;
  }
  if (raw.note !== undefined) {
    if (typeof raw.note !== "string") return null;
    const note = raw.note.trim();
    if (note.length > MAX_NOTE_CHARS) return null;
    report.note = note || null;
  }
  return report;
}

/** The body installed iPhone builds send for a bad picture or video. */
function parseOldMedia(raw: Record<string, unknown>): ReaderReport | null {
  const { item_id, kind, url } = raw;
  if (typeof item_id !== "string" || !isStoryId(item_id)) return null;
  if (kind !== "image" && kind !== "video") return null;
  if (!isMediaUrl(url)) return null;
  return {
    ...EMPTY,
    itemId: item_id,
    target: kind === "image" ? "picture" : "video",
    reason: kind === "image" ? "wrong_picture" : "broken",
    mediaUrl: url,
  };
}

const OLD_EXPLAIN_KEYS = [
  "item_id",
  "kind",
  "lang",
  "explain_kind",
  "provenance",
];

/** The body installed iPhone builds send for a wrong Explain answer. */
function parseOldExplain(raw: Record<string, unknown>): ReaderReport | null {
  if (Object.keys(raw).some((key) => !OLD_EXPLAIN_KEYS.includes(key))) {
    return null;
  }
  const { item_id, lang, explain_kind, provenance } = raw;
  if (typeof item_id !== "string" || !isStoryId(item_id)) return null;
  if (lang !== "en" && lang !== "vi") return null;
  if (!oneOf(EXPLAIN_KINDS, explain_kind)) return null;
  if (!oneOf(PROVENANCES, provenance)) return null;
  return {
    ...EMPTY,
    itemId: item_id,
    lang,
    target: "explain",
    reason: "wrong",
    explainKind: explain_kind,
    provenance,
  };
}

/** A v2 body or either old body, or null for anything else. */
export function parseReaderReport(body: string): ReaderReport | null {
  const raw = parseObject(body);
  if (!raw) return null;
  if (raw.v !== undefined) return parseV2(raw);
  if (raw.kind === "explain") return parseOldExplain(raw);
  return parseOldMedia(raw);
}

export type ReaderReportStatus = 204 | 400 | 403 | 404 | 413 | 429;

type ReportClient = "web" | "ios";

function reportClient(headers: Headers): ReportClient | null {
  const identity = classifyClient(headers);
  if (identity.client === "ios-app" || identity.client === "ios-dev") {
    return "ios";
  }
  if (
    headers.get("Sec-Fetch-Site") === "same-origin" &&
    headers.get("Origin") === SITE_URL
  ) {
    return "web";
  }
  return null;
}

export async function decideReaderReport(input: {
  headers: Headers;
  ip: string | null;
  body: string;
  db: D1Database;
  now: number;
}): Promise<ReaderReportStatus> {
  const client = reportClient(input.headers);
  const site = input.headers.get("Sec-Fetch-Site");
  if (!client && site && site !== "same-origin" && site !== "none") return 403;
  if (!client || !input.ip) return 204;
  if (new TextEncoder().encode(input.body).byteLength > MAX_REPORT_BODY_BYTES) {
    return 413;
  }
  const report = parseReaderReport(input.body);
  if (!report) return 400;
  if (report.itemId) {
    const item = await input.db
      .prepare("SELECT 1 FROM items WHERE id = ? AND status = 'published'")
      .bind(report.itemId)
      .first();
    if (!item) return 404;
  }
  const reporter = await hashIp(input.ip);
  const since = input.now - DAY_MS;
  const appVersion = classifyClient(input.headers).appVersion || null;
  // The caps and the insert are one statement, so parallel taps cannot all
  // read the same count. A repeat of the same report is ignored, not counted.
  const result = await input.db
    .prepare(
      `INSERT OR IGNORE INTO reader_reports
         (item_id, lang, target, reason, length, prompt_version, media_url, explain_kind, provenance, note, client, app_version, reporter, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM reader_reports WHERE reporter = ? AND created_at >= ?) < ?
         AND (? = 0 OR (SELECT COUNT(*) FROM reader_reports WHERE reporter = ? AND note IS NOT NULL AND created_at >= ?) < ?)`
    )
    .bind(
      report.itemId,
      report.lang,
      report.target,
      report.reason,
      report.length,
      report.promptVersion,
      report.mediaUrl,
      report.explainKind,
      report.provenance,
      report.note,
      client,
      appVersion,
      reporter,
      input.now,
      reporter,
      since,
      MAX_REPORTS_PER_READER_PER_DAY,
      report.note ? 1 : 0,
      reporter,
      since,
      MAX_NOTES_PER_READER_PER_DAY
    )
    .run();
  if (result.meta.changes > 0) return 204;
  if (report.target === "feedback") return 429;
  const repeat = await input.db
    .prepare(
      `SELECT 1 FROM reader_reports
       WHERE COALESCE(item_id, '') = ? AND target = ? AND COALESCE(lang, '') = ?
         AND COALESCE(length, '') = ? AND COALESCE(media_url, '') = ?
         AND COALESCE(explain_kind, '') = ? AND COALESCE(provenance, '') = ? AND reporter = ?`
    )
    .bind(
      report.itemId ?? "",
      report.target,
      report.lang ?? "",
      report.length ?? "",
      report.mediaUrl ?? "",
      report.explainKind ?? "",
      report.provenance ?? "",
      reporter
    )
    .first();
  return repeat ? 204 : 429;
}

interface ReportGroupRow {
  item_id: string | null;
  target: string;
  lang: string | null;
  length: string | null;
  status: string;
  reporters: number;
  reports: number;
  reasons: string;
  ids: string;
  media_urls: string | null;
  last_reported_at: number;
  title: string | null;
  url: string | null;
}

const NOTES_PER_GROUP = 3;

/** Reports of the last `days` (1 to 90, default 7), grouped per story,
 *  target, language, length and status, newest first: distinct reporters,
 *  reasons, row ids for `decideReaderReports`, the story's title and link, and
 *  the newest three notes. `target` and `status` filter when they name a
 *  known value. */
export async function listReaderReports(
  env: Env,
  filters: { days?: unknown; target?: unknown; status?: unknown } = {}
) {
  const parsed = Number(filters.days);
  const days =
    Number.isInteger(parsed) && parsed >= 1 ? Math.min(parsed, 90) : 7;
  const since = Date.now() - days * DAY_MS;
  const target = oneOf(REPORT_TARGETS, filters.target) ? filters.target : null;
  const status = oneOf(REPORT_STATUSES, filters.status) ? filters.status : null;
  const where = `r.created_at >= ? AND (? IS NULL OR r.target = ?) AND (? IS NULL OR r.status = ?)`;
  const args = [since, target, target, status, status];
  const { results } = await env.DB.prepare(
    `SELECT r.item_id, r.target, r.lang, r.length, r.status,
            COUNT(DISTINCT r.reporter) AS reporters, COUNT(*) AS reports,
            GROUP_CONCAT(DISTINCT r.reason) AS reasons, GROUP_CONCAT(r.id) AS ids,
            GROUP_CONCAT(DISTINCT r.media_url) AS media_urls,
            MAX(r.created_at) AS last_reported_at, i.title, i.url
     FROM reader_reports r
     LEFT JOIN items i ON i.id = r.item_id
     WHERE ${where}
     GROUP BY r.item_id, r.target, r.lang, r.length, r.status
     ORDER BY last_reported_at DESC
     LIMIT 200`
  )
    .bind(...args)
    .all<ReportGroupRow>();
  const { results: noteRows } = await env.DB.prepare(
    `SELECT r.item_id, r.target, r.lang, r.length, r.status, r.note
     FROM reader_reports r
     WHERE ${where} AND r.note IS NOT NULL
     ORDER BY r.created_at DESC
     LIMIT 1000`
  )
    .bind(...args)
    .all<{
      item_id: string | null;
      target: string;
      lang: string | null;
      length: string | null;
      status: string;
      note: string;
    }>();
  const key = (r: {
    item_id: string | null;
    target: string;
    lang: string | null;
    length: string | null;
    status: string;
  }) => JSON.stringify([r.item_id, r.target, r.lang, r.length, r.status]);
  const notes = new Map<string, string[]>();
  for (const row of noteRows ?? []) {
    const list = notes.get(key(row)) ?? [];
    if (list.length < NOTES_PER_GROUP) list.push(row.note);
    notes.set(key(row), list);
  }
  const reports = (results ?? []).map((row) => ({
    item_id: row.item_id,
    target: row.target,
    lang: row.lang,
    length: row.length,
    status: row.status,
    reporters: row.reporters,
    reports: row.reports,
    reasons: row.reasons.split(","),
    ids: row.ids.split(",").map(Number),
    media_urls: row.media_urls ? row.media_urls.split(",") : [],
    last_reported_at: row.last_reported_at,
    title: row.title,
    url: row.url,
    notes: notes.get(key(row)) ?? [],
  }));
  return { days, reports };
}

const DECIDE_STATUSES = ["acted", "dismissed", "filed"] as const;
const MAX_DECIDE_IDS = 200;

/** `{ ids, status: "acted" | "dismissed" | "filed", issue? }`: marks rows read
 *  from `listReaderReports`. `filed` needs the issue number. */
export async function decideReaderReports(
  env: Env,
  body: unknown
): Promise<{ updated: number } | { error: string; status: number }> {
  const raw =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  const { ids, status, issue } = raw;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > MAX_DECIDE_IDS ||
    !ids.every((id) => Number.isInteger(id) && (id as number) > 0)
  ) {
    return { error: `ids: 1 to ${MAX_DECIDE_IDS} row ids`, status: 400 };
  }
  if (!oneOf(DECIDE_STATUSES, status)) {
    return { error: "status: acted, dismissed or filed", status: 400 };
  }
  if (
    status === "filed" &&
    !(Number.isInteger(issue) && (issue as number) > 0)
  ) {
    return {
      error: "issue: the issue number a filed report needs",
      status: 400,
    };
  }
  const marks = ids.map(() => "?").join(",");
  const result = await env.DB.prepare(
    `UPDATE reader_reports SET status = ?, issue = ? WHERE id IN (${marks})`
  )
    .bind(status, status === "filed" ? issue : null, ...ids)
    .run();
  return { updated: result.meta.changes };
}

/** Nulls notes after 90 days and deletes reports after 365. Called once per
 *  workflow run. Never throws: the table is absent in some envs. */
export async function pruneReaderReports(
  db: D1Database,
  now = Date.now()
): Promise<void> {
  try {
    await db
      .prepare(
        "UPDATE reader_reports SET note = NULL WHERE note IS NOT NULL AND created_at < ?"
      )
      .bind(now - NOTE_RETENTION_DAYS * DAY_MS)
      .run();
    await db
      .prepare("DELETE FROM reader_reports WHERE created_at < ?")
      .bind(now - REPORT_RETENTION_DAYS * DAY_MS)
      .run();
  } catch (error) {
    console.error("reader_reports retention failed:", error);
  }
}

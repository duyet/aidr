/**
 * `POST /api/report` with `kind: "explain"`: a reader of the iPhone app flags
 * an Explain answer as wrong (App Review 1.2 asks for a way to report AI
 * content). The body names the story, the language, which answer and who made
 * it, from fixed lists, and nothing else: no prompt, no answer text (privacy
 * rule C6). Any other key is a 400, so answer text cannot arrive by accident.
 * One row per reader (IP hash) and answer in `explain_reports` (0092).
 *
 * Shaped like `decideMediaReport`: only the iOS app is read, the raw IP is
 * never stored, each hash may file `MAX_EXPLAIN_REPORTS_PER_IP_PER_DAY`
 * reports a day, and a repeat of the same answer is a no-op.
 */
import { EXPLAIN_KINDS, type ExplainKind } from "../src/lib/explain.js";
import { classifyClient } from "../src/lib/usage.js";
import { hashIp, ONE_DAY_SEC } from "./rate-limit.js";
import { isStoryId } from "./votes.js";

export const EXPLAIN_REPORT_PROVENANCES = ["prepared", "on_device"] as const;
export type ExplainReportProvenance =
  (typeof EXPLAIN_REPORT_PROVENANCES)[number];

export const MAX_EXPLAIN_REPORTS_PER_IP_PER_DAY = 30;
export const MAX_EXPLAIN_REPORT_BODY_BYTES = 1024;

const BODY_KEYS = [
  "item_id",
  "kind",
  "lang",
  "explain_kind",
  "provenance",
] as const;

export interface ExplainReport {
  itemId: string;
  lang: "en" | "vi";
  kind: ExplainKind;
  provenance: ExplainReportProvenance;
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

/** True when the body says it is an Explain report. Decides which parser
 *  `/api/report` uses; the parser still validates everything. */
export function isExplainReportBody(body: string): boolean {
  return parseObject(body)?.kind === "explain";
}

/** `{ item_id, kind: "explain", lang, explain_kind, provenance }` and no
 *  other key, or null. */
export function parseExplainReport(body: string): ExplainReport | null {
  const raw = parseObject(body);
  if (!raw) return null;
  if (
    Object.keys(raw).some((k) => !(BODY_KEYS as readonly string[]).includes(k))
  ) {
    return null;
  }
  const { item_id, kind, lang, explain_kind, provenance } = raw;
  if (kind !== "explain") return null;
  if (typeof item_id !== "string" || !isStoryId(item_id)) return null;
  if (lang !== "en" && lang !== "vi") return null;
  if (
    typeof explain_kind !== "string" ||
    !(EXPLAIN_KINDS as readonly string[]).includes(explain_kind)
  ) {
    return null;
  }
  if (
    typeof provenance !== "string" ||
    !(EXPLAIN_REPORT_PROVENANCES as readonly string[]).includes(provenance)
  ) {
    return null;
  }
  return {
    itemId: item_id,
    lang,
    kind: explain_kind as ExplainKind,
    provenance: provenance as ExplainReportProvenance,
  };
}

export type ExplainReportStatus = 204 | 400 | 404 | 413 | 429;

export async function decideExplainReport(input: {
  headers: Headers;
  ip: string | null;
  body: string;
  db: D1Database;
  now: number;
}): Promise<ExplainReportStatus> {
  const identity = classifyClient(input.headers);
  const fromApp =
    identity.client === "ios-app" || identity.client === "ios-dev";
  if (!fromApp || !input.ip) return 204;
  if (
    new TextEncoder().encode(input.body).byteLength >
    MAX_EXPLAIN_REPORT_BODY_BYTES
  ) {
    return 413;
  }
  const report = parseExplainReport(input.body);
  if (!report) return 400;
  const item = await input.db
    .prepare("SELECT 1 FROM items WHERE id = ? AND status = 'published'")
    .bind(report.itemId)
    .first();
  if (!item) return 404;
  const ipHash = await hashIp(input.ip);
  const since = input.now - ONE_DAY_SEC * 1000;
  // The cap and the insert are one statement, so parallel taps cannot all
  // read the same count. A repeat of the same answer is ignored, not counted.
  const result = await input.db
    .prepare(
      `INSERT OR IGNORE INTO explain_reports (item_id, lang, kind, provenance, ip_hash, app_version, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM explain_reports WHERE ip_hash = ? AND created_at >= ?) < ?`
    )
    .bind(
      report.itemId,
      report.lang,
      report.kind,
      report.provenance,
      ipHash,
      identity.appVersion || null,
      input.now,
      ipHash,
      since,
      MAX_EXPLAIN_REPORTS_PER_IP_PER_DAY
    )
    .run();
  if (result.meta.changes > 0) return 204;
  const repeat = await input.db
    .prepare(
      `SELECT 1 FROM explain_reports
       WHERE item_id = ? AND lang = ? AND kind = ? AND provenance = ? AND ip_hash = ?`
    )
    .bind(report.itemId, report.lang, report.kind, report.provenance, ipHash)
    .first();
  return repeat ? 204 : 429;
}

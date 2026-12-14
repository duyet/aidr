import type { GeneratedLength } from "../../src/lib/summary-length.js";
import type { Env } from "../types.js";

export const REPAIR_MIN_REPORTERS = 2;
export const REPAIR_WINDOW_MS = 48 * 60 * 60 * 1000;
export const REPAIR_DAILY_CAP = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

type Lang = "en" | "vi";

export interface ReportRewrite {
  itemId: string;
  lang: Lang;
  length: GeneratedLength;
  fix: string[];
}

export function rewriteKey(
  itemId: string,
  lang: Lang,
  length: GeneratedLength
): string {
  return `${itemId}:${lang}:${length}`;
}

const REASON_FIX: Record<string, string> = {
  wrong_fact: "readers reported a fact the story does not state",
  wrong_number:
    "readers reported a wrong number; use only numbers the source states",
  unclear: "readers found the text unclear",
  too_long: "readers found the text too long",
  too_short: "readers found the text too short",
  bad_translation: "readers found the translation unnatural or wrong",
  english_left: "readers found English left in the Vietnamese text",
};

export function reportFix(reasons: readonly string[]): string[] {
  return [...new Set(reasons.flatMap((r) => REASON_FIX[r] ?? []))];
}

const SUMMARY_TARGETS = "('summary', 'translation')";
const SHORT = "COALESCE(length, 'short')";

interface GroupRow {
  item_id: string;
  lang: Lang;
  length: "very_short" | "short" | "medium";
  reporters: number;
  reasons: string;
  first_at: number;
}

/** Repairs started in the last day: rewritten rows plus short summaries sent back. */
async function repairsSince(db: D1Database, sinceMs: number): Promise<number> {
  const rewritten = await db
    .prepare("SELECT COUNT(*) AS n FROM story_summaries WHERE repaired_at >= ?")
    .bind(sinceMs)
    .first<{ n: number }>();
  const shorts = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM (
         SELECT 1 FROM reader_reports
          WHERE status = 'acted' AND target IN ${SUMMARY_TARGETS} AND ${SHORT} = 'short'
          GROUP BY item_id, lang HAVING MAX(created_at) >= ?)`
    )
    .bind(sinceMs)
    .first<{ n: number }>();
  return (rewritten?.n ?? 0) + (shorts?.n ?? 0);
}

export async function repairsLeft(
  db: D1Database,
  nowMs: number
): Promise<number> {
  return Math.max(
    0,
    REPAIR_DAILY_CAP - (await repairsSince(db, nowMs - DAY_MS))
  );
}

/** Items whose Vietnamese card summary two readers reported: the stored-translation recheck takes them even with no draft-check issue. */
export async function reportedTranslationIds(
  db: D1Database,
  nowMs: number
): Promise<Set<string>> {
  const { results } = await db
    .prepare(
      `SELECT item_id FROM reader_reports
        WHERE target IN ${SUMMARY_TARGETS} AND lang = 'vi' AND ${SHORT} = 'short'
          AND status = 'new' AND item_id IS NOT NULL AND created_at >= ?
        GROUP BY item_id HAVING COUNT(DISTINCT reporter) >= ?`
    )
    .bind(nowMs - REPAIR_WINDOW_MS, REPAIR_MIN_REPORTERS)
    .all<{ item_id: string }>();
  return new Set((results ?? []).map((r) => r.item_id));
}

/**
 * Applies what reader reports on summaries allow, and returns the rewrites of
 * very short and medium versions the step should make. It never touches
 * rank_score. Each version is rewritten once (repaired_at), a version still
 * reported by two more readers is hidden, and 20 repairs a day is the ceiling.
 */
export async function planReportRepairs(
  env: Env,
  nowMs: number
): Promise<ReportRewrite[]> {
  const db = env.DB;
  let left = await repairsLeft(db, nowMs);
  const rewrites: ReportRewrite[] = [];

  const hide = await db
    .prepare(
      `SELECT s.item_id, s.lang, s.length FROM story_summaries s
        WHERE s.repaired_at IS NOT NULL AND s.hidden_at IS NULL
          AND (SELECT COUNT(DISTINCT r.reporter) FROM reader_reports r
                WHERE r.item_id = s.item_id AND r.lang = s.lang AND r.length = s.length
                  AND r.target IN ${SUMMARY_TARGETS} AND r.status = 'new'
                  AND r.created_at > s.repaired_at) >= ?`
    )
    .bind(REPAIR_MIN_REPORTERS)
    .all<{ item_id: string; lang: Lang; length: GeneratedLength }>();
  for (const row of hide.results ?? []) {
    await db.batch([
      db
        .prepare(
          "UPDATE story_summaries SET hidden_at = ? WHERE item_id = ? AND lang = ? AND length = ?"
        )
        .bind(nowMs, row.item_id, row.lang, row.length),
      db
        .prepare(
          `UPDATE reader_reports SET status = 'escalated'
            WHERE item_id = ? AND lang = ? AND length = ? AND status = 'new'
              AND target IN ${SUMMARY_TARGETS}`
        )
        .bind(row.item_id, row.lang, row.length),
    ]);
  }

  await db
    .prepare(
      `UPDATE reader_reports SET status = 'escalated'
        WHERE status = 'new' AND target IN ${SUMMARY_TARGETS} AND ${SHORT} = 'short'
          AND EXISTS (SELECT 1 FROM reader_reports a
                       WHERE a.item_id = reader_reports.item_id AND a.lang = reader_reports.lang
                         AND a.target IN ${SUMMARY_TARGETS} AND COALESCE(a.length, 'short') = 'short'
                         AND a.status = 'acted')`
    )
    .run();

  const { results } = await db
    .prepare(
      `SELECT item_id, lang, ${SHORT} AS length, COUNT(DISTINCT reporter) AS reporters,
              GROUP_CONCAT(DISTINCT reason) AS reasons, MIN(created_at) AS first_at
         FROM reader_reports
        WHERE status = 'new' AND target IN ${SUMMARY_TARGETS}
          AND item_id IS NOT NULL AND lang IS NOT NULL AND created_at >= ?
        GROUP BY item_id, lang, ${SHORT}
       HAVING COUNT(DISTINCT reporter) >= ?
        ORDER BY first_at`
    )
    .bind(nowMs - REPAIR_WINDOW_MS, REPAIR_MIN_REPORTERS)
    .all<GroupRow>();

  for (const group of results ?? []) {
    const mark = (status: "acted" | "escalated") =>
      db
        .prepare(
          `UPDATE reader_reports SET status = ?
            WHERE item_id = ? AND lang = ? AND ${SHORT} = ? AND status = 'new'
              AND target IN ${SUMMARY_TARGETS}`
        )
        .bind(status, group.item_id, group.lang, group.length)
        .run();
    if (group.length === "short") {
      if (group.lang === "vi") {
        const recheck = await db
          .prepare(
            "SELECT attempted_at FROM translation_rechecks WHERE item_id = ?"
          )
          .bind(group.item_id)
          .first<{ attempted_at: number }>();
        if (!recheck) continue;
        await mark(
          recheck.attempted_at * 1000 >= group.first_at ? "acted" : "escalated"
        );
        continue;
      }
      if (left <= 0) continue;
      const reset = await db
        .prepare(
          "UPDATE items SET summary_en_revision = NULL WHERE id = ? AND source_lang = 'en'"
        )
        .bind(group.item_id)
        .run();
      await mark(reset.meta.changes > 0 ? "acted" : "escalated");
      if (reset.meta.changes > 0) left--;
      continue;
    }
    if (left <= 0) continue;
    const row = await db
      .prepare(
        `SELECT 1 AS ok FROM story_summaries
          WHERE item_id = ? AND lang = ? AND length = ?
            AND body IS NOT NULL AND repaired_at IS NULL AND hidden_at IS NULL`
      )
      .bind(group.item_id, group.lang, group.length)
      .first();
    if (!row) continue;
    rewrites.push({
      itemId: group.item_id,
      lang: group.lang,
      length: group.length,
      fix: reportFix(group.reasons.split(",")),
    });
    left--;
  }
  return rewrites;
}

/** The rewrite ran: the reports that asked for it are acted on. */
export async function markRewritten(
  db: D1Database,
  itemId: string,
  lang: Lang,
  length: GeneratedLength
): Promise<void> {
  await db
    .prepare(
      `UPDATE reader_reports SET status = 'acted'
        WHERE item_id = ? AND lang = ? AND length = ? AND status = 'new'
          AND target IN ${SUMMARY_TARGETS}`
    )
    .bind(itemId, lang, length)
    .run();
}

import { preferCompleteSummary } from "./enrich.js";
import {
  buildMediaManifest,
  type MediaManifest,
  parseMediaManifest,
  primaryThumbnailUrl,
  serializeMediaManifest,
} from "./media.js";
import { RANK_SIGNAL_COLUMNS, RANK_SIGNAL_JOIN } from "./ranking.js";

/**
 * Pure helpers for the "backfill" workflow steps that fill in
 * summary/media for items that predate the enrichment pipeline (or
 * were enriched from a source that had nothing usable at the time), and
 * then translate whatever summaries exist but lack a Vietnamese one.
 */

export const BACKFILL_CONTENT_CAP = 15;
/** Per-run drain for missing title_vi. 15 left today's EN badges up for
 * many hours after a failed ingest translate; 45 is 15 workflow slices
 * of TRANSLATE_BATCH_SIZE and still well under the step budget. */
export const BACKFILL_TRANSLATE_CAP = 45;
export const BACKFILL_SCORE_CAP = 15;
export const BACKFILL_BATCH_SIZE = 4;

export type LlmTryKind = "translate" | "en-summary" | "score";
/** Attempts a row gets before it waits out the cooldown. After the
 * cooldown it gets one more attempt per cooldown, so a long outage never
 * strands a story for good. */
export const LLM_TRIES_CAP = 3;
export const LLM_TRIES_COOLDOWN_SEC = 6 * 3600;

/** Drops rows at the cap whose last attempt is inside the cooldown. The
 * backfill steps pass `nowSec`; diagnostics leave it out and see every row
 * the backfill would eventually take. */
export function llmTriesGateSql(
  kind: LlmTryKind,
  idColumn: string,
  nowSec: number | undefined
): string {
  if (nowSec === undefined) return "";
  return `AND NOT EXISTS (
            SELECT 1 FROM item_llm_tries g
            WHERE g.item_id = ${idColumn} AND g.kind = '${kind}'
              AND g.tries >= ${LLM_TRIES_CAP}
              AND g.last_try_at > ${Math.floor(nowSec) - LLM_TRIES_COOLDOWN_SEC})`;
}

/** Counted before the call, so a call that times out still is an attempt. */
export const LLM_TRIES_RECORD_SQL = `INSERT INTO item_llm_tries (item_id, kind, tries, last_try_at)
VALUES (?, ?, 1, ?)
ON CONFLICT(item_id, kind) DO UPDATE SET
  tries = tries + 1, last_try_at = excluded.last_try_at`;

export const LLM_TRIES_CLEAR_SQL =
  "DELETE FROM item_llm_tries WHERE item_id = ? AND kind = ?";

export function recordLlmTries(
  db: D1Database,
  kind: LlmTryKind,
  ids: readonly string[],
  nowSec: number
): Promise<unknown> {
  if (ids.length === 0) return Promise.resolve();
  return db.batch(
    ids.map((id) => db.prepare(LLM_TRIES_RECORD_SQL).bind(id, kind, nowSec))
  );
}

export function clearLlmTries(
  db: D1Database,
  kind: LlmTryKind,
  ids: readonly string[]
): Promise<unknown> {
  if (ids.length === 0) return Promise.resolve();
  return db.batch(
    ids.map((id) => db.prepare(LLM_TRIES_CLEAR_SQL).bind(id, kind))
  );
}

/** Published items still missing a summary, oldest-content-first isn't the
 * point — most-recently-published first, so the backlog drains starting
 * from what readers are most likely to open. A row the leg already
 * fetched (`summary_checked_at`, migration 0066) is not selected again. */
export function buildMissingSummaryQuery(limit = BACKFILL_CONTENT_CAP): string {
  return `SELECT id, url, source_id, summary, image_url, media_manifest FROM items
          WHERE status = 'published' AND (
            summary IS NULL OR summary = ''
            OR rtrim(summary) LIKE '%…' OR rtrim(summary) LIKE '%...'
            OR rtrim(summary) LIKE '%[…]' OR rtrim(summary) LIKE '%[...]'
            OR summary LIKE '%Read more%' OR summary LIKE '%Continue reading%'
          ) AND summary_checked_at IS NULL
          ORDER BY published_at DESC
          LIMIT ${limit}`;
}

/** Version of the picture finder (`findItemMedia` in `worker/enrich.ts`). A
 * recent imageless story is run through it once per version: the leg stores
 * this number in `items.image_checked_version` (migration 0095) whatever
 * the finder returned. Raise it when the finder learns a new source (an arXiv
 * figure, a new og filter), so stories it could not serve before get one
 * more try. */
export const IMAGE_FINDER_VERSION = 1;
/** Stories the picture retry takes per run, so a long backlog costs a few
 * fetches a run. Each takes up to three page fetches. */
export const IMAGE_RETRY_CAP = 8;

/** Recent published stories with no picture that the current finder has not
 * tried, top of the edition first (`rank_score`, then newest). `sinceSec`
 * is the oldest `published_at` taken; a story older than the day pages
 * readers open is not worth the fetch. */
export function buildMissingImageQuery(
  sinceSec: number,
  limit = IMAGE_RETRY_CAP
): string {
  return `SELECT id, url, source_id, summary, image_url, media_manifest FROM items
          WHERE status = 'published'
            AND (image_url IS NULL OR image_url = '')
            AND (image_checked_version IS NULL
                 OR image_checked_version < ${IMAGE_FINDER_VERSION})
            AND published_at >= ${Math.floor(sinceSec)}
          ORDER BY rank_score DESC, published_at DESC
          LIMIT ${Math.floor(limit)}`;
}

/** The 0024 column default: no enrich or backfill has stored this row's
 * media yet. Any written manifest, even an empty one, ends the state. */
export const UNCHECKED_MEDIA_SQL =
  "(media_manifest IS NULL OR media_manifest = '' OR media_manifest = '[]')";

export function buildMissingMediaQuery(limit = BACKFILL_CONTENT_CAP): string {
  // A row is a candidate when it has no media_manifest yet. The legacy
  // `image_url` column must NOT gate this query: requiring it to be empty
  // excluded every row that already carried a legacy og:image, so exactly the
  // rows that most need a manifest (existing image, no manifest) could never be
  // enriched. `image_url` is still selected so the manifest can be built from
  // it. See issue #207.
  return `SELECT id, url, source_id, summary, image_url, media_manifest FROM items
          WHERE status = 'published' AND summary IS NOT NULL AND summary != ''
            AND ${UNCHECKED_MEDIA_SQL}
          ORDER BY published_at DESC
          LIMIT ${limit}`;
}

/** `summary_en = ''` at the current revision: the source holds nothing beyond its headline. */
const EN_NO_TEXT_SQL = `(i.summary_en = '' AND i.summary_en_revision = i.source_revision)`;

/**
 * Published English-source items with no usable Vietnamese title yet. Title-only
 * rows (no English summary) still get a title translation — the UI must not
 * invent one. A VI row that has a title but an empty summary is still missing
 * when the source has a summary (a batch kept the title and dropped the
 * summary). A short VI summary of a long source is done: the card summary is
 * one or two sentences, so length against the article says nothing. `en_summary` is
 * the current LLM English card summary, when there is one, so the Vietnamese
 * summary is written from it. This query does not write a translation.
 * Evaluated fresh each run so the same-run content-backfill is picked up
 * without unioning result sets in application code.
 */
export function buildMissingTranslationQuery(
  limit = BACKFILL_TRANSLATE_CAP,
  nowSec?: number
): string {
  return `SELECT i.id, i.title, i.summary, i.source_lang,
                 CASE WHEN i.summary_en != '' AND i.summary_en_revision = i.source_revision
                      THEN i.summary_en END AS en_summary,
                 ${EN_NO_TEXT_SQL} AS en_no_text
          FROM items i
          WHERE i.status = 'published'
            AND i.source_lang = 'en'
            ${llmTriesGateSql("translate", "i.id", nowSec)}
            AND NOT EXISTS (
            SELECT 1 FROM translations t
            WHERE t.item_id = i.id AND t.lang = 'vi'
              AND t.title IS NOT NULL AND t.title != ''
              -- A summary the source has but the VI row lacks also counts,
              -- unless the English pass found no text in it.
              AND (i.summary IS NULL OR i.summary = ''
                   OR ${EN_NO_TEXT_SQL}
                   OR (t.summary IS NOT NULL AND t.summary != ''))
          )
          ORDER BY i.published_at DESC
          LIMIT ${limit}`;
}

/** How far back backfill re-checks stored VI rows, and how many flagged
 * rows it re-translates per run: one batch. Each item is re-translated at
 * most once (`translation_rechecks`), so a row the model cannot fix gives
 * its slot to the next flagged row. */
export const RECHECK_TRANSLATE_WINDOW_SEC = 2 * 86_400;
export const RECHECK_TRANSLATE_CAP = 3;

/** Stored EN→VI rows of recent published items not re-checked before, to
 * run the draft check again: a skipped repair or a newer rule leaves a
 * stored row unchecked. */
export function buildStoredTranslationQuery(): string {
  return `SELECT i.id, i.title, i.summary, i.source_lang,
                 CASE WHEN i.summary_en != '' AND i.summary_en_revision = i.source_revision
                      THEN i.summary_en END AS en_summary,
                 ${EN_NO_TEXT_SQL} AS en_no_text,
                 t.title AS vi_title, t.summary AS vi_summary
          FROM items i JOIN translations t
            ON t.item_id = i.id AND t.lang = 'vi'
          LEFT JOIN translation_rechecks r ON r.item_id = i.id
          WHERE i.status = 'published'
            AND i.source_lang = 'en'
            AND t.title IS NOT NULL AND t.title != ''
            AND r.item_id IS NULL
            AND i.published_at >= ?
          ORDER BY i.published_at DESC`;
}

/** Marks an item re-checked before its retry is sent, so a retry that times
 * out still counts as its one attempt. */
export const MARK_TRANSLATION_RECHECKED_SQL = `INSERT INTO translation_rechecks (item_id, attempted_at)
VALUES (?, ?)
ON CONFLICT(item_id) DO UPDATE SET attempted_at = excluded.attempted_at`;

/** Published items that never got an LLM score (`llm_relevance` still null).
 * Merge writes tags onto a canonical and does not set the score columns, so
 * an empty-tags check never sees those rows again. Most-recent first. */
export function buildUnscoredItemsQuery(
  limit = BACKFILL_SCORE_CAP,
  nowSec?: number
): string {
  return `SELECT id, title, summary, published_at, items.tags, fetched_at,
                 ${RANK_SIGNAL_COLUMNS}
          FROM items ${RANK_SIGNAL_JOIN}
          WHERE status = 'published'
            AND llm_relevance IS NULL
            ${llmTriesGateSql("score", "items.id", nowSec)}
          ORDER BY published_at DESC
          LIMIT ${limit}`;
}

/** HuggingNews items don't have their slug/topic stored separately — but
 * the item's own canonical url IS `https://huggingnews.com/<topic>/<slug>`,
 * so the detail page is just that url with `/__data.json` appended. */
export function huggingNewsDetailUrl(itemUrl: string): string {
  return `${itemUrl}/__data.json`;
}

interface BackfillFetchResult {
  summary?: string;
  imageUrl?: string;
  mediaManifest?: MediaManifest;
}

interface BackfillPlan {
  summary: string | null;
  imageUrl: string | null;
  mediaManifest: MediaManifest;
}

/**
 * Decides what to persist for a backfill candidate. Returns null when
 * nothing usable was fetched, or when the write would store exactly what the
 * row holds (a page whose only og:image is the one already stored); the
 * caller then only records the row as checked. Existing non-empty
 * image/media values win over freshly-fetched ones; this is the "never
 * overwrite an existing value" rule, expressed here without a database.
 */
export function planBackfillUpdate(
  existing: {
    summary?: string | null;
    imageUrl: string | null;
    mediaManifest?: string | null;
    articleUrl?: string | null;
  },
  fetched: BackfillFetchResult
): BackfillPlan | null {
  const fetchedSummary =
    typeof fetched.summary === "string" ? fetched.summary.trim() : "";
  const existingSummary =
    typeof existing.summary === "string" ? existing.summary.trim() : "";
  const existingManifest = parseMediaManifest(
    existing.mediaManifest,
    existing.imageUrl,
    existing.articleUrl
  );
  const fetchedManifest = parseMediaManifest(
    fetched.mediaManifest,
    fetched.imageUrl,
    existing.articleUrl
  );
  const hasFetchedMedia = fetchedManifest.assets.length > 0;
  if (!fetchedSummary && !hasFetchedMedia) return null;
  const manifest = buildMediaManifest(
    [...existingManifest.assets, ...fetchedManifest.assets],
    { articleUrls: [existing.articleUrl] }
  );
  const summary =
    preferCompleteSummary(existingSummary, fetchedSummary) ?? null;
  const imageUrl =
    primaryThumbnailUrl(
      existingManifest,
      existing.imageUrl,
      existing.articleUrl
    ) ??
    primaryThumbnailUrl(fetchedManifest, fetched.imageUrl, existing.articleUrl);
  const summaryChanged = summary !== (existingSummary || null);
  if (
    !summaryChanged &&
    imageUrl === (existing.imageUrl ?? null) &&
    serializeMediaManifest(manifest) === existing.mediaManifest
  ) {
    return null;
  }
  return {
    summary: summaryChanged ? summary : null,
    imageUrl,
    mediaManifest: manifest,
  };
}

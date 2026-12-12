import { preferCompleteSummary } from "./enrich.js";
import {
  buildMediaManifest,
  type MediaManifest,
  parseMediaManifest,
  primaryThumbnailUrl,
  serializeMediaManifest,
} from "./media.js";
import { RANK_SIGNAL_COLUMNS, RANK_SIGNAL_JOIN } from "./ranking.js";

export const BACKFILL_CONTENT_CAP = 15;
export const BACKFILL_TRANSLATE_CAP = 45;
export const BACKFILL_SCORE_CAP = 15;
export const BACKFILL_BATCH_SIZE = 4;

export type LlmTryKind = "translate" | "en-summary" | "score";
export const LLM_TRIES_CAP = 3;
export const LLM_TRIES_COOLDOWN_SEC = 6 * 3600;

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

export const IMAGE_FINDER_VERSION = 1;
export const IMAGE_RETRY_CAP = 8;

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

export const UNCHECKED_MEDIA_SQL =
  "(media_manifest IS NULL OR media_manifest = '' OR media_manifest = '[]')";

export function buildMissingMediaQuery(limit = BACKFILL_CONTENT_CAP): string {
  return `SELECT id, url, source_id, summary, image_url, media_manifest FROM items
          WHERE status = 'published' AND summary IS NOT NULL AND summary != ''
            AND ${UNCHECKED_MEDIA_SQL}
          ORDER BY published_at DESC
          LIMIT ${limit}`;
}

const EN_NO_TEXT_SQL = `(i.summary_en = '' AND i.summary_en_revision = i.source_revision)`;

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

export const RECHECK_TRANSLATE_WINDOW_SEC = 2 * 86_400;
export const RECHECK_TRANSLATE_CAP = 3;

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

export const MARK_TRANSLATION_RECHECKED_SQL = `INSERT INTO translation_rechecks (item_id, attempted_at)
VALUES (?, ?)
ON CONFLICT(item_id) DO UPDATE SET attempted_at = excluded.attempted_at`;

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

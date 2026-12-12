import { contentChanged } from "../../../src/lib/edge-policy.js";
import { purgeStoryHtml } from "../../../src/lib/global-html-cache.js";
import {
  prepareItemContentChangeLog,
  prepareLoggedTranslationUpsert,
  prepareTranslationQaInvalidation,
} from "../../d1-bind.js";
import { sha256Hex } from "../../hash.js";
import {
  RANK_SIGNAL_COLUMNS,
  RANK_SIGNAL_JOIN,
  type RankSignalRow,
  rankScoreForRow,
} from "../../ranking.js";
import type { SourceLanguage } from "../../sources/types.js";
import { toEpochSeconds } from "../../time.js";
import type { Env } from "../../types.js";
import { type HandlerError, writeAudit } from "./common.js";

interface PushItemInput {
  url: string;
  title: string;
  summary?: string;
  source_id?: string;
  /**
   * Epoch seconds, the unit of `items.published_at`. Callers may pass
   * milliseconds; `toEpochSeconds` accepts both. Defaults to now.
   */
  published_at?: number;
  points?: number;
  comments?: number;
  category?: string;
  tags?: string[];
  title_vi?: string;
  summary_vi?: string;
  relevance?: number;
  importance?: number;
  quality?: number;
  source_lang?: SourceLanguage;
}

interface PushItemsResult {
  inserted: number;
  updated: number;
  ids: string[];
}

/**
 * Items inserted this way are *not* picked up by the hourly
 * workflow's scoring pass — its dedupe step skips ids that already exist
 * in `items`. A 'new' status pushed item keeps rank_score 0 until scored
 * by a future push or manual update. This is an accepted limitation.
 */
export async function pushItems(
  env: Env,
  itemsInput: PushItemInput | PushItemInput[],
  actor: string | null
): Promise<PushItemsResult | HandlerError> {
  const items = Array.isArray(itemsInput) ? itemsInput : [itemsInput];

  if (items.length === 0) {
    return { error: "no items provided", status: 400 };
  }
  for (const item of items) {
    if (
      !item ||
      typeof item.url !== "string" ||
      item.url.length === 0 ||
      typeof item.title !== "string" ||
      item.title.length === 0 ||
      (item.source_lang !== undefined &&
        item.source_lang !== "en" &&
        item.source_lang !== "vi")
    ) {
      return {
        error:
          "each item requires a non-empty url/title and source_lang must be en or vi",
        status: 400,
      };
    }
  }

  const now = Date.now();
  const ids: string[] = [];
  let inserted = 0;
  let updated = 0;

  for (const item of items) {
    const id = await sha256Hex(item.url);
    ids.push(id);

    const sourceId = item.source_id ?? "push";
    const hasScore =
      item.relevance !== undefined ||
      item.importance !== undefined ||
      item.quality !== undefined;
    const status = hasScore ? "published" : "new";
    const publishedAt = toEpochSeconds(item.published_at ?? Date.now());

    const existing = await env.DB.prepare(
      `SELECT id, source_lang, summary,
              (SELECT summary FROM translations
               WHERE item_id = items.id AND lang = 'vi') AS summary_vi
       FROM items WHERE id = ?`
    )
      .bind(id)
      .first<{
        id: string;
        source_lang?: SourceLanguage;
        summary: string | null;
        summary_vi: string | null;
      }>();
    const sourceLang =
      item.source_lang ?? (existing?.source_lang === "vi" ? "vi" : "en");
    if (existing) updated++;
    else inserted++;

    const summary =
      typeof item.summary === "string"
        ? item.summary
        : (existing?.summary ?? null);
    const statements: D1PreparedStatement[] = [
      prepareItemContentChangeLog(env.DB, {
        id,
        field: "title",
        text: item.title,
        reason: "admin",
        lang: sourceLang,
      }),
      prepareItemContentChangeLog(env.DB, {
        id,
        field: "summary",
        text: summary,
        reason: "admin",
        lang: sourceLang,
      }),
      env.DB.prepare(
        `INSERT INTO items (
        id, source_id, external_id, url, title, summary,
        published_at, fetched_at, points, comments,
        llm_relevance, llm_importance, llm_quality, category, tags,
        rank_score, status, source_lang
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        summary = excluded.summary,
        points = excluded.points,
        comments = excluded.comments,
        category = excluded.category,
        tags = excluded.tags,
        status = excluded.status,
        source_lang = excluded.source_lang`
      ).bind(
        id,
        sourceId,
        null,
        item.url,
        item.title,
        summary,
        publishedAt,
        toEpochSeconds(now),
        item.points ?? 0,
        item.comments ?? 0,
        item.relevance ?? null,
        item.importance ?? null,
        item.quality ?? null,
        item.category ?? null,
        JSON.stringify(item.tags ?? []),
        0,
        status,
        sourceLang
      ),
    ];

    if (item.title_vi) {
      const summaryVi =
        typeof item.summary_vi === "string"
          ? item.summary_vi
          : (existing?.summary_vi ?? null);
      statements.push(
        ...prepareLoggedTranslationUpsert(env.DB, {
          id,
          lang: "vi",
          sourceLang,
          targetLang: "vi",
          title: item.title_vi,
          summary: summaryVi,
          reason: "admin",
        })
      );
    } else if (existing) {
      statements.push(prepareTranslationQaInvalidation(env.DB, id));
    }

    await env.DB.batch(statements);
  }

  await writeAudit(
    env,
    "items.push",
    `inserted=${inserted} updated=${updated}`,
    actor
  );
  return { inserted, updated, ids };
}

const DEFAULT_ITEMS_LIMIT = 50;

const MAX_ITEMS_LIMIT = 200;

export async function listItems(env: Env, limitParam?: string | null) {
  const parsed = limitParam ? Number(limitParam) : Number.NaN;
  const limit =
    Number.isFinite(parsed) && parsed > 0
      ? Math.min(Math.floor(parsed), MAX_ITEMS_LIMIT)
      : DEFAULT_ITEMS_LIMIT;
  const { results } = await env.DB.prepare(
    `SELECT id, source_id, title, url, status, published_at,
            llm_relevance, llm_importance, llm_quality, category, tags,
            rank_score, points, comments
     FROM items ORDER BY published_at DESC LIMIT ?`
  )
    .bind(limit)
    .all();
  return { items: results ?? [] };
}

interface ItemRow extends RankSignalRow {
  id: string;
  published_at: number;
  llm_relevance: number | null;
  llm_importance: number | null;
  llm_quality: number | null;
  category: string | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export async function updateItem(
  env: Env,
  input: Record<string, unknown>,
  actor: string | null
): Promise<Record<string, unknown> | HandlerError> {
  if (!input.id) {
    return { error: "id is required", status: 400 };
  }
  const row = await env.DB.prepare(
    `SELECT id, published_at,
            llm_relevance, llm_importance, llm_quality, category,
            ${RANK_SIGNAL_COLUMNS}
     FROM items ${RANK_SIGNAL_JOIN}
     WHERE id = ?`
  )
    .bind(input.id)
    .first<ItemRow>();
  if (!row) {
    return { error: "item not found", status: 404 };
  }

  if (input.action === "reject" || input.action === "restore") {
    const status = input.action === "reject" ? "rejected" : "published";
    await env.DB.prepare("UPDATE items SET status = ? WHERE id = ?")
      .bind(status, input.id)
      .run();
  } else if (input.action === "rate") {
    const importance =
      input.importance !== undefined
        ? clamp(Number(input.importance), 0, 10)
        : (row.llm_importance ?? 0);
    const quality =
      input.quality !== undefined
        ? clamp(Number(input.quality), 0, 10)
        : (row.llm_quality ?? 0);
    const relevance =
      input.relevance !== undefined
        ? clamp(Number(input.relevance), 0, 1)
        : row.llm_relevance;

    const rank = rankScoreForRow(row, Date.now(), { importance, quality });

    await env.DB.prepare(
      `UPDATE items SET
         llm_relevance = ?, llm_importance = ?, llm_quality = ?, rank_score = ?
       WHERE id = ?`
    )
      .bind(relevance, importance, quality, rank, input.id)
      .run();
  } else {
    return { error: `unknown action "${input.action}"`, status: 400 };
  }

  await writeAudit(env, "items.update", `${input.id} ${input.action}`, actor);
  // A settled story's page sits in R2 for days; a rejected one must not.
  await purgeStoryHtml(env, [String(input.id)]);
  await contentChanged(env, { bump: true });
  const updated = await env.DB.prepare("SELECT * FROM items WHERE id = ?")
    .bind(input.id)
    .first();
  return (updated ?? {}) as Record<string, unknown>;
}

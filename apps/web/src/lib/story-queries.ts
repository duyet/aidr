import { imageCredit } from "../../worker/image-credit.js";
import { canonicalizeMediaUrl, publicStoryMedia } from "../../worker/media.js";
import { VOTE_NET_LOOKUP_I } from "../../worker/ranking.js";
import { publicViews, STORY_VIEWS_SQL } from "../../worker/reads.js";
import type { DbReader } from "./db";
import {
  EN_SUMMARY_SQL,
  EN_TITLE_SQL,
  EN_TRANSLATION_JOIN,
  VI_SUMMARY_SQL,
  VI_TITLE_SQL,
} from "./en-copy-sql.js";
import {
  RELATED_REASONS,
  RELATED_SERVED,
  type RelatedReason,
  type RelatedStory,
  readStoredExplain,
  type StoryExplainPair,
} from "./explain";
import type { ContentLogEntry, FeedItem, ItemSource, Lang } from "./types";

const STORY_URL_MAX_LENGTH = 1024;

export function idPrefixPredicate(column: string): string {
  return `${column} >= ? AND ${column} < ? AND substr(${column}, 1, ?) = ?`;
}

export function idPrefixBinds(
  prefix: string
): [string, string, number, string] {
  return [prefix, `${prefix}\uffff`, prefix.length, prefix];
}

function parseTags(value: unknown): string[] {
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value || "[]");
    return Array.isArray(parsed)
      ? parsed.filter((tag): tag is string => typeof tag === "string")
      : [];
  } catch {
    return [];
  }
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function mapStoryRow(
  row: Record<string, unknown>,
  sourceRows: Record<string, unknown>[]
): FeedItem | null {
  const id = asString(row.id);
  if (!id) return null;
  const rawArticleUrl = asString(row.url);
  const legacyImageUrl = asNullableString(row.image_url);
  const media = publicStoryMedia(
    asNullableString(row.media_manifest),
    legacyImageUrl,
    rawArticleUrl
  );
  const articleUrl = canonicalizeMediaUrl(rawArticleUrl);
  const item: FeedItem = {
    id,
    url:
      articleUrl && articleUrl.length <= STORY_URL_MAX_LENGTH ? articleUrl : "",
    title: asString(row.title, "Untitled story"),
    title_vi: asNullableString(row.title_vi),
    summary: asNullableString(row.summary),
    summary_vi: asNullableString(row.summary_vi),
    category: asNullableString(row.category),
    published_at: asNumber(row.published_at, Number.NaN),
    points: asNumber(row.points),
    comments: asNumber(row.comments),
    rank_score: asNumber(row.rank_score),
    source_id: asString(row.source_id),
    source_lang: row.source_lang === "vi" ? "vi" : "en",
    tags: parseTags(row.tags),
    sources: [],
    llm_tokens: asNumber(row.llm_tokens),
    vote_net: asNumber(row.vote_net),
    image_url: media.image_url,
    ...(media.media_manifest ? { media_manifest: media.media_manifest } : {}),
  };

  item.sources = sourceRows
    .filter((source) => source.item_id === id)
    .map((source): ItemSource => {
      const sourceUrl = canonicalizeMediaUrl(source.url);
      return {
        kind: asString(source.kind, "source"),
        author: asNullableString(source.author),
        posted_at:
          typeof source.posted_at === "number" &&
          Number.isFinite(source.posted_at)
            ? source.posted_at
            : null,
        quote: asNullableString(source.quote),
        url:
          sourceUrl && sourceUrl.length <= STORY_URL_MAX_LENGTH
            ? sourceUrl
            : null,
      };
    });
  const views = publicViews(row.views);
  if (views !== undefined) item.views = views;
  item.image_credit = imageCredit({
    picture: item.image_url,
    article: item.url,
    sources: item.sources.map((source) => source.url),
  });
  return item;
}

export interface StoryExtras {
  explain?: boolean;
  summaryLengths?: boolean;
  related?: boolean;
  /** Fill up `related` with embedding matches (SEMANTIC_RELATED = "on"). */
  similar?: boolean;
  /** Read the short story-card headlines for the page head. */
  cardHeadlines?: boolean;
}

const PREFIX_EXPLAIN_SQL = `SELECT item_id, lang, body FROM story_explain
WHERE item_id IN (
  SELECT id FROM items WHERE ${idPrefixPredicate("id")} AND +status = 'published'
)`;

const PREFIX_SUMMARIES_SQL = `SELECT item_id, lang, length, body, prompt_version
FROM story_summaries
WHERE body IS NOT NULL AND hidden_at IS NULL AND item_id IN (
  SELECT id FROM items WHERE ${idPrefixPredicate("id")} AND +status = 'published'
)`;

const PREFIX_CARD_HEADLINES_SQL = `SELECT item_id, lang, headline FROM story_cards
WHERE headline IS NOT NULL AND item_id IN (
  SELECT id FROM items WHERE ${idPrefixPredicate("id")} AND +status = 'published'
)`;

const PREFIX_RELATED_SQL = `SELECT r.item_id, r.reason, r.org, o.id, o.title,
       t.title AS title_vi, o.url, o.source_id, o.published_at, o.category
FROM story_related r
JOIN items o ON o.id = r.related_id AND +o.status = 'published'
LEFT JOIN translations t ON t.item_id = o.id AND t.lang = 'vi'
WHERE r.item_id IN (
  SELECT id FROM items WHERE ${idPrefixPredicate("id")} AND +status = 'published'
)
ORDER BY r.score DESC, r.related_id
LIMIT ${RELATED_SERVED}`;

const PREFIX_SIMILAR_SQL = `SELECT r.item_id, 'similar' AS reason,
       NULL AS org, o.id, o.title,
       t.title AS title_vi, o.url, o.source_id, o.published_at, o.category
FROM story_similar r
JOIN items o ON o.id = r.related_id AND +o.status = 'published'
LEFT JOIN translations t ON t.item_id = o.id AND t.lang = 'vi'
WHERE r.item_id IN (
  SELECT id FROM items WHERE ${idPrefixPredicate("id")} AND +status = 'published'
)
ORDER BY r.score DESC, r.related_id
LIMIT ${RELATED_SERVED * 2}`;

/** Rule-based matches first; an embedding match only fills an empty place. */
function withSimilar(
  related: RelatedStory[],
  similar: RelatedStory[]
): RelatedStory[] {
  const seen = new Set(related.map((r) => r.id));
  return [...related, ...similar.filter((r) => !seen.has(r.id))].slice(
    0,
    RELATED_SERVED
  );
}

function toExplain(
  rows: Record<string, unknown>[],
  itemId: string
): StoryExplainPair | undefined {
  const own = rows.filter((row) => row.item_id === itemId);
  if (own.length === 0) return undefined;
  const pair: StoryExplainPair = { en: null, vi: null };
  for (const row of own) {
    if (row.lang === "en" || row.lang === "vi") {
      pair[row.lang] = readStoredExplain(asNullableString(row.body));
    }
  }
  return pair;
}

function toSummaryVersions(
  rows: Record<string, unknown>[],
  itemId: string
): Pick<
  FeedItem,
  | "summary_very_short"
  | "summary_very_short_vi"
  | "summary_medium"
  | "summary_medium_vi"
  | "summary_lengths_v"
> {
  const pick = (lang: string, length: string) =>
    rows.find(
      (row) =>
        row.item_id === itemId && row.lang === lang && row.length === length
    );
  const parts = {
    summary_very_short: pick("en", "very_short"),
    summary_very_short_vi: pick("vi", "very_short"),
    summary_medium: pick("en", "medium"),
    summary_medium_vi: pick("vi", "medium"),
  };
  const versions = Object.values(parts).flatMap((row) =>
    row ? [asNumber(row.prompt_version, Number.NaN)] : []
  );
  return {
    summary_very_short: asNullableString(parts.summary_very_short?.body),
    summary_very_short_vi: asNullableString(parts.summary_very_short_vi?.body),
    summary_medium: asNullableString(parts.summary_medium?.body),
    summary_medium_vi: asNullableString(parts.summary_medium_vi?.body),
    summary_lengths_v: versions.some(Number.isFinite)
      ? Math.max(...versions.filter(Number.isFinite))
      : null,
  };
}

function toCardHeadlines(
  rows: Record<string, unknown>[],
  itemId: string
): Pick<FeedItem, "card_headlines"> {
  const out: Partial<Record<Lang, string>> = {};
  for (const row of rows) {
    const headline = asString(row.headline).trim();
    if (
      row.item_id === itemId &&
      headline &&
      (row.lang === "en" || row.lang === "vi")
    )
      out[row.lang] = headline;
  }
  return Object.keys(out).length ? { card_headlines: out } : {};
}

function toRelated(
  rows: Record<string, unknown>[],
  itemId: string
): RelatedStory[] {
  return rows.flatMap((row): RelatedStory[] => {
    if (row.item_id !== itemId) return [];
    const reason = (RELATED_REASONS as readonly string[]).includes(
      asString(row.reason)
    )
      ? (row.reason as RelatedReason)
      : null;
    const id = asString(row.id);
    const title = asString(row.title);
    if (!reason || !id || !title) return [];
    const url = canonicalizeMediaUrl(asString(row.url));
    return [
      {
        id,
        title,
        title_vi: asNullableString(row.title_vi),
        url: url && url.length <= STORY_URL_MAX_LENGTH ? url : "",
        source_id: asString(row.source_id),
        published_at: asNumber(row.published_at, Number.NaN),
        category: asNullableString(row.category),
        reason,
        org: reason === "same_company" ? asNullableString(row.org) : null,
      },
    ];
  });
}

async function queryStories(
  db: DbReader,
  idPrefix: string,
  requestedLimit: number,
  withContentLog = false,
  extras: StoryExtras = {}
): Promise<FeedItem[]> {
  const limit = Math.min(Math.max(Math.trunc(requestedLimit), 1), 2);
  const itemSql = `SELECT i.id, i.url, ${EN_TITLE_SQL} AS title, ${VI_TITLE_SQL} AS title_vi,
              ${EN_SUMMARY_SQL} AS summary,
              ${VI_SUMMARY_SQL} AS summary_vi, i.category, i.published_at,
              i.points, i.comments, i.rank_score, i.source_id, i.source_lang, i.tags,
              COALESCE(i.llm_tokens, 0) AS llm_tokens, i.image_url,
              i.media_manifest, ${VOTE_NET_LOOKUP_I},
              ${STORY_VIEWS_SQL} AS views
       FROM items i
       LEFT JOIN translations t ON t.item_id = i.id AND t.lang = 'vi'
       ${EN_TRANSLATION_JOIN}
       WHERE ${idPrefixPredicate("i.id")} AND +i.status = 'published' LIMIT ${limit}`;

  const sourcesSql = `SELECT item_id, kind, author, posted_at, quote, url
       FROM item_sources
       WHERE ${idPrefixPredicate("item_id")} ORDER BY item_id, position`;

  let rows: unknown[] = [];
  let sourceRows: Record<string, unknown>[] = [];
  let logRows: ContentLogRow[] | null = null;
  let explainRows: Record<string, unknown>[] | null = null;
  let summaryRows: Record<string, unknown>[] | null = null;
  let relatedRows: Record<string, unknown>[] | null = null;
  let similarRows: Record<string, unknown>[] = [];
  let cardRows: Record<string, unknown>[] | null = null;
  try {
    const statements = [
      db.prepare(itemSql).bind(...idPrefixBinds(idPrefix)),
      db.prepare(sourcesSql).bind(...idPrefixBinds(idPrefix)),
    ];
    const optional: (
      | "log"
      | "explain"
      | "related"
      | "summaries"
      | "similar"
      | "cards"
    )[] = [];
    const add = (kind: (typeof optional)[number], sql: string) => {
      statements.push(db.prepare(sql).bind(...idPrefixBinds(idPrefix)));
      optional.push(kind);
    };
    if (withContentLog) add("log", PREFIX_CONTENT_LOG_SQL);
    if (extras.explain) add("explain", PREFIX_EXPLAIN_SQL);
    if (extras.summaryLengths) add("summaries", PREFIX_SUMMARIES_SQL);
    if (extras.cardHeadlines) add("cards", PREFIX_CARD_HEADLINES_SQL);
    if (extras.related) add("related", PREFIX_RELATED_SQL);
    if (extras.related && extras.similar) add("similar", PREFIX_SIMILAR_SQL);
    const [itemRes, sourcesRes, ...rest] = await db.batch(statements);
    const rowsOf = (res: { results?: unknown } | undefined) =>
      Array.isArray(res?.results)
        ? (res.results as Record<string, unknown>[])
        : [];
    for (const [i, kind] of optional.entries()) {
      if (kind === "log")
        logRows = rowsOf(rest[i]) as unknown as ContentLogRow[];
      else if (kind === "explain") explainRows = rowsOf(rest[i]);
      else if (kind === "summaries") summaryRows = rowsOf(rest[i]);
      else if (kind === "similar") similarRows = rowsOf(rest[i]);
      else if (kind === "cards") cardRows = rowsOf(rest[i]);
      else relatedRows = rowsOf(rest[i]);
    }
    rows = Array.isArray(itemRes.results) ? itemRes.results : [];
    sourceRows = Array.isArray(sourcesRes.results)
      ? (sourcesRes.results as Record<string, unknown>[])
      : [];
  } catch {
    const itemResult = await db
      .prepare(itemSql)
      .bind(...idPrefixBinds(idPrefix))
      .all<Record<string, unknown>>();
    rows = Array.isArray(itemResult.results) ? itemResult.results : [];
    try {
      const sourceResult = await db
        .prepare(sourcesSql)
        .bind(...idPrefixBinds(idPrefix))
        .all<Record<string, unknown>>();
      sourceRows = Array.isArray(sourceResult.results)
        ? sourceResult.results
        : [];
    } catch {}
  }

  return rows
    .filter(
      (row): row is Record<string, unknown> =>
        Boolean(row) && typeof row === "object"
    )
    .map((row) => mapStoryRow(row, sourceRows))
    .filter((item): item is FeedItem => item !== null)
    .slice(0, limit)
    .map((item) => {
      const explain = explainRows ? toExplain(explainRows, item.id) : undefined;
      return {
        ...item,
        ...(logRows
          ? {
              content_log: toContentLog(
                logRows.filter((row) => row.item_id === item.id)
              ),
            }
          : {}),
        ...(explain ? { explain } : {}),
        ...(cardRows ? toCardHeadlines(cardRows, item.id) : {}),
        ...(summaryRows ? toSummaryVersions(summaryRows, item.id) : {}),
        ...(relatedRows
          ? {
              related: withSimilar(
                toRelated(relatedRows, item.id),
                toRelated(similarRows, item.id)
              ),
            }
          : {}),
      };
    });
}

const CONTENT_LOG_SQL = `SELECT field, lang, before_text, after_text, reason, created_at
FROM item_content_log
WHERE item_id = ?
ORDER BY created_at DESC, id DESC
LIMIT 12`;

const PREFIX_CONTENT_LOG_SQL = `SELECT item_id, field, lang, before_text, after_text, reason, created_at
FROM item_content_log
WHERE item_id IN (
  SELECT id FROM items WHERE ${idPrefixPredicate("id")} AND +status = 'published'
)
ORDER BY created_at DESC, id DESC
LIMIT 12`;

interface ContentLogRow {
  item_id?: string;
  field: string;
  lang: string;
  before_text: string | null;
  after_text: string | null;
  reason: string;
  created_at: number | string;
}

function toContentLog(rows: ContentLogRow[]): ContentLogEntry[] {
  return rows.flatMap((row) =>
    row.field === "title" || row.field === "summary"
      ? [
          {
            field: row.field,
            lang: row.lang,
            before_text: row.before_text,
            after_text: row.after_text,
            reason: row.reason,
            created_at: Number(row.created_at) || 0,
          },
        ]
      : []
  );
}

async function attachContentLog(
  db: DbReader,
  story: FeedItem
): Promise<FeedItem> {
  try {
    const { results } = await db
      .prepare(CONTENT_LOG_SQL)
      .bind(story.id)
      .all<ContentLogRow>();
    return { ...story, content_log: toContentLog(results ?? []) };
  } catch {
    return story;
  }
}

export async function getStory(
  db: DbReader,
  idPrefix: string,
  extras: StoryExtras = {}
): Promise<FeedItem | null> {
  const stories = await queryStories(db, idPrefix, 2, true, extras);
  if (stories.length > 1) return null;
  const story = stories[0];
  if (story) return story.content_log ? story : attachContentLog(db, story);
  const { results } = await db
    .prepare(
      `SELECT duplicate_of FROM items
       WHERE ${idPrefixPredicate("id")} AND +status = 'merged'
         AND duplicate_of IS NOT NULL LIMIT 2`
    )
    .bind(...idPrefixBinds(idPrefix))
    .all<{ duplicate_of: string }>();
  if (results?.length !== 1) return null;
  const canonical =
    (await queryStories(db, results[0].duplicate_of, 1, false, extras))[0] ??
    null;
  return canonical ? attachContentLog(db, canonical) : null;
}

const STORY_MEDIA_SQL = `SELECT id, url, image_url, media_manifest FROM items
WHERE id = ? AND status = 'published'`;

export async function getStoryMedia(
  db: DbReader,
  id: string
): Promise<Pick<FeedItem, "image_url" | "media_manifest"> | null> {
  try {
    const row = await db
      .prepare(STORY_MEDIA_SQL)
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? mapStoryRow(row, []) : null;
  } catch {
    return null;
  }
}

export async function getStoryCandidates(
  db: DbReader,
  idPrefix: string,
  limit = 2
): Promise<FeedItem[]> {
  return queryStories(db, idPrefix, limit);
}

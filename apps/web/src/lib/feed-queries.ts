import { canonicalizeMediaUrl, publicStoryMedia } from "../../worker/media.js";
import { VOTE_NET_LOOKUP_I } from "../../worker/ranking.js";
import {
  publicViews,
  READ_COUNT_COLUMN,
  readFactor,
  STORY_VIEWS_SQL,
} from "../../worker/reads.js";
import { sourceFamily } from "../../worker/source-diversity.js";
import {
  collectTrendingCandidates,
  learnedKeywordsStmt,
  learningDayKey,
  rankTrendingWithGrowth,
  readableLearnedKeywords,
  topicDailyCountsStmt,
} from "../../worker/topic-learning.js";
import {
  BRIEF_CARDS_SQL,
  type BriefCardRow,
  type CardHeadlineRow,
  DAY_CARD_HEADLINES_SQL,
  parseBriefCards,
  publicSourceUrl,
} from "./brief-cards";
import { archiveDateOfSec, dayBoundsSec } from "./day-archive";
import { type CardHeadlines, dayTopHeadlines } from "./day-head";
import { DAY_VIDEO_TITLE_MAX, type DayVideo, isYoutubeId } from "./day-video";
import type { DbReader } from "./db";
import {
  EN_SUMMARY_SQL,
  EN_TITLE_SQL,
  EN_TRANSLATION_JOIN,
  VI_SUMMARY_SQL,
  VI_TITLE_SQL,
} from "./en-copy-sql.js";
import { NEWEST_PUBLISHED_FETCHED_AT_SQL } from "./feed-freshness";
import { hnDiscussionUrl } from "./publisher-host";
import { markStage } from "./request-timing";
import { parseStoredBullets } from "./tldr-bullets";
import { displayTldrBullets, resolveTldrForDisplay } from "./tldr-fallback";
import { tldrImageMap } from "./tldr-image-lookup";
import { withTldrImages } from "./tldr-images";
import type {
  CollapsedFeedItem,
  DayGroup,
  FeedItem,
  FeedResponse,
  FullFeedItem,
  Lang,
} from "./types";

export const FEED_RESPONSE_MAX_BYTES = 1_000_000;
const FEED_TITLE_MAX = 512;
const FEED_SUMMARY_MAX = 4_000;
const FEED_TAG_MAX = 32;
const FEED_SOURCE_MAX = 8;
const FEED_SOURCE_TEXT_MAX = 512;
const FEED_URL_MAX_LENGTH = 1024;

interface ItemRow {
  id: string;
  url: string;
  title: string;
  title_vi: string | null;
  summary: string | null;
  summary_vi: string | null;
  category: string | null;
  published_at: number;
  points: number;
  comments: number;
  rank_score: number;
  source_id: string;
  source_lang: string;
  tags: string;
  vote_net: number;
  llm_tokens: number;
  image_url: string | null;
  media_manifest: string | null;
  summary_very_short?: string | null;
  summary_very_short_vi?: string | null;
  summary_lengths_v?: number | null;
  read_count?: number;
  views?: number | bigint | null;
  has_detail?: 0 | 1;
  source_count?: number;
  hn_url?: string | null;
}

const ITEM_SELECT_BASE = `
  SELECT i.id, i.url, ${EN_TITLE_SQL} AS title, ${VI_TITLE_SQL} AS title_vi,
         {summary}, i.category,
         i.published_at, i.points, i.comments, i.rank_score, i.source_id,
         (SELECT s.url FROM item_sources s
           WHERE s.item_id = i.id AND s.kind = 'discussion'
             AND s.url LIKE 'https://news.ycombinator.com/item?id=%'
           ORDER BY s.position LIMIT 1) AS hn_url,
         i.source_lang, i.tags,
         COALESCE(i.llm_tokens, 0) AS llm_tokens, i.image_url, i.media_manifest,
         ${VOTE_NET_LOOKUP_I}{reads}{views}{detail}{lengths}
  FROM items i
  LEFT JOIN translations t ON t.item_id = i.id AND t.lang = 'vi'
  ${EN_TRANSLATION_JOIN}{lengthJoins}
  WHERE i.status = 'published'
`;

const SUMMARY_COLUMNS = `${EN_SUMMARY_SQL} AS summary,
         ${VI_SUMMARY_SQL} AS summary_vi`;

const COLLAPSED_COLUMNS = `NULL AS summary, NULL AS summary_vi`;
const DETAIL_COLUMNS = `,
         CASE WHEN COALESCE(${EN_SUMMARY_SQL}, '') != ''
                OR COALESCE(${VI_SUMMARY_SQL}, '') != ''
                OR EXISTS (SELECT 1 FROM item_sources s WHERE s.item_id = i.id)
              THEN 1 ELSE 0 END AS has_detail,
         (SELECT COUNT(*) FROM item_sources s WHERE s.item_id = i.id) AS source_count`;

const LENGTH_JOINS = `
  LEFT JOIN story_summaries vs ON vs.item_id = i.id AND vs.lang = 'en'
    AND vs.length = 'very_short' AND vs.hidden_at IS NULL
  LEFT JOIN story_summaries vsv ON vsv.item_id = i.id AND vsv.lang = 'vi'
    AND vsv.length = 'very_short' AND vsv.hidden_at IS NULL`;
const LENGTH_COLUMNS = `,
         vs.body AS summary_very_short, vsv.body AS summary_very_short_vi,
         COALESCE(vs.prompt_version, vsv.prompt_version) AS summary_lengths_v`;
const LENGTH_COLLAPSED = `,
         NULL AS summary_very_short, NULL AS summary_very_short_vi,
         NULL AS summary_lengths_v`;

interface ItemSelectFlags {
  reads: boolean;
  detail: boolean;
  lengths?: boolean;
  /** Public all-time opens. Off unless the caller shows stories to people. */
  views?: boolean;
}

export function itemSelectSql({
  reads,
  detail,
  lengths = false,
  views = false,
}: ItemSelectFlags): string {
  return ITEM_SELECT_BASE.replace(
    "{summary}",
    detail ? SUMMARY_COLUMNS : COLLAPSED_COLUMNS
  )
    .replace("{detail}", detail ? "" : DETAIL_COLUMNS)
    .replace("{reads}", reads ? `, ${READ_COUNT_COLUMN}` : "")
    .replace("{views}", views ? `, ${STORY_VIEWS_SQL} AS views` : "")
    .replace(
      "{lengths}",
      lengths ? (detail ? LENGTH_COLUMNS : LENGTH_COLLAPSED) : ""
    )
    .replace("{lengthJoins}", lengths ? LENGTH_JOINS : "");
}

function toFeedItem(row: ItemRow, detail?: true): FullFeedItem;
function toFeedItem(row: ItemRow, detail: false): CollapsedFeedItem;
function toFeedItem(row: ItemRow, detail: boolean): FeedItem;
function toFeedItem(row: ItemRow, detail = true): FeedItem {
  let tags: string[] = [];
  try {
    tags = JSON.parse(row.tags || "[]");
  } catch {}
  const {
    media_manifest: rawManifest,
    read_count: _reads,
    views: rawViews,
    has_detail: hasDetail = 0,
    source_count: _sourceCount,
    hn_url: rawHn,
    ...item
  } = row;
  const hn = hnDiscussionUrl(rawHn);
  const media = publicStoryMedia(rawManifest, row.image_url, row.url);
  const articleUrl = canonicalizeMediaUrl(row.url);
  const full: FullFeedItem = {
    ...item,
    url:
      articleUrl && articleUrl.length <= FEED_URL_MAX_LENGTH ? articleUrl : "",
    source_lang: row.source_lang === "vi" ? "vi" : "en",
    tags,
    sources: [],
    llm_tokens: row.llm_tokens ?? 0,
    image_url: media.image_url,
    ...(media.media_manifest ? { media_manifest: media.media_manifest } : {}),
    vote_net: typeof row.vote_net === "number" ? row.vote_net : 0,
    ...(hn ? { hn_url: hn } : {}),
  };
  const views = publicViews(rawViews);
  if (views !== undefined) full.views = views;
  if (detail) return full;
  return {
    ...full,
    summary: null,
    summary_vi: null,
    sources: [],
    lazyDetail: hasDetail === 1,
  };
}

interface SourceRow {
  item_id: string;
  kind: string;
  author: string | null;
  posted_at: number | null;
  quote: string | null;
  url: string | null;
}

function logFeedBatch(
  itemsRes: D1Result | undefined,
  timing: { batchMs: number; detail: boolean }
): void {
  const meta = (itemsRes?.meta ?? {}) as {
    duration?: number;
    rows_read?: number;
    served_by_region?: string;
    served_by_primary?: boolean;
  };
  console.log(
    JSON.stringify({
      event: "getFeed.batch",
      batch_ms: timing.batchMs,
      d1_ms: meta.duration,
      rows_read: meta.rows_read,
      region: meta.served_by_region,
      primary: meta.served_by_primary,
      detail: timing.detail,
    })
  );
}

const FEED_BATCH = {
  items: 0,
  categories: 1,
  tldr: 2,
  fetchedAt: 3,
  older: 4,
  learnedKeywords: 5,
  topicDaily: 6,
  dayVideos: 7,
  sources: 8,
} as const;

const DAY_VIDEO_COLUMNS =
  "youtube_id, short_id, title, youtube_id_vi, short_id_vi, title_vi";

function attachSourcesAndTopics(
  batched: D1Result[],
  items: FeedItem[]
): { yesterdayCounts: Map<string, number>; learnedKeywords: string[] } {
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const row of (batched[FEED_BATCH.sources]?.results ??
    []) as SourceRow[]) {
    const target = byId.get(row.item_id);
    // Only full rows carry sources; collapsed rows never get a sources query.
    if (!target || target.lazyDetail !== undefined) continue;
    target.sources.push({
      kind: row.kind,
      author: row.author,
      posted_at: row.posted_at,
      quote: row.quote,
      url: publicSourceUrl(row.url),
    });
  }
  const learnedKeywords = readableLearnedKeywords(
    (batched[FEED_BATCH.learnedKeywords]?.results ?? []) as {
      keyword: string;
      source_topic: string | null;
    }[]
  );
  const yesterdayCounts = new Map(
    (
      (batched[FEED_BATCH.topicDaily]?.results ?? []) as {
        topic: string;
        count: number;
      }[]
    ).map((r) => [r.topic, r.count])
  );
  return { yesterdayCounts, learnedKeywords };
}

function groupByDay(
  items: FeedItem[],
  readCounts?: ReadonlyMap<string, number>
): DayGroup[] {
  const order = (it: FeedItem) =>
    it.rank_score * readFactor(readCounts?.get(it.id));
  const map = new Map<string, FeedItem[]>();
  for (const item of items) {
    const date = archiveDateOfSec(item.published_at);
    if (!date) continue;
    const list = map.get(date) ?? [];
    list.push(item);
    map.set(date, list);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, dayItems]) => {
      dayItems.sort((a, b) => order(b) - order(a));
      const categoryCounts: Record<string, number> = {};
      for (const it of dayItems) {
        if (it.category)
          categoryCounts[it.category] = (categoryCounts[it.category] ?? 0) + 1;
      }
      return { date, items: dayItems, categoryCounts };
    });
}

function feedResponseBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function cloneFeedResponse(feed: FeedResponse): FeedResponse {
  return {
    ...feed,
    tldr: feed.tldr
      ? {
          ...feed.tldr,
          bullets_en: feed.tldr.bullets_en.map((bullet) => ({ ...bullet })),
          bullets_vi: feed.tldr.bullets_vi.map((bullet) => ({ ...bullet })),
        }
      : null,
    days: feed.days.map((day) => ({
      ...day,
      items: day.items.map(
        (item): FeedItem =>
          item.lazyDetail === undefined
            ? {
                ...item,
                tags: [...item.tags],
                sources: item.sources.map((source) => ({ ...source })),
              }
            : {
                ...item,
                tags: [...item.tags],
                summary: null,
                summary_vi: null,
                sources: [],
                lazyDetail: item.lazyDetail,
              }
      ),
      categoryCounts: { ...day.categoryCounts },
    })),
    categories: feed.categories.map((category) => ({ ...category })),
    trending: feed.trending.map((trend) => ({ ...trend })),
    learnedKeywords: feed.learnedKeywords
      ? [...feed.learnedKeywords]
      : undefined,
  };
}

export function boundFeedResponse(feed: FeedResponse): FeedResponse {
  const bounded = cloneFeedResponse(feed);
  if (feedResponseBytes(bounded) <= FEED_RESPONSE_MAX_BYTES) return bounded;

  for (const day of bounded.days) {
    for (const item of day.items) delete item.media_manifest;
  }
  if (feedResponseBytes(bounded) <= FEED_RESPONSE_MAX_BYTES) return bounded;

  for (const day of bounded.days) {
    for (const item of day.items) {
      item.title = item.title.slice(0, FEED_TITLE_MAX);
      item.title_vi = item.title_vi?.slice(0, FEED_TITLE_MAX) ?? null;
      item.summary = item.summary?.slice(0, FEED_SUMMARY_MAX) ?? null;
      item.summary_vi = item.summary_vi?.slice(0, FEED_SUMMARY_MAX) ?? null;
      if (item.summary_very_short !== undefined) {
        item.summary_very_short =
          item.summary_very_short?.slice(0, FEED_SUMMARY_MAX) ?? null;
        item.summary_very_short_vi =
          item.summary_very_short_vi?.slice(0, FEED_SUMMARY_MAX) ?? null;
      }
      item.category = item.category?.slice(0, 64) ?? null;
      item.tags = item.tags.slice(0, FEED_TAG_MAX);
      item.sources = item.sources.slice(0, FEED_SOURCE_MAX).map((source) => ({
        ...source,
        quote: source.quote?.slice(0, FEED_SOURCE_TEXT_MAX) ?? null,
        url: source.url && source.url.length <= 2_048 ? source.url : null,
      }));
    }
  }
  for (const language of ["bullets_en", "bullets_vi"] as const) {
    for (const bullet of bounded.tldr?.[language] ?? []) {
      delete bullet.image_url;
    }
  }
  if (feedResponseBytes(bounded) <= FEED_RESPONSE_MAX_BYTES) return bounded;

  let remaining = bounded.days.reduce(
    (total, day) => total + day.items.length,
    0
  );
  while (remaining > 0) {
    const day = bounded.days[bounded.days.length - 1];
    if (!day) break;
    const remove = Math.min(32, day.items.length);
    day.items.splice(day.items.length - remove, remove);
    remaining -= remove;
    if (day.items.length === 0) bounded.days.pop();
    if (
      remaining === 0 ||
      remaining % 32 === 0 ||
      feedResponseBytes(bounded) <= FEED_RESPONSE_MAX_BYTES
    ) {
      if (feedResponseBytes(bounded) <= FEED_RESPONSE_MAX_BYTES) {
        return bounded;
      }
    }
  }
  const minimal = {
    ...bounded,
    tldr: null,
    briefCards: undefined,
    days: [],
    categories: bounded.categories.slice(0, 100),
    trending: bounded.trending.slice(0, 100),
    learnedKeywords: (bounded.learnedKeywords ?? []).slice(0, 100),
  };
  if (feedResponseBytes(minimal) <= FEED_RESPONSE_MAX_BYTES) return minimal;
  return {
    ...minimal,
    categories: [],
    trending: [],
    learnedKeywords: [],
    totalStories: 0,
    lastFetchedAt: null,
    hasMore: false,
  };
}

const FEED_MAX_DAYS = 14;
const BEFORE_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function feedDaysAndBefore(search: URLSearchParams): {
  days?: number;
  before?: string;
} {
  const daysRaw = search.get("days");
  const days = daysRaw ? Number.parseInt(daysRaw, 10) : Number.NaN;
  const before = search.get("before") ?? undefined;
  return {
    days:
      Number.isFinite(days) && days > 0
        ? Math.min(days, FEED_MAX_DAYS)
        : undefined,
    before: before && BEFORE_DATE_RE.test(before) ? before : undefined,
  };
}

const FEED_MAX_SOURCE_SHARE = 0.25;
const FEED_SHARE_CAP_MIN_SOURCES = 4;

export function capSourceShare<
  T extends { source_id: string; rank_score: number },
>(items: T[], share = FEED_MAX_SOURCE_SHARE): T[] {
  const byFamily = new Map<string, T[]>();
  for (const it of items) {
    const family = sourceFamily(it.source_id);
    const list = byFamily.get(family) ?? [];
    list.push(it);
    byFamily.set(family, list);
  }
  if (byFamily.size < FEED_SHARE_CAP_MIN_SOURCES) return items;
  const sizes = [...byFamily.values()].map((l) => l.length);
  let cap = Math.max(...sizes);
  while (cap > 1) {
    const total = sizes.reduce((sum, n) => sum + Math.min(n, cap), 0);
    if (cap <= share * total) break;
    cap--;
  }
  const keep = new Set<T>();
  for (const list of byFamily.values()) {
    for (const it of [...list]
      .sort((a, b) => b.rank_score - a.rank_score)
      .slice(0, cap)) {
      keep.add(it);
    }
  }
  return items.filter((it) => keep.has(it));
}

const FEED_ROW_LIMIT = 500;

/** Stories per day, only for days the rows hold in full: a day that starts
 *  before the window, or the oldest one when the row limit is hit, is cut. */
export function publishedPerDay(
  rows: readonly { published_at: number }[],
  since: number,
  limit = FEED_ROW_LIMIT
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const date = archiveDateOfSec(row.published_at);
    if (date) counts.set(date, (counts.get(date) ?? 0) + 1);
  }
  const oldest = [...counts.keys()].sort()[0];
  if (oldest && rows.length >= limit) counts.delete(oldest);
  for (const date of counts.keys()) {
    if (dayBoundsSec(date).start < since) counts.delete(date);
  }
  return counts;
}

export async function getFeed(
  db: DbReader,
  opts: {
    category?: string;
    q?: string;
    days?: number;
    before?: string;
    /** Search or filter across every published day, not the recent window. */
    history?: boolean;
    readOrder?: boolean;
    detail?: boolean;
    summaryLengths?: boolean;
    /** Stories close in meaning to `q` (worker/semantic/search.ts), added to
     *  the word matches under the same window and category. */
    semanticIds?: readonly string[];
    /** Adds the brief's cards: one language's, or both. Off for a search, a
     *  history read and an older day, which show no brief. */
    briefCards?: Lang | "both";
  } = {}
): Promise<FeedResponse> {
  const detail = opts.detail ?? true;
  const queryText = opts.q?.trim().replace(/^#+/, "").replace(/[%_]/g, "");
  // history=1, or a text query with no day count, reads every published day.
  // A caller that passes days, including search_news, keeps that window.
  const history =
    opts.history === true || (Boolean(queryText) && opts.days == null);
  const days = opts.days ?? 3;
  const until = opts.before
    ? dayBoundsSec(opts.before).start
    : Math.floor(Date.now() / 1000);
  const since = until - days * 86400;

  const hasReads = opts.readOrder === true;
  const itemSelect = itemSelectSql({
    reads: hasReads,
    detail,
    lengths: opts.summaryLengths === true,
    views: true,
  });

  let sql = itemSelect;
  const binds: unknown[] = [];
  if (!history) {
    sql += " AND i.published_at >= ? AND i.published_at < ?";
    binds.push(since, until);
  }
  if (opts.category) {
    sql += " AND lower(i.category) = ?";
    binds.push(opts.category.toLowerCase());
  }
  if (queryText) {
    const needle = `%${queryText}%`;
    const semantic = opts.semanticIds?.length
      ? " OR i.id IN (SELECT value FROM json_each(?))"
      : "";
    sql += ` AND (${EN_TITLE_SQL} LIKE ? OR ${VI_TITLE_SQL} LIKE ? OR ${EN_SUMMARY_SQL} LIKE ? OR ${VI_SUMMARY_SQL} LIKE ? OR IFNULL(i.tags, '') LIKE ?${semantic})`;
    binds.push(needle, needle, needle, needle, needle);
    if (semantic) binds.push(JSON.stringify(opts.semanticIds));
  }
  sql += ` ORDER BY i.published_at DESC LIMIT ${FEED_ROW_LIMIT}`;

  const nowMs = Date.now();
  const yesterday = learningDayKey(nowMs - 24 * 60 * 60 * 1000);

  const stmts = [
    db.prepare(sql).bind(...binds),
    db
      .prepare(
        `SELECT category AS name, COUNT(*) AS count FROM items
         WHERE status = 'published' AND category IS NOT NULL AND published_at >= ? AND published_at < ?
         GROUP BY category ORDER BY count DESC`
      )
      .bind(since, until),
    db.prepare(
      "SELECT date, bullets_en, bullets_vi FROM tldr_snapshots ORDER BY date DESC LIMIT 1"
    ),
    db.prepare(NEWEST_PUBLISHED_FETCHED_AT_SQL),
    db
      .prepare(
        `SELECT 1 AS yes FROM items
         WHERE status = 'published' AND published_at < ?
         LIMIT 1`
      )
      .bind(since),
    learnedKeywordsStmt(db),
    topicDailyCountsStmt(db, yesterday),
    db
      .prepare(
        `SELECT date, ${DAY_VIDEO_COLUMNS} FROM day_videos WHERE date >= ? AND date <= ?`
      )
      .bind(archiveDateOfSec(since) ?? "", archiveDateOfSec(until - 1) ?? ""),
  ];
  const sourcesSql = (ids: string) =>
    `SELECT item_id, kind, author, posted_at, quote, url FROM item_sources
     WHERE item_id IN (${ids}) ORDER BY item_id, position`;
  // A search or history read walks every published story, so its sources are
  // read by id afterwards instead of running that walk a second time.
  const sourcesInBatch = detail && !history && !queryText;
  if (sourcesInBatch) {
    stmts.push(
      db.prepare(sourcesSql(`SELECT id FROM (${sql})`)).bind(...binds)
    );
  }
  const withCards = opts.briefCards && !history && !queryText && !opts.before;
  if (withCards) {
    stmts.push(
      db
        .prepare(BRIEF_CARDS_SQL)
        .bind(opts.briefCards === "both" ? null : opts.briefCards)
    );
  }
  const batchStartedAt = Date.now();
  const batched = await db.batch(stmts);
  markStage("d1");
  // Last in the batch and taken off it, so FEED_BATCH holds with or without it.
  const cardRows = withCards
    ? ((batched.pop()?.results ?? []) as unknown as BriefCardRow[])
    : [];
  const itemsRes = batched[FEED_BATCH.items];
  logFeedBatch(itemsRes, {
    batchMs: Date.now() - batchStartedAt,
    detail,
  });
  const catsRes = batched[FEED_BATCH.categories];
  const tldrRes = batched[FEED_BATCH.tldr];
  const fetchedRes = batched[FEED_BATCH.fetchedAt];
  const olderRes = batched[FEED_BATCH.older];

  const rows = (itemsRes.results ?? []) as ItemRow[];
  if (detail && !sourcesInBatch && rows.length > 0) {
    batched[FEED_BATCH.sources] = await db
      .prepare(sourcesSql("SELECT value FROM json_each(?)"))
      .bind(JSON.stringify(rows.map((row) => row.id)))
      .all();
  }
  const items = capSourceShare(rows.map((row) => toFeedItem(row, detail)));
  const readCounts = hasReads
    ? new Map(rows.map((row) => [row.id, row.read_count ?? 0]))
    : undefined;
  const sourceCounts = detail
    ? undefined
    : new Map(rows.map((row) => [row.id, row.source_count ?? 0]));
  const { yesterdayCounts, learnedKeywords } = attachSourcesAndTopics(
    batched,
    items
  );
  const dayAgo = Math.floor(Date.now() / 1000) - 86400;
  const {
    counts: tagCounts,
    displayByKey,
    entityKeys,
  } = collectTrendingCandidates(
    items.map((it) => ({
      title: it.title,
      tags: it.tags,
      published_at: it.published_at,
      sourceCount: Math.max(
        1,
        sourceCounts ? (sourceCounts.get(it.id) ?? 0) : it.sources.length
      ),
    })),
    dayAgo
  );
  const trending = rankTrendingWithGrowth(tagCounts, yesterdayCounts, {
    entityKeys,
  }).map(({ tag, count }) => ({
    tag: displayByKey.get(tag) ?? tag,
    count,
  }));

  let tldr: FeedResponse["tldr"] = null;
  const tldrRow = tldrRes.results?.[0] as
    | { date: string; bullets_en: string; bullets_vi: string }
    | undefined;
  if (tldrRow) {
    try {
      tldr = {
        date: tldrRow.date,
        bullets_en: parseStoredBullets(JSON.parse(tldrRow.bullets_en)),
        bullets_vi: parseStoredBullets(JSON.parse(tldrRow.bullets_vi)),
      };
    } catch {}
  }

  const videosByDate = new Map(
    ((batched[FEED_BATCH.dayVideos]?.results ?? []) as { date: string }[]).map(
      (row) => [row.date, parseDayVideoRow(row)]
    )
  );

  const displayTldr = resolveTldrForDisplay(tldr, items);
  const published =
    history || queryText || opts.category
      ? undefined
      : publishedPerDay(rows, since);
  return boundFeedResponse({
    tldr: withTldrImages(
      displayTldr,
      await tldrImageMap(db, displayTldr, items)
    ),
    ...(cardRows.length > 0 ? { briefCards: parseBriefCards(cardRows) } : {}),
    days: groupByDay(items, readCounts).map((day) => ({
      ...day,
      published: published?.get(day.date),
      videos: videosByDate.get(day.date) ?? parseDayVideoRow(null),
    })),
    categories: (catsRes.results ?? []) as { name: string; count: number }[],
    trending,
    learnedKeywords,
    totalStories: items.length,
    updatedAt: Date.now(),
    lastFetchedAt:
      (fetchedRes.results?.[0] as { last: number | null } | undefined)?.last ??
      null,
    hasMore: history
      ? items.length >= FEED_ROW_LIMIT
      : (olderRes.results ?? []).length > 0,
  });
}

export async function getItemsByIds(
  db: DbReader,
  ids: readonly string[]
): Promise<FeedItem[]> {
  if (ids.length === 0) return [];
  const { results } = await db
    .prepare(
      `${itemSelectSql({ reads: false, detail: true, views: true }).replace("WHERE i.status", "WHERE +i.status")} AND i.id IN (SELECT value FROM json_each(?))`
    )
    .bind(JSON.stringify(ids))
    .all<ItemRow>();
  const byId = new Map((results ?? []).map((row) => [row.id, toFeedItem(row)]));
  return ids.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
}

export const DAY_ARCHIVE_ITEM_LIMIT = 500;

export interface DayArchive {
  date: string;
  day: DayGroup | null;
  tldr: FeedResponse["tldr"];
  videos: Record<Lang, DayVideo | null>;
  prevDate: string | null;
  nextDate: string | null;
  week?: string | null;
  /** The day's first story, epoch seconds. */
  publishedAt: number | null;
  /** When the day's last story landed, epoch seconds. Same as the sitemap. */
  modifiedAt: number | null;
  /** The day's top headlines in each language, for the page's title and description. */
  headlines: Record<Lang, string[]>;
}

function parseDayVideoColumns(
  youtube: unknown,
  short: unknown,
  title: unknown
): DayVideo | null {
  const youtubeId = isYoutubeId(youtube) ? youtube : null;
  const shortId = isYoutubeId(short) ? short : null;
  if (!youtubeId && !shortId) return null;
  return {
    youtube_id: youtubeId,
    short_id: shortId,
    title:
      typeof title === "string" && title.trim()
        ? title.trim().slice(0, DAY_VIDEO_TITLE_MAX)
        : null,
  };
}

export function parseDayVideoRow(row: unknown): Record<Lang, DayVideo | null> {
  const r = (row && typeof row === "object" ? row : {}) as Record<
    string,
    unknown
  >;
  return {
    en: parseDayVideoColumns(r.youtube_id, r.short_id, r.title),
    vi: parseDayVideoColumns(r.youtube_id_vi, r.short_id_vi, r.title_vi),
  };
}

function cardHeadlines(rows: readonly CardHeadlineRow[]): CardHeadlines {
  const out = new Map<string, Partial<Record<Lang, string>>>();
  for (const { item_id, lang, headline } of rows)
    out.set(item_id, { ...out.get(item_id), [lang]: headline });
  return out;
}

export async function getDayArchive(
  db: DbReader,
  date: string
): Promise<DayArchive> {
  const { start, end } = dayBoundsSec(date);
  const itemSelect = itemSelectSql({ reads: false, detail: true, views: true });

  const batch = await db.batch([
    db
      .prepare(
        `${itemSelect} AND i.published_at >= ? AND i.published_at < ?
         ORDER BY i.rank_score DESC LIMIT ${DAY_ARCHIVE_ITEM_LIMIT}`
      )
      .bind(start, end),
    db
      .prepare(
        "SELECT date, bullets_en, bullets_vi FROM tldr_snapshots WHERE date = ? LIMIT 1"
      )
      .bind(date),
    db
      .prepare(
        `SELECT MAX(published_at) AS at FROM items
         WHERE status = 'published' AND published_at < ?`
      )
      .bind(start),
    db
      .prepare(
        `SELECT MIN(published_at) AS at FROM items
         WHERE status = 'published' AND published_at >= ?`
      )
      .bind(end),
    db
      .prepare(
        `SELECT ${DAY_VIDEO_COLUMNS} FROM day_videos WHERE date = ? LIMIT 1`
      )
      .bind(date),
    db
      .prepare(
        `SELECT MIN(published_at) AS published,
                MAX(max(published_at, COALESCE(fetched_at, 0))) AS modified
         FROM items
         WHERE status = 'published' AND published_at >= ? AND published_at < ?`
      )
      .bind(start, end),
    db.prepare(DAY_CARD_HEADLINES_SQL).bind(date),
  ]);
  const [itemsRes, tldrRes, prevRes, nextRes, videoRes, datesRes, cardsRes] =
    batch;
  const videos = parseDayVideoRow(videoRes?.results?.[0]);
  const dates = datesRes?.results?.[0] as
    | { published: number | null; modified: number | null }
    | undefined;

  const items = ((itemsRes.results ?? []) as ItemRow[]).map((row) =>
    toFeedItem(row)
  );
  let tldr: FeedResponse["tldr"] = null;
  const tldrRow = tldrRes.results?.[0] as
    | { date: string; bullets_en: string; bullets_vi: string }
    | undefined;
  if (tldrRow) {
    try {
      const snapshot = {
        date: tldrRow.date,
        bullets_en: parseStoredBullets(JSON.parse(tldrRow.bullets_en)),
        bullets_vi: parseStoredBullets(JSON.parse(tldrRow.bullets_vi)),
      };
      tldr = withTldrImages(snapshot, await tldrImageMap(db, snapshot, items));
    } catch {}
  }

  const neighbour = (res: D1Result | undefined): string | null => {
    const at = (res?.results?.[0] as { at: number | null } | undefined)?.at;
    return typeof at === "number" ? archiveDateOfSec(at) : null;
  };
  const categoryCounts: Record<string, number> = {};
  for (const it of items) {
    if (it.category)
      categoryCounts[it.category] = (categoryCounts[it.category] ?? 0) + 1;
  }
  const cards = cardHeadlines(
    (cardsRes?.results ?? []) as unknown as CardHeadlineRow[]
  );
  const bounded = boundFeedResponse({
    tldr,
    days:
      items.length > 0
        ? [
            {
              date,
              items: [...items].sort((a, b) => b.rank_score - a.rank_score),
              categoryCounts,
            },
          ]
        : [],
    categories: [],
    trending: [],
    totalStories: items.length,
    updatedAt: 0,
    lastFetchedAt: null,
    hasMore: false,
  });
  const ranked = bounded.days[0]?.items ?? [];
  const top = (lang: Lang) =>
    dayTopHeadlines(
      displayTldrBullets(bounded.tldr, lang),
      ranked,
      cards,
      lang
    );
  return {
    date,
    day: bounded.days[0] ?? null,
    tldr: bounded.tldr,
    headlines: { en: top("en"), vi: top("vi") },
    videos,
    prevDate: neighbour(prevRes),
    nextDate: neighbour(nextRes),
    publishedAt: dates?.published ?? null,
    modifiedAt: dates?.modified ?? null,
  };
}

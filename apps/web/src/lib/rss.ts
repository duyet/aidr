import { isFetchableUrl } from "../../worker/enrich.js";
import { CATEGORIES } from "../../worker/llm/categories.js";
import {
  canonicalizeMediaImageUrl,
  MAX_PUBLIC_MEDIA_URL_LENGTH,
} from "../../worker/media.js";
import { normalizeTopicName } from "../../worker/topics.js";
import { type UtmTag, withUtm } from "../../worker/utm.js";
import { readSession } from "./db";
import { feedDaysAndBefore, getFeed } from "./feed-queries";
import { apiErrorResponse, resolveApiRequestLocale } from "./locale-response";
import { localeCacheControl } from "./locale-url";
import {
  RSS_FEED_PATH,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
} from "./site";
import { escapeXml } from "./sitemap";
import { storyPath } from "./slug";
import type { FeedItem, FeedResponse, Lang } from "./types";

export const RSS_CONTENT_TYPE = "application/rss+xml; charset=utf-8";
export const RSS_CACHE_CONTROL =
  "public, max-age=300, s-maxage=21600, stale-while-revalidate=3600";
export const ATOM_NAMESPACE = "http://www.w3.org/2005/Atom";
export const MEDIA_NAMESPACE = "http://search.yahoo.com/mrss/";

export const RSS_ITEM_LIMIT = 100;
const RSS_TITLE_MAX = 512;
export const RSS_DESCRIPTION_MAX = 600;
export const RSS_CATEGORY_LIMIT = 8;
export const RSS_MAX_BYTES = 262_144;

const EPOCH_MS_THRESHOLD = 1e12;

export function epochSeconds(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return value > EPOCH_MS_THRESHOLD
    ? Math.floor(value / 1000)
    : Math.floor(value);
}

export function rfc822Date(epoch: number | null | undefined): string {
  const seconds = epochSeconds(epoch);
  if (seconds <= 0) return "";
  return new Date(seconds * 1000).toUTCString();
}

const CATEGORY_BY_LOWER = new Map(
  CATEGORIES.map((name) => [name.toLowerCase(), name])
);

function scoredCategory(value: string | null): string | null {
  if (!value) return null;
  return CATEGORY_BY_LOWER.get(value.trim().toLowerCase()) ?? null;
}

export function renderedTitle(item: FeedItem, lang: Lang): string {
  if (lang === "vi") return item.title_vi?.trim() || item.title;
  return item.title;
}

export function renderedSummary(item: FeedItem, lang: Lang): string | null {
  return (lang === "vi" ? item.summary_vi : item.summary)?.trim() || null;
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

export function feedItemPermalink(item: FeedItem, lang: Lang): string {
  return `${SITE_URL}${storyPath(item, lang)}`;
}

export function validatedItemMedia(item: FeedItem): string | null {
  if (!item.image_url) return null;
  if (item.image_url.length > MAX_PUBLIC_MEDIA_URL_LENGTH) return null;
  const canonical = canonicalizeMediaImageUrl(item.image_url);
  if (!canonical || !isFetchableUrl(canonical)) return null;
  return canonical;
}

const MEDIA_CONTENT_TYPES: Record<string, string> = {
  avif: "image/avif",
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function mediaContentXml(url: string): string {
  const extension = /\.([a-z0-9]+)$/i.exec(url)?.[1]?.toLowerCase() ?? "";
  const type = MEDIA_CONTENT_TYPES[extension];
  const attrs = type
    ? `url="${escapeXml(url)}" type="${type}" medium="image"`
    : `url="${escapeXml(url)}" medium="image"`;
  return `    <media:content ${attrs} />`;
}

function rssTag(content: "item" | "channel"): UtmTag {
  return { source: "rss", medium: "feed", campaign: "story", content };
}

function rssItemXml(item: FeedItem, lang: Lang): string {
  const permalink = feedItemPermalink(item, lang);
  const parts: string[] = [
    "  <item>",
    `    <title>${escapeXml(clip(renderedTitle(item, lang), RSS_TITLE_MAX))}</title>`,
    `    <link>${escapeXml(withUtm(permalink, rssTag("item")))}</link>`,
    `    <guid isPermaLink="true">${escapeXml(permalink)}</guid>`,
  ];
  const pubDate = rfc822Date(item.published_at);
  if (pubDate) parts.push(`    <pubDate>${pubDate}</pubDate>`);
  const summary = renderedSummary(item, lang);
  parts.push(
    `    <description>${escapeXml(
      summary ? clip(summary, RSS_DESCRIPTION_MAX) : SITE_DESCRIPTION
    )}</description>`
  );
  const categories = [
    scoredCategory(item.category),
    ...(Array.isArray(item.tags) ? item.tags : []).map((tag) =>
      typeof tag === "string" ? normalizeTopicName(tag) : ""
    ),
  ].filter((value): value is string => Boolean(value));
  const seen = new Set<string>();
  for (const category of categories) {
    if (seen.has(category.toLowerCase())) continue;
    seen.add(category.toLowerCase());
    parts.push(`    <category>${escapeXml(category)}</category>`);
    if (seen.size >= RSS_CATEGORY_LIMIT) break;
  }
  const media = validatedItemMedia(item);
  if (media) parts.push(mediaContentXml(media));
  parts.push("  </item>");
  return `${parts.join("\n")}\n`;
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function feedItemsNewestFirst(feed: FeedResponse): FeedItem[] {
  return feed.days.flatMap((day) => day.items);
}

function channelMetadataXml(lang: Lang): string {
  const self = `${SITE_URL}${RSS_FEED_PATH}?lang=${lang}`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<rss version="2.0" xmlns:atom="${ATOM_NAMESPACE}" xmlns:media="${MEDIA_NAMESPACE}">`,
    "<channel>",
    `    <title>${escapeXml(lang === "vi" ? SITE_NAME : SITE_TITLE)}</title>`,
    `    <link>${escapeXml(withUtm(`${SITE_URL}/?lang=${lang}`, rssTag("channel")))}</link>`,
    `    <description>${escapeXml(SITE_DESCRIPTION)}</description>`,
    `    <language>${lang}</language>`,
    `    <atom:link rel="self" type="${RSS_CONTENT_TYPE}" href="${escapeXml(self)}" />`,
  ].join("\n");
}

export function buildRssXml(feed: FeedResponse, lang: Lang): string {
  const head = `${channelMetadataXml(lang)}\n`;
  const tail = "</channel>\n</rss>\n";
  const budget = RSS_MAX_BYTES - utf8Bytes(head) - utf8Bytes(tail);
  let body = "";
  let used = 0;
  for (const item of feedItemsNewestFirst(feed).slice(0, RSS_ITEM_LIMIT)) {
    const xml = rssItemXml(item, lang);
    const size = utf8Bytes(xml);
    if (used + size > budget) break;
    body += xml;
    used += size;
  }
  const lastBuildDate = rfc822Date(feed.updatedAt) || rfc822Date(Date.now());
  const stamp = lastBuildDate
    ? `    <lastBuildDate>${lastBuildDate}</lastBuildDate>\n`
    : "";
  return `${head}${stamp}${body}${tail}`;
}

export async function handleFeedXmlRequest(
  request: Request,
  db: D1Database | undefined
): Promise<Response> {
  const locale = resolveApiRequestLocale(request);
  if (!locale.ok) return locale.response;
  const lang = locale.locale.lang;
  if (!db) {
    return apiErrorResponse(503, {
      error: "database_unavailable",
      message: "The RSS feed database is unavailable.",
      message_vi: "Cơ sở dữ liệu bản tin RSS không khả dụng.",
    });
  }
  const url = new URL(request.url);
  const { days, before } = feedDaysAndBefore(url.searchParams);
  try {
    const feed = await getFeed(readSession(db), { days, before });
    const policy = localeCacheControl(url.search, RSS_CACHE_CONTROL);
    return new Response(buildRssXml(feed, lang), {
      status: 200,
      headers: {
        "content-type": RSS_CONTENT_TYPE,
        "cache-control": policy.cacheControl,
        "content-language": lang,
        ...(policy.vary ? { Vary: policy.vary } : {}),
        "x-robots-tag": "index, follow",
      },
    });
  } catch (error) {
    console.error("feed.xml failed:", error);
    return apiErrorResponse(500, {
      error: "query_failed",
      message: "The RSS feed query failed.",
      message_vi: "Không thể truy vấn bản tin RSS.",
    });
  }
}

import { absoluteSiteUrl } from "./locale-url";
import { PUBLIC_RESPONSE_MAX_BYTES } from "./public-bounds";
import type { PublicDigest } from "./public-queries";
import type { PublicReadLang } from "./public-read-tools";
import { storyPath } from "./slug";
import { displayTldrBullets } from "./tldr-fallback";
import type { FeedItem, FeedResponse } from "./types";

export const PUBLIC_READ_RESULT_MAX_BYTES = PUBLIC_RESPONSE_MAX_BYTES;

export function readResultBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export function exceedsReadResultBound(text: string): boolean {
  return (
    new TextEncoder().encode(text).byteLength > PUBLIC_READ_RESULT_MAX_BYTES
  );
}

export interface PublicReadToolItem {
  id: string;
  url: string;
  title: string;
  title_vi: string | null;
  summary: string | null;
  summary_vi: string | null;
  category: string | null;
  tags: string[];
  published_at: number;
  rank_score: number;
  permalink: string;
}

export interface PublicReadToolDay {
  date: string;
  items: PublicReadToolItem[];
}

export interface PublicReadSearchResult {
  lang: PublicReadLang;
  available_langs: readonly ["en", "vi"];
  days: PublicReadToolDay[];
  categories: Array<{ name: string; count: number }>;
  trending: Array<{ tag: string; count: number }>;
  totalStories: number;
  hasMore: boolean;
  truncated: boolean;
}

function projectFeedItem(
  item: FeedItem,
  lang: PublicReadLang
): PublicReadToolItem {
  return {
    id: item.id,
    url: item.url,
    title: item.title,
    title_vi: item.title_vi ?? null,
    summary: item.summary ?? null,
    summary_vi: item.summary_vi ?? null,
    category: item.category ?? null,
    tags: Array.isArray(item.tags) ? item.tags.slice(0, 12) : [],
    published_at: item.published_at,
    rank_score: item.rank_score,
    permalink: absoluteSiteUrl(storyPath(item), lang),
  };
}

export function projectSearchResult(
  feed: FeedResponse,
  lang: PublicReadLang
): PublicReadSearchResult {
  const days = (feed.days ?? []).map((day) => ({
    date: day.date,
    items: (day.items ?? []).map((item) => projectFeedItem(item, lang)),
  }));
  return {
    lang,
    available_langs: ["en", "vi"],
    days,
    categories: (feed.categories ?? []).map((category) => ({
      name: category.name,
      count: category.count,
    })),
    trending: (feed.trending ?? []).map((trend) => ({
      tag: trend.tag,
      count: trend.count,
    })),
    totalStories: feed.totalStories ?? 0,
    hasMore: Boolean(feed.hasMore),
    truncated: false,
  };
}

export function boundSearchResult(
  result: PublicReadSearchResult
): { ok: true; value: PublicReadSearchResult } | { ok: false; error: string } {
  const flattened = result.days.flatMap((day) =>
    day.items.map((item) => ({ date: day.date, item }))
  );
  const total = flattened.length;

  const build = (
    keep: number,
    categories: PublicReadSearchResult["categories"],
    trending: PublicReadSearchResult["trending"]
  ): PublicReadSearchResult => {
    const byDate = new Map<string, PublicReadToolItem[]>();
    for (let index = 0; index < keep; index += 1) {
      const entry = flattened[index]!;
      const bucket = byDate.get(entry.date) ?? [];
      bucket.push(entry.item);
      byDate.set(entry.date, bucket);
    }
    return {
      ...result,
      categories,
      trending,
      days: [...byDate.entries()].map(([date, items]) => ({ date, items })),
      truncated: keep < total || result.truncated,
    };
  };

  const fits = (value: PublicReadSearchResult) =>
    readResultBytes(value) <= PUBLIC_READ_RESULT_MAX_BYTES;

  const full = build(total, result.categories, result.trending);
  if (fits(full)) return { ok: true, value: full };

  let low = 0;
  let high = total;
  let best: PublicReadSearchResult | null = null;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = build(mid, result.categories, result.trending);
    if (fits(candidate)) {
      best = candidate;
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  if (best) return { ok: true, value: best };

  const metadataOnly = build(0, [], []);
  if (fits(metadataOnly)) return { ok: true, value: metadataOnly };

  return {
    ok: false,
    error:
      `search result exceeded the ${PUBLIC_READ_RESULT_MAX_BYTES}-byte public ` +
      "read bound; narrow the query with `q`, `category`, or a smaller `days`.",
  };
}

export interface PublicReadDigestBullets {
  lang: PublicReadLang;
  available_langs: readonly ["en", "vi"];
  date: string;
  bullets: Array<{
    text: string;
    story_ids: string[];
    permalink: string | null;
  }>;
  story_count: number;
}

export function projectDigestBullets(
  digest: PublicDigest,
  lang: PublicReadLang
): PublicReadDigestBullets {
  const bullets = displayTldrBullets(digest.tldr, lang);
  return {
    lang,
    available_langs: ["en", "vi"],
    date: digest.tldr?.date ?? "",
    bullets: bullets.map((bullet) => {
      const first = bullet.item_ids?.[0];
      return {
        text: bullet.text,
        story_ids: (bullet.item_ids ?? []).slice(0, 8),
        permalink: first
          ? absoluteSiteUrl(storyPath({ id: first }), lang)
          : null,
      };
    }),
    story_count: digest.stories?.length ?? 0,
  };
}

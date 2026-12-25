import { decodeHtmlEntitiesOnce } from "../../src/lib/plain-text.js";
import { SourceFetchError } from "./rss.js";
import type { FetchedItem, SourceAdapter } from "./types.js";

const NEWS_URL = "https://www.anthropic.com/news";
const ENGINEERING_URL = "https://www.anthropic.com/engineering";
const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function parseNewsDate(raw: string): number | null {
  const match = raw.match(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),\s+(\d{4})\b/i
  );
  if (!match) return null;
  const month = MONTHS[match[1].slice(0, 3).toLowerCase()];
  if (month == null) return null;
  const ms = Date.UTC(Number(match[3]), month, Number(match[2]));
  return Number.isFinite(ms) ? ms : null;
}

function decodeHtml(value: string): string {
  return decodeHtmlEntitiesOnce(value).replace(/\s+/g, " ").trim();
}

export function parseAnthropicNews(html: string): FetchedItem[] {
  const seen = new Map<string, FetchedItem>();
  const cardRe = /<a[^>]+href="(\/news\/[^"#?]+)"[\s\S]*?<\/a>/gi;
  let match: RegExpExecArray | null = cardRe.exec(html);
  while (match) {
    const path = match[1];
    const block = match[0];
    if (path === "/news" || path === "/news/") {
      match = cardRe.exec(html);
      continue;
    }
    const url = `https://www.anthropic.com${path}`;
    if (seen.has(url)) {
      match = cardRe.exec(html);
      continue;
    }
    const timeMatch = block.match(/<time[^>]*>([^<]+)<\/time>/i);
    const titleMatch =
      block.match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i) ??
      block.match(
        /<(?:p|span)[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/(?:p|span)>/i
      );
    const title = titleMatch
      ? decodeHtml(titleMatch[1].replace(/<[^>]+>/g, ""))
      : null;
    if (!title) {
      match = cardRe.exec(html);
      continue;
    }
    const publishedAt = timeMatch
      ? (parseNewsDate(timeMatch[1]) ?? Date.now())
      : Date.now();
    seen.set(url, {
      url,
      title,
      publishedAt,
      sources: [
        {
          kind: "source",
          url,
          postedAt: Math.floor(publishedAt / 1000),
        },
      ],
    });
    match = cardRe.exec(html);
  }
  return [...seen.values()];
}

/**
 * Engineering cards are articles, not the /news anchors. The product posts
 * linked there use /research/ paths. Team index links are not posts.
 */
export function parseAnthropicArticles(html: string): FetchedItem[] {
  const seen = new Map<string, FetchedItem>();
  const articles = html.match(/<article\b[^>]*>[\s\S]*?<\/article>/gi) ?? [];
  for (const block of articles) {
    const path = block.match(/href="(\/(?:news|research)\/[^"#?]+)"/i)?.[1];
    if (!path || path.startsWith("/research/team")) continue;
    const url = `https://www.anthropic.com${path}`;
    if (seen.has(url)) continue;
    const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const titleMatch = block.match(
      new RegExp(`<a\\b[^>]*href="${escaped}"[^>]*>([\\s\\S]*?)</a>`, "i")
    );
    const title = titleMatch
      ? decodeHtml(titleMatch[1].replace(/<[^>]+>/g, ""))
      : null;
    const timeMatch = block.match(/<time[^>]*>([^<]+)<\/time>/i);
    const publishedAt = timeMatch ? parseNewsDate(timeMatch[1]) : null;
    if (!title || publishedAt == null) continue;
    seen.set(url, {
      url,
      title,
      publishedAt,
      sources: [
        {
          kind: "source",
          url,
          postedAt: Math.floor(publishedAt / 1000),
        },
      ],
    });
  }
  return [...seen.values()];
}

async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(12_000),
    headers: { Accept: "text/html" },
  });
  if (!res.ok) {
    throw new SourceFetchError("fetch_failed", `${url} returned ${res.status}`);
  }
  return res.text();
}

export const anthropicAdapter: SourceAdapter = {
  type: "anthropic",

  async fetchItems(_config, sinceEpochSec) {
    const newsHtml = await fetchHtml(NEWS_URL);
    let articles: FetchedItem[] = [];
    try {
      articles = parseAnthropicArticles(await fetchHtml(ENGINEERING_URL));
    } catch {
      // News is the primary listing. A failed engineering page must not drop it.
      articles = [];
    }
    const sinceMs = sinceEpochSec * 1000;
    const seen = new Map<string, FetchedItem>();
    for (const item of [...parseAnthropicNews(newsHtml), ...articles]) {
      if (item.publishedAt < sinceMs || seen.has(item.url)) continue;
      seen.set(item.url, item);
    }
    return [...seen.values()];
  },
};

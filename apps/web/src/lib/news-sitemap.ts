import { readSession } from "./db";
import { getFeed } from "./feed-queries";
import { epochSeconds, feedItemsNewestFirst, renderedTitle } from "./rss";
import { SITE_NAME, SITE_URL } from "./site";
import { escapeXml, sitemapResponse } from "./sitemap";
import { storyPath } from "./slug";
import type { FeedItem, Lang } from "./types";

export const NEWS_NAMESPACE = "http://www.google.com/schemas/sitemap-news/0.9";
export const NEWS_SITEMAP_WINDOW_DAYS = 2;
export const NEWS_SITEMAP_MAX_ENTRIES = 1000;
export const NEWS_TITLE_MAX = 400;
const ICT_OFFSET_MINUTES = 7 * 60;

export function w3cPublicationDate(epoch: number | null | undefined): string {
  const seconds = epochSeconds(epoch);
  if (seconds <= 0) return "";
  const shifted = new Date(seconds * 1000 + ICT_OFFSET_MINUTES * 60 * 1000);
  return `${shifted.toISOString().slice(0, 19)}+07:00`;
}

export interface NewsSitemapEntry {
  loc: string;
  title: string;
  language: Lang;
  publicationDate: string;
}

export function newsEntryForItem(item: FeedItem): NewsSitemapEntry {
  const lang: Lang = item.title_vi?.trim() ? "vi" : "en";
  return {
    loc: `${SITE_URL}${storyPath(item, lang)}`,
    title: renderedTitle(item, lang),
    language: lang,
    publicationDate: w3cPublicationDate(item.published_at),
  };
}

export function buildNewsSitemapXml(entries: NewsSitemapEntry[]): string {
  const urls = entries
    .map((entry) => {
      const parts = [
        "  <url>",
        `    <loc>${escapeXml(entry.loc)}</loc>`,
        "    <news:news>",
        "      <news:publication>",
        `        <news:name>${escapeXml(SITE_NAME)}</news:name>`,
        `        <news:language>${escapeXml(entry.language)}</news:language>`,
        "      </news:publication>",
        `      <news:title>${escapeXml(entry.title)}</news:title>`,
      ];
      if (entry.publicationDate) {
        parts.push(
          `      <news:publication_date>${escapeXml(entry.publicationDate)}</news:publication_date>`
        );
      }
      parts.push("    </news:news>", "  </url>");
      return parts.join("\n");
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="${NEWS_NAMESPACE}">\n${urls}\n</urlset>\n`;
}

export async function loadNewsSitemapEntries(
  db: D1Database
): Promise<NewsSitemapEntry[]> {
  const feed = await getFeed(readSession(db), {
    days: NEWS_SITEMAP_WINDOW_DAYS,
  });
  return feedItemsNewestFirst(feed)
    .slice(0, NEWS_SITEMAP_MAX_ENTRIES)
    .map(newsEntryForItem)
    .map((entry) => ({
      ...entry,
      title:
        entry.title.length <= NEWS_TITLE_MAX
          ? entry.title
          : entry.title.slice(0, NEWS_TITLE_MAX),
    }))
    .filter(
      (entry) => entry.title.length > 0 && entry.publicationDate.length > 0
    );
}

export async function safeNewsSitemapResponse(
  loadEntries: () => Promise<NewsSitemapEntry[]> | NewsSitemapEntry[]
): Promise<Response> {
  try {
    const response = sitemapResponse(buildNewsSitemapXml(await loadEntries()));
    response.headers.set("x-robots-tag", "index, follow");
    return response;
  } catch (error) {
    console.error("news.xml failed; serving empty news sitemap", error);
    return sitemapResponse(buildNewsSitemapXml([]));
  }
}

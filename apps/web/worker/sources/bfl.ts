import { decodeHtmlEntitiesOnce } from "../../src/lib/plain-text.js";
import { SourceFetchError } from "./rss.js";
import type { FetchedItem, SourceAdapter } from "./types.js";

const BLOG_URL = "https://bfl.ai/blog";

function decodeHtml(value: string): string {
  return decodeHtmlEntitiesOnce(value).replace(/\s+/g, " ").trim();
}

/**
 * Blog cards are anchors whose aria-label starts with "Read blog post:".
 * The datetime sits later in the same card, after the image.
 */
export function parseBflBlog(html: string): FetchedItem[] {
  const seen = new Map<string, FetchedItem>();
  const openings = html.matchAll(
    /<a\b([^>]*aria-label="Read blog post:[^"]*"[^>]*)>/gi
  );
  for (const opening of openings) {
    const tag = opening[1];
    const path = tag.match(/href="(\/blog\/[^"#?]+)"/i)?.[1];
    const title = decodeHtml(
      tag.match(/aria-label="Read blog post:\s*([^"]+)"/i)?.[1] ?? ""
    );
    if (!path || /^\/blog\/?$/.test(path) || !title || opening.index == null) {
      continue;
    }
    const raw = html
      .slice(opening.index, opening.index + 8000)
      .match(/<time\b[^>]*datetime="([^"]+)"/i)?.[1];
    const publishedAt = raw ? Date.parse(raw) : Number.NaN;
    if (!Number.isFinite(publishedAt)) continue;
    const url = `https://bfl.ai${path.replace(/\/$/, "")}`;
    if (seen.has(url)) continue;
    seen.set(url, {
      url,
      title,
      publishedAt,
      sources: [
        { kind: "source", url, postedAt: Math.floor(publishedAt / 1000) },
      ],
    });
  }
  return [...seen.values()];
}

export const bflAdapter: SourceAdapter = {
  type: "bfl",

  async fetchItems(_config, sinceEpochSec) {
    const res = await fetch(BLOG_URL, {
      signal: AbortSignal.timeout(12_000),
      headers: { Accept: "text/html" },
    });
    if (!res.ok) {
      throw new SourceFetchError(
        "fetch_failed",
        `black forest labs blog returned ${res.status}`
      );
    }
    const sinceMs = sinceEpochSec * 1000;
    return parseBflBlog(await res.text()).filter(
      (item) => item.publishedAt >= sinceMs
    );
  },
};

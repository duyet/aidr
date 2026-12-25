import { decodeHtmlEntitiesOnce } from "../../src/lib/plain-text.js";
import { SourceFetchError } from "./rss.js";
import type { FetchedItem, SourceAdapter } from "./types.js";

const BLOG_URL = "https://thinkingmachines.ai/blog/";

function decodeHtml(value: string): string {
  return decodeHtmlEntitiesOnce(value)
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The blog index is a list of anchors. Each one carries the title and a datetime. */
export function parseThinkingMachinesBlog(html: string): FetchedItem[] {
  const seen = new Map<string, FetchedItem>();
  const cards =
    html.match(
      /<a\b[^>]*class="[^"]*post-item-link[^"]*"[^>]*>[\s\S]*?<\/a>/gi
    ) ?? [];
  for (const block of cards) {
    const path = block.match(/href="(\/blog\/[^"#?]+)"/i)?.[1];
    if (!path || /^\/blog\/?$/.test(path)) continue;
    const title = decodeHtml(
      block.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? ""
    );
    const raw = block.match(/<time\b[^>]*datetime="([^"]+)"/i)?.[1];
    const publishedAt = raw ? Date.parse(raw) : Number.NaN;
    if (!title || !Number.isFinite(publishedAt)) continue;
    const url = `https://thinkingmachines.ai${path}`;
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

export const thinkingMachinesAdapter: SourceAdapter = {
  type: "thinkingmachines",

  async fetchItems(_config, sinceEpochSec) {
    const res = await fetch(BLOG_URL, {
      signal: AbortSignal.timeout(12_000),
      headers: { Accept: "text/html" },
    });
    if (!res.ok) {
      throw new SourceFetchError(
        "fetch_failed",
        `thinking machines blog returned ${res.status}`
      );
    }
    const sinceMs = sinceEpochSec * 1000;
    return parseThinkingMachinesBlog(await res.text()).filter(
      (item) => item.publishedAt >= sinceMs
    );
  },
};

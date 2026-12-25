import { decodeHtmlEntitiesOnce } from "../../src/lib/plain-text.js";
import { SourceFetchError } from "./rss.js";
import type { FetchedItem, SourceAdapter } from "./types.js";

const UPDATES_URL = "https://api-docs.deepseek.com/updates";

function decodeHtml(value: string): string {
  return decodeHtmlEntitiesOnce(value)
    .replace(/<[^>]+>/g, "")
    .replace(/[\u200b\u00a0]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The docs changelog is one page of dated sections. An h2 is `Date: YYYY-MM-DD`
 * and each following h3 is one release. There is no RSS.
 */
export function parseDeepSeekUpdates(html: string): FetchedItem[] {
  const items: FetchedItem[] = [];
  const seen = new Set<string>();
  const sections = html.split(/<h2\b/i).slice(1);
  for (const section of sections) {
    const date = section.match(/Date:\s*(\d{4})-(\d{2})-(\d{2})/i);
    if (!date) continue;
    const publishedAt = Date.UTC(
      Number(date[1]),
      Number(date[2]) - 1,
      Number(date[3])
    );
    if (!Number.isFinite(publishedAt)) continue;
    const headings = section.matchAll(/<h3\b([^>]*)>([\s\S]*?)<\/h3>/gi);
    for (const heading of headings) {
      const id = heading[1].match(/\bid="([^"]+)"/i)?.[1];
      const title = decodeHtml(heading[2]);
      if (!id || !title) continue;
      const url = `${UPDATES_URL}/#${id}`;
      if (seen.has(url)) continue;
      seen.add(url);
      items.push({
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
  }
  return items;
}

export const deepseekAdapter: SourceAdapter = {
  type: "deepseek",

  async fetchItems(_config, sinceEpochSec) {
    const res = await fetch(UPDATES_URL, {
      signal: AbortSignal.timeout(12_000),
      headers: { Accept: "text/html" },
    });
    if (!res.ok) {
      throw new SourceFetchError(
        "fetch_failed",
        `deepseek changelog returned ${res.status}`
      );
    }
    const sinceMs = sinceEpochSec * 1000;
    return parseDeepSeekUpdates(await res.text()).filter(
      (item) => item.publishedAt >= sinceMs
    );
  },
};

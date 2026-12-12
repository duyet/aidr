import {
  asArray,
  asRecord,
  asString,
  configuredMaxItems,
  fetchSourceJson,
} from "./http.js";
import { clipFeedSummary } from "./rss.js";
import type { FetchedItem, SourceAdapter } from "./types.js";

export interface HfDailyPaper {
  id: string;
  title: string;
  abstract: string;
  authors: string[];
  upvotes: number;
  listedAtMs: number;
}

export const HF_DAILY_PAPERS_URL = "https://huggingface.co/api/daily_papers";

export function hfDailyPaper(entry: unknown): HfDailyPaper | null {
  const daily = asRecord(entry);
  const paper = asRecord(daily.paper);
  const id = asString(paper.id);
  const title = asString(paper.title) || asString(daily.title);
  if (!id || !title) return null;
  const listedAtMs = Date.parse(
    asString(paper.submittedOnDailyAt) ||
      asString(daily.publishedAt) ||
      asString(paper.publishedAt)
  );
  if (!Number.isFinite(listedAtMs)) return null;
  return {
    id,
    title,
    abstract: (asString(paper.summary) || asString(daily.summary)).replace(
      /\s+/g,
      " "
    ),
    authors: asArray(paper.authors)
      .map((author) => asString(asRecord(author).name))
      .filter(Boolean),
    upvotes: typeof paper.upvotes === "number" ? paper.upvotes : 0,
    listedAtMs,
  };
}

export const hfPapersAdapter: SourceAdapter = {
  type: "hfpapers",

  async fetchItems(config, sinceEpochSec) {
    const data = await fetchSourceJson(HF_DAILY_PAPERS_URL, "hf daily papers");
    const sinceMs = sinceEpochSec * 1000;
    const ranked: { item: FetchedItem; upvotes: number }[] = [];
    for (const entry of asArray(data)) {
      const paper = hfDailyPaper(entry);
      if (!paper || paper.listedAtMs < sinceMs) continue;
      const url = `https://huggingface.co/papers/${encodeURIComponent(paper.id)}`;
      ranked.push({
        upvotes: paper.upvotes,
        item: {
          externalId: paper.id,
          url,
          title: paper.title,
          summary: paper.abstract ? clipFeedSummary(paper.abstract) : undefined,
          publishedAt: paper.listedAtMs,
          sources: [
            {
              kind: "source",
              url,
              postedAt: Math.floor(paper.listedAtMs / 1000),
            },
          ],
        },
      });
    }
    return ranked
      .sort((a, b) => b.upvotes - a.upvotes)
      .slice(0, configuredMaxItems(config))
      .map((row) => row.item);
  },
};

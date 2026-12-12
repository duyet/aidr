import {
  asArray,
  asRecord,
  asString,
  configuredMaxItems,
  fetchSourceJson,
} from "./http.js";
import { clipFeedSummary } from "./rss.js";
import type { FetchedItem, SourceAdapter } from "./types.js";

/** One entry of `huggingface.co/api/daily_papers` as both the feed adapter
 *  and the paper catalog (`worker/papers/`) read it. */
export interface HfDailyPaper {
  /** Hugging Face paper id, an arXiv id for arXiv papers. */
  id: string;
  title: string;
  abstract: string;
  authors: string[];
  upvotes: number;
  /** `submittedOnDailyAt`: midnight UTC of the day the paper was listed. */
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

/**
 * Hugging Face Daily Papers (`/api/daily_papers`).
 *
 * Upvotes only order the cap: the best-upvoted papers of the window are kept
 * and nothing is emitted as `points`, so `rank_score` does not count them as
 * reader engagement. The date is `submittedOnDailyAt` (midnight UTC of the
 * day the paper was listed), not the arXiv `publishedAt`, which is often
 * older than the since-window by the time a paper is listed. The list does
 * not change on weekends. Config: `maxItems`.
 */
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

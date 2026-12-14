import { createServerFn } from "@tanstack/react-start";
import { readSession } from "./db";
import { getFeed, getItemsByIds } from "./feed-queries";
import {
  gridDetailIds,
  shapeHomepageFeed,
  withGridSummaries,
} from "./homepage-feed";
import type { CollapsedFeedItem, FeedItem, FeedResponse, Lang } from "./types";

export const fetchFeed = createServerFn({ method: "GET" })
  .validator((input: { q?: string; days?: number; lang?: Lang }) => input)
  .handler(async ({ data }): Promise<FeedResponse | null> => {
    const { env } = await import("cloudflare:workers");
    const db = (env as { DB?: D1Database }).DB;
    if (!db) return null;
    try {
      const feed = await getFeed(readSession(db), {
        q: data.q,
        days: data.days,
        readOrder: true,
        detail: false,
      });
      if (!feed) return null;
      if (data.q) return feed;
      const shaped = shapeHomepageFeed(feed);
      const detailed = await getItemsByIds(
        readSession(db),
        gridDetailIds(shaped)
      );
      return withGridSummaries(shaped, detailed);
    } catch {
      return null;
    }
  });

export function stripItemDetail(item: FeedItem): CollapsedFeedItem {
  return {
    ...item,
    summary: null,
    summary_vi: null,
    sources: [],
    lazyDetail: Boolean(
      item.summary || item.summary_vi || item.sources.length > 0
    ),
  };
}

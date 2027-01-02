import { createServerFn } from "@tanstack/react-start";
import { readSession } from "./db";
import { readerFeatures } from "./features";
import { renderedStoryCardUrls } from "./og-cards";
import { getStory } from "./story-queries";
import type { FeedItem } from "./types";

export const fetchStory = createServerFn({ method: "GET" })
  .validator((input: { idPrefix: string }) => input)
  .handler(async ({ data }): Promise<FeedItem | null> => {
    const { env } = await import("cloudflare:workers");
    const db = (env as { DB?: D1Database }).DB;
    if (!db) return null;
    try {
      const session = readSession(db);
      const story = await getStory(session, data.idPrefix, {
        summaryLengths: readerFeatures(
          env as { SUMMARY_LENGTHS_ENABLED?: string }
        ).summaryLengths,
        cardHeadlines: true,
      });
      if (!story) return null;
      return {
        ...story,
        og_card_urls: await renderedStoryCardUrls(session, story),
      };
    } catch (error) {
      console.error("story page failed", error);
      throw new Error("story_unavailable");
    }
  });

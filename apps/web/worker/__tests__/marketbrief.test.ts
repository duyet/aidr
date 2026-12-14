import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  marketBriefAdapter,
  parseMarketBriefPayload,
  storyToItem,
} from "../sources/marketbrief.js";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(
    path.join(dirname, "../sources/__fixtures__/marketbrief-ai.json"),
    "utf-8"
  )
);
const detailFixture = JSON.parse(
  readFileSync(
    path.join(dirname, "../sources/__fixtures__/marketbrief-story-detail.json"),
    "utf-8"
  )
);
const liveStories = JSON.parse(
  readFileSync(
    path.join(dirname, "../sources/__fixtures__/marketbrief-stories.json"),
    "utf-8"
  )
) as Record<string, unknown>[];

describe("parseMarketBriefPayload", () => {
  it("keeps live AI stories and drops superseded ones", () => {
    const items = parseMarketBriefPayload(fixture);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      url: "https://marketbrief.now/ai/nous-portal-adds-chatgpt-image-25-abc",
      title: "Nous Portal Adds ChatGPT-Image-2.5",
      publishedAt: 1_700_000_000,
      comments: 12,
      points: 3,
      externalId: "story-live",
    });
  });
});

describe("storyToItem images", () => {
  const base = {
    title: "T",
    slug: "t-abc",
    publishedAt: "2024-01-01T00:00:00Z",
  };

  it("appends -large.jpg to a bare story-media image URL", () => {
    const item = storyToItem({
      ...base,
      image: { url: "https://static.marketbrief.now/story-media/123/abcdef" },
    });
    const want =
      "https://static.marketbrief.now/story-media/123/abcdef-large.jpg";
    expect(item?.imageUrl).toBe(want);
    expect(item?.media?.[0]?.url).toBe(want);
  });

  it("leaves an image that already has an extension alone", () => {
    const url =
      "https://static.marketbrief.now/story-media/123/abcdef-large.jpg";
    expect(storyToItem({ ...base, image: url })?.imageUrl).toBe(url);
  });
});

describe("marketBriefAdapter", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches the AI hub __data.json and filters by sinceEpochSec", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.endsWith("/__data.json") && url.includes("/ai/nous-portal")) {
        return new Response(
          JSON.stringify({
            nodes: [
              {
                data: [
                  {
                    focusedStoryDetail: {
                      data: {
                        summary:
                          "Full Nous Portal note that keeps the sentence.",
                      },
                    },
                  },
                ],
              },
            ],
          }),
          { status: 200 }
        );
      }
      expect(url).toBe("https://marketbrief.now/ai/__data.json");
      return new Response(JSON.stringify(fixture), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const recent = await marketBriefAdapter.fetchItems({}, 0);
    expect(recent).toHaveLength(1);
    expect(recent[0]?.summary).toBe(
      "Full Nous Portal note that keeps the sentence."
    );
    const old = await marketBriefAdapter.fetchItems({}, 1_800_000_000);
    expect(old).toHaveLength(0);
  });

  it("stores the story's key source tweets instead of its own page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/ai/nous-portal")) {
          return new Response(JSON.stringify(detailFixture), { status: 200 });
        }
        return new Response(JSON.stringify(fixture), { status: 200 });
      })
    );

    const [item] = await marketBriefAdapter.fetchItems({}, 0);
    expect(item?.url).toBe(
      "https://marketbrief.now/ai/nous-portal-adds-chatgpt-image-25-abc"
    );
    expect(item?.sources).toEqual([
      {
        kind: "source",
        author: "@ft",
        postedAt: 1_797_171_951,
        quote:
          "US-China AI dialogue stalled ahead of Xi-Trump meeting in Miami",
        url: "https://x.com/FT/status/2132119814344712550",
      },
      {
        kind: "support",
        author: "@techmeme",
        postedAt: 1_797_183_052,
        quote:
          "Beijing questions their value after the US gave it no notice of new remote chip access rules",
        url: "https://x.com/Techmeme/status/2132166376702005369",
      },
    ]);
  });

  it("keeps its own page as the source when the detail page has no tweets", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) =>
        String(input).includes("/ai/nous-portal")
          ? new Response("nope", { status: 503 })
          : new Response(JSON.stringify(fixture), { status: 200 })
      )
    );

    const [item] = await marketBriefAdapter.fetchItems({}, 0);
    expect(item?.sources).toEqual([
      {
        kind: "source",
        url: "https://marketbrief.now/ai/nous-portal-adds-chatgpt-image-25-abc",
        postedAt: 1_700_000_000,
      },
    ]);
  });
});

describe("storyToItem on live feed stories", () => {
  it("takes the upstream tweet image the feed carries", () => {
    const item = storyToItem(liveStories[0]);
    const want =
      "https://static.marketbrief.now/story-media/2132245710976475461/-gklkMMz6ojHDqSK-large.jpg";
    expect(item?.imageUrl).toBe(want);
    expect(item?.media).toEqual([{ type: "image", url: want }]);
  });

  it("sets no image when the feed has none, so the marketbrief card never comes from the feed", () => {
    const item = storyToItem(liveStories[1]);
    expect(item?.url).toBe(
      "https://marketbrief.now/geopolitics/us-china-ai-talks-stall-ahead-of-g20-over-surprise-us-chip-rules-e7eef6d1"
    );
    expect(item?.imageUrl).toBeUndefined();
    expect(item?.media).toBeUndefined();
  });
});

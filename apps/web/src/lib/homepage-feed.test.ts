import { describe, expect, it } from "vitest";
import {
  DAY_STORY_LIMIT,
  dayFeedParams,
  dayStoryCount,
  GRID_CARD_COUNT,
  gridDetailIds,
  mergeRefreshedFeed,
  shapeHomepageFeed,
  withGridSummaries,
} from "./homepage-feed";
import type { DayGroup, FeedResponse, FullFeedItem } from "./types";

function item(id: string, extra: Partial<FullFeedItem> = {}): FullFeedItem {
  return {
    id,
    url: "https://example.com/story",
    title: id,
    title_vi: null,
    summary: null,
    summary_vi: null,
    category: "models",
    published_at: 1_700_000_000,
    points: 0,
    comments: 0,
    rank_score: 0,
    source_id: "hn",
    tags: [],
    sources: [],
    llm_tokens: 0,
    source_lang: "en",
    image_url: null,
    ...extra,
  };
}

function day(date: string, n: number): DayGroup {
  return {
    date,
    items: Array.from({ length: n }, (_, i) => item(`${date}-${i}`)),
    categoryCounts: { models: n },
  };
}

function feed(days: DayGroup[], extra: Partial<FeedResponse> = {}) {
  return {
    tldr: null,
    days,
    categories: [],
    trending: [],
    totalStories: days.reduce((t, d) => t + d.items.length, 0),
    updatedAt: 0,
    lastFetchedAt: null,
    hasMore: false,
    ...extra,
  } satisfies FeedResponse;
}

describe("dayStoryCount", () => {
  it("shows the day's published count, not the capped list or the window", () => {
    const shaped = shapeHomepageFeed(
      feed([
        { ...day("2026-12-22", 153), published: 181 },
        day("2026-12-21", 9),
      ])
    );
    expect(dayStoryCount(shaped)).toBe(181);
  });

  it("falls back to the day's own list when the full count is unknown", () => {
    expect(
      dayStoryCount(shapeHomepageFeed(feed([day("2026-12-22", 40)])))
    ).toBe(40);
  });
});

describe("shapeHomepageFeed", () => {
  it("keeps only the newest day, so yesterday stands in before today's edition", () => {
    const out = shapeHomepageFeed(
      feed([day("2026-10-10", 5), day("2026-10-09", 5)])
    );
    expect(out.days.map((d) => d.date)).toEqual(["2026-10-10"]);
    expect(out.hasMore).toBe(true);
  });

  it("carries every story of the newest day", () => {
    const out = shapeHomepageFeed(feed([day("2026-10-11", 118)]));
    expect(out.days[0].items).toHaveLength(118);
    expect(out.days[0].items[117].id).toBe("2026-10-11-117");
    expect(out.days[0].totalItems).toBeUndefined();
  });

  it("still caps the day and records its true size when given a limit", () => {
    const out = shapeHomepageFeed(
      feed([day("2026-10-11", 78)]),
      DAY_STORY_LIMIT
    );
    expect(out.days[0].items).toHaveLength(DAY_STORY_LIMIT);
    expect(out.days[0].totalItems).toBe(78);
    expect(out.hasMore).toBe(false);
  });

  it("leaves a small day whole, with no totalItems", () => {
    const out = shapeHomepageFeed(feed([day("2026-10-11", 3)]));
    expect(out.days[0].items).toHaveLength(3);
    expect(out.days[0].totalItems).toBeUndefined();
  });

  it("carries the topic fields of digest stories that were cut", () => {
    const older = day("2026-10-10", 1);
    older.items[0] = item("old", {
      category: "agents",
      tags: ["Claude"],
      image_url: "https://img.example/x.png",
    });
    const out = shapeHomepageFeed(
      feed([day("2026-10-11", 1), older], {
        tldr: {
          date: "2026-10-11",
          bullets_en: [{ text: "a", item_ids: ["2026-10-11-0", "old"] }],
          bullets_vi: [],
        },
      })
    );
    expect(out.tldrItems).toMatchObject([
      {
        id: "old",
        category: "agents",
        tags: ["Claude"],
        image_url: "https://img.example/x.png",
        title: older.items[0].title,
        source_id: older.items[0].source_id,
        url: older.items[0].url,
      },
    ]);
    expect(out.tldrItems?.[0]).not.toHaveProperty("summary");
  });

  it("keeps a view count on a brief row and leaves it off when there is none", () => {
    const older = day("2026-10-10", 1);
    older.items[0] = item("seen", { views: 12 });
    older.items.push(item("quiet"));
    const out = shapeHomepageFeed(
      feed([day("2026-10-11", 1), older], {
        tldr: {
          date: "2026-10-11",
          bullets_en: [{ text: "a", item_ids: ["seen", "quiet"] }],
          bullets_vi: [],
        },
      })
    );
    const brief = Object.fromEntries(
      (out.tldrItems ?? []).map((row) => [row.id, row])
    );
    expect(brief.seen?.views).toBe(12);
    expect(brief.quiet).not.toHaveProperty("views");
  });
});

describe("grid summaries", () => {
  it("asks for the lead and the cards, no more", () => {
    const ids = gridDetailIds(feed([day("2026-10-11", 40)]));
    expect(ids).toHaveLength(1 + GRID_CARD_COUNT);
    expect(ids[0]).toBe("2026-10-11-0");
  });

  it("copies each language's summary and nothing else onto those stories", () => {
    const base = feed([day("2026-10-11", 9)]);
    const out = withGridSummaries(base, [
      item("2026-10-11-0", {
        summary: "English summary",
        summary_vi: null,
        sources: [
          {
            kind: "source",
            author: null,
            posted_at: null,
            quote: null,
            url: null,
          },
        ],
      }),
    ]);
    const lead = out.days[0].items[0];
    expect(lead.summary).toBe("English summary");
    expect(lead.summary_vi).toBeNull();
    expect(lead.sources).toEqual([]);
    expect(out.days[0].items[1]).toBe(base.days[0].items[1]);
  });
});

describe("mergeRefreshedFeed", () => {
  it("updates days on screen without pulling older days back in", () => {
    const prev = shapeHomepageFeed(
      feed([day("2026-10-11", 40), day("2026-10-10", 5)])
    );
    const next = feed([day("2026-10-11", 45), day("2026-10-10", 5)]);
    const out = mergeRefreshedFeed(prev, next);
    expect(out.days.map((d) => d.date)).toEqual(["2026-10-11"]);
    expect(out.days[0].items).toHaveLength(45);
    expect(out.hasMore).toBe(true);
  });

  it("adds a new day and keeps older days the reader loaded", () => {
    const prev = feed([day("2026-10-10", 2), day("2026-10-05", 2)]);
    const next = feed([day("2026-10-11", 1), day("2026-10-10", 3)]);
    const out = mergeRefreshedFeed(prev, next);
    expect(out.days.map((d) => [d.date, d.items.length])).toEqual([
      ["2026-10-11", 1],
      ["2026-10-10", 3],
      ["2026-10-05", 2],
    ]);
  });
});

describe("the brief's cards", () => {
  const card = (author: string) => ({
    text: {},
    sources: [{ kind: "x", author, url: null }],
  });

  it("stay on the homepage feed, and a refresh takes the new ones", () => {
    const prev = shapeHomepageFeed(
      feed([day("2026-10-11", 1)], { briefCards: { a: card("old") } })
    );
    expect(prev.briefCards).toEqual({ a: card("old") });
    const next = feed([day("2026-10-11", 1)], {
      briefCards: { b: card("new") },
    });
    expect(mergeRefreshedFeed(prev, next).briefCards).toEqual({
      b: card("new"),
    });
  });
});

describe("mergeRefreshedFeed digest stories", () => {
  it("keeps topic fields for digest stories outside the shown days", () => {
    const tldr = {
      date: "2026-10-11",
      bullets_en: [{ text: "a", item_ids: ["old"] }],
      bullets_vi: [],
    };
    const yesterday: DayGroup = {
      date: "2026-10-10",
      items: [item("old", { tags: ["Claude"] })],
      categoryCounts: {},
    };
    const prev = shapeHomepageFeed(
      feed([day("2026-10-11", 2), yesterday], { tldr })
    );
    expect(prev.tldrItems?.map((i) => i.id)).toEqual(["old"]);
    const next = feed([day("2026-10-11", 3), yesterday], { tldr });
    const out = mergeRefreshedFeed(prev, next);
    expect(out.days.map((d) => d.date)).toEqual(["2026-10-11"]);
    expect(out.tldrItems).toMatchObject([
      { id: "old", category: "models", tags: ["Claude"], image_url: null },
    ]);
  });
});

describe("dayFeedParams", () => {
  it("asks for one day ending at the next midnight, across month ends", () => {
    expect(dayFeedParams("2026-10-11")).toEqual({
      days: "1",
      before: "2026-10-12",
    });
    expect(dayFeedParams("2026-12-31")).toEqual({
      days: "1",
      before: "2027-01-01",
    });
  });
});

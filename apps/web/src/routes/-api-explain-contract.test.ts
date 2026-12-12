/**
 * The wire contract of Explain and More on this (plans/ios-explain-phase2.md):
 * `/api/story/:id` always carries `related` and carries `explain` only while
 * EXPLAIN_ENABLED is "1"; `/api/feed` carries `features.explain`, false
 * unless the flag is "1". The queries themselves are pinned in
 * src/lib/story-queries.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const getStory = vi.hoisted(() => vi.fn());
const getFeed = vi.hoisted(() => vi.fn());
vi.mock("../lib/story-queries", () => ({ getStory }));
vi.mock("../lib/feed-queries", () => ({
  getFeed,
  feedDaysAndBefore: () => ({ days: 3, before: undefined }),
}));
vi.mock("../lib/trending-posts", () => ({
  getTrendingPosts: vi.fn(async () => []),
}));
vi.mock("../../worker/notify/story-ranking.js", () => ({
  loadStoryRanking: vi.fn(),
}));

import { Route as FeedRoute } from "./api/feed";
import { Route as StoryRoute } from "./api/story.$id";

type Handler = (args: {
  request: Request;
  context: unknown;
  params?: Record<string, string>;
}) => Promise<Response>;
const get = (route: unknown) =>
  (route as { options: { server: { handlers: { GET: Handler } } } }).options
    .server.handlers.GET;

const ID = "a".repeat(64);
const story = (extra: Record<string, unknown> = {}) => ({
  id: ID,
  title: "T",
  category: "Models",
  ...extra,
});
const withEnv = (flag?: string) => ({
  cloudflare: {
    env: { DB: {}, ...(flag === undefined ? {} : { EXPLAIN_ENABLED: flag }) },
  },
});
const storyJson = async (flag?: string) =>
  (
    await get(StoryRoute)({
      request: new Request(`https://aidr.today/api/story/${ID}?lang=en`),
      params: { id: ID },
      context: withEnv(flag),
    })
  ).json() as Promise<Record<string, unknown>>;
const feedJson = async (flag?: string) =>
  (
    await get(FeedRoute)({
      request: new Request("https://aidr.today/api/feed?lang=en"),
      context: withEnv(flag),
    })
  ).json() as Promise<Record<string, unknown>>;

beforeEach(() => {
  getStory.mockReset();
  getFeed.mockReset();
  getFeed.mockResolvedValue({ days: [] });
});

describe("GET /api/story/:id", () => {
  it('asks for explain only when EXPLAIN_ENABLED is "1"', async () => {
    getStory.mockResolvedValue(story());
    await storyJson("1");
    expect(getStory.mock.lastCall?.[2]).toEqual({
      related: true,
      explain: true,
      summaryLengths: false,
    });
    for (const flag of [undefined, "0", "true", ""]) {
      getStory.mockClear();
      await storyJson(flag);
      expect(getStory.mock.lastCall?.[2], String(flag)).toEqual({
        related: true,
        explain: false,
        summaryLengths: false,
      });
    }
  });

  it("sends related as [] when the story has none, and keeps explain absent", async () => {
    getStory.mockResolvedValue(story());
    const body = await storyJson();
    expect(body.related).toEqual([]);
    expect("explain" in body).toBe(false);
  });

  it("passes explain and related through", async () => {
    const explain = { en: null, vi: null };
    const related = [{ id: "b".repeat(64), reason: "follow_up" }];
    getStory.mockResolvedValue(story({ explain, related }));
    const body = await storyJson("1");
    expect(body.explain).toEqual(explain);
    expect(body.related).toEqual(related);
  });
});

describe("GET /api/feed", () => {
  it('carries features.explain, true only for "1"', async () => {
    expect((await feedJson("1")).features).toEqual({
      explain: true,
      summaryLengths: false,
    });
    for (const flag of [undefined, "0", "true", ""]) {
      expect((await feedJson(flag)).features, String(flag)).toEqual({
        explain: false,
        summaryLengths: false,
      });
    }
  });
});

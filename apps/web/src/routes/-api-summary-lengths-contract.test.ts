/**
 * The wire contract of the summary lengths (ALGORITHM.md §9c): `/api/feed`
 * and `/api/story/:id` ask for the versions, and `/api/feed` says so in
 * `features.summaryLengths`, only while SUMMARY_LENGTHS_ENABLED is "1". The
 * queries themselves are pinned in src/lib/summary-lengths-queries.test.ts.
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
const withFlag = (flag?: string) => ({
  cloudflare: {
    env: {
      DB: {},
      ...(flag === undefined ? {} : { SUMMARY_LENGTHS_ENABLED: flag }),
    },
  },
});
const FLAGS_OFF = [undefined, "0", "true", ""];

beforeEach(() => {
  getStory.mockReset();
  getFeed.mockReset();
  getFeed.mockResolvedValue({ days: [] });
  getStory.mockResolvedValue({ id: ID, title: "T", category: "Models" });
});

describe("summary lengths flag", () => {
  it('asks /api/story for the versions only when the flag is "1"', async () => {
    const call = (flag?: string) =>
      get(StoryRoute)({
        request: new Request(`https://aidr.today/api/story/${ID}?lang=en`),
        params: { id: ID },
        context: withFlag(flag),
      });
    await call("1");
    expect(getStory.mock.lastCall?.[2]).toMatchObject({ summaryLengths: true });
    for (const flag of FLAGS_OFF) {
      await call(flag);
      expect(getStory.mock.lastCall?.[2], String(flag)).toMatchObject({
        summaryLengths: false,
      });
    }
  });

  it('asks /api/feed for the versions and says so only when the flag is "1"', async () => {
    const call = async (flag?: string) =>
      (
        await get(FeedRoute)({
          request: new Request("https://aidr.today/api/feed?lang=en"),
          context: withFlag(flag),
        })
      ).json() as Promise<{ features: { summaryLengths: boolean } }>;
    expect((await call("1")).features.summaryLengths).toBe(true);
    expect(getFeed.mock.lastCall?.[1]).toMatchObject({ summaryLengths: true });
    for (const flag of FLAGS_OFF) {
      expect((await call(flag)).features.summaryLengths, String(flag)).toBe(
        false
      );
      expect(getFeed.mock.lastCall?.[1], String(flag)).toMatchObject({
        summaryLengths: false,
      });
    }
  });
});

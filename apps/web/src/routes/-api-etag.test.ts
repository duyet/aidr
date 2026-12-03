/**
 * /api/story/:id and /api/week/:week send an ETag and answer a matching
 * If-None-Match with an empty 304, so the iOS client revalidates for the
 * price of a header instead of the whole body.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({ env: { DB: {} } }));
vi.mock("../../worker/notify/story-ranking.js", () => ({
  loadStoryRanking: vi.fn(),
}));
const getStory = vi.hoisted(() => vi.fn());
vi.mock("../lib/story-queries", () => ({ getStory }));
const loadWeekEdition = vi.hoisted(() => vi.fn());
vi.mock("../lib/week-open", () => ({ loadWeekEdition }));
vi.mock("../lib/week-queries", () => ({
  weekApiBody: (edition: { week: string }) => ({ week: edition.week }),
}));

import { Route as StoryRoute } from "./api/story.$id";
import { Route as WeekRoute } from "./api/week.$week";

type Get = (args: {
  request: Request;
  params: Record<string, string>;
  context: unknown;
}) => Promise<Response>;
const get = (route: unknown): Get =>
  (route as { options: { server: { handlers: { GET: Get } } } }).options.server
    .handlers.GET;

async function revalidates(
  route: unknown,
  url: string,
  params: Record<string, string>
) {
  const call = (headers: Record<string, string> = {}) =>
    get(route)({
      request: new Request(url, { headers }),
      params,
      context: {},
    });
  const first = await call();
  expect(first.status).toBe(200);
  const etag = first.headers.get("ETag");
  expect(etag).toMatch(/^W\/"[0-9a-f]{32}"$/);
  const again = await call({ "If-None-Match": etag as string });
  expect(again.status).toBe(304);
  expect(await again.text()).toBe("");
  expect(again.headers.get("Cache-Control")).toBe(
    first.headers.get("Cache-Control")
  );
  const stale = await call({ "If-None-Match": 'W/"old"' });
  expect(stale.status).toBe(200);
}

describe("conditional GET on the story and week APIs", () => {
  it("/api/story/:id", async () => {
    const id = "a".repeat(64);
    getStory.mockResolvedValue({ id, title: "T", category: "Models" });
    await revalidates(
      StoryRoute,
      `https://aidr.today/api/story/${id}?lang=en`,
      {
        id,
      }
    );
  });

  it("/api/week/:week", async () => {
    loadWeekEdition.mockResolvedValue({
      edition: { week: "2026-W41", provisional: false },
    });
    await revalidates(WeekRoute, "https://aidr.today/api/week/2026-W41", {
      week: "2026-W41",
    });
  });

  it("does not tag a 404", async () => {
    getStory.mockResolvedValue(null);
    const res = await get(StoryRoute)({
      request: new Request("https://aidr.today/api/story/abcdef12?lang=en"),
      params: { id: "abcdef12" },
      context: {},
    });
    expect(res.status).toBe(404);
    expect(res.headers.get("ETag")).toBeNull();
  });
});

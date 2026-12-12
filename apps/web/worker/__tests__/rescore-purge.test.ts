import { describe, expect, it, vi } from "vitest";

const purgeStoryHtml = vi.fn(async () => {});
vi.mock("../../src/lib/global-html-cache.js", () => ({ purgeStoryHtml }));
vi.mock("../llm/score.js", async (original) => ({
  ...(await original<typeof import("../llm/score.js")>()),
  scoreItems: vi.fn(async (_env: unknown, items: { i: number; id: string }[]) =>
    items.map(({ i, id }) => ({
      i,
      relevance: id === "off-topic" ? 0.1 : 0.9,
      importance: 6,
      quality: 6,
      category: "Models",
      tags: ["raw-tag"],
      tokens: 4,
    }))
  ),
}));
vi.mock("../topics.js", async (original) => ({
  ...(await original<typeof import("../topics.js")>()),
  normalizeTopics: vi.fn(async () => new Map()),
}));

const { rescoreItems } = await import("../rescore.js");

function anyDb() {
  const statement = {
    bind: () => statement,
    run: async () => ({ success: true }),
    all: async () => ({ results: [] }),
    first: async () => null,
  };
  return { prepare: () => statement, batch: async () => [] };
}

describe("rescoreItems", () => {
  // Defect: a rescore that rejected a settled story left its page in the R2
  // HTML cache, served for days to every colo.
  it("drops the cached pages of every story it rescored", async () => {
    const row = (id: string) => ({
      id,
      title: "t",
      summary: null,
      tags: null,
      fetched_at: 1,
      published_at: 1,
      source_id: "hn",
      points: 0,
      comments: 0,
      merged_members: "[]",
    });
    const env = { DB: anyDb() } as never;
    await rescoreItems(env, [row("off-topic"), row("kept")] as never);
    expect(purgeStoryHtml).toHaveBeenCalledWith(env, ["off-topic", "kept"]);
  });
});

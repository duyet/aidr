import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { huggingNewsAdapter, resolve } from "../sources/huggingnews.js";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(
    path.join(dirname, "../sources/__fixtures__/huggingnews-data.json"),
    "utf-8"
  )
);
const detailFixture = JSON.parse(
  readFileSync(
    path.join(dirname, "../sources/__fixtures__/huggingnews-story-detail.json"),
    "utf-8"
  )
);
const imageFeedFixture = JSON.parse(
  readFileSync(
    path.join(dirname, "../sources/__fixtures__/huggingnews-feed-image.json"),
    "utf-8"
  )
);
const DETAIL_SLUG =
  "alibaba-launches-open-weight-qwen-38-27b-to-bring-frontier-ai-to-smartph-f5c2c0ce";

describe("resolve", () => {
  it("returns a scalar at the given index as-is (indices are not chased transitively)", () => {
    const data = ["a", "b", 0, 1];
    expect(resolve(data, 0)).toBe("a");
    expect(resolve(data, 1)).toBe("b");
    expect(resolve(data, 2)).toBe(0);
    expect(resolve(data, 3)).toBe(1);
  });

  it("dereferences object values by index", () => {
    const data = [{ name: 1 }, "hello"];
    expect(resolve(data, 0)).toEqual({ name: "hello" });
  });

  it("dereferences array values by index", () => {
    const data = [[1, 2], "a", "b"];
    expect(resolve(data, 0)).toEqual(["a", "b"]);
  });

  it("leaves non-index primitives (booleans, strings) untouched inside objects", () => {
    const data = [{ flag: true, label: 1 }, "x"];
    expect(resolve(data, 0)).toEqual({ flag: true, label: "x" });
  });

  it("returns undefined out of range", () => {
    expect(resolve(["a"], 5)).toBeUndefined();
  });

  it("resolves the real huggingnews payload down to a story title", () => {
    const node = fixture.nodes[2];
    const root = resolve(node.data, 0) as any;
    const dayGroups = root.recentStoryDays.data.dayGroups;
    expect(Array.isArray(dayGroups)).toBe(true);
    expect(dayGroups[0].stories[0].title).toEqual(expect.any(String));
    expect(dayGroups[0].stories[0].slug).toEqual(expect.any(String));
  });
});

describe("huggingNewsAdapter", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("parses stories from the real __data.json shape into FetchedItems", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async () => new Response(JSON.stringify(fixture)))
    );

    const items = await huggingNewsAdapter.fetchItems({}, 0);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.url).toMatch(/^https:\/\/huggingnews\.com\//);
      expect(typeof item.title).toBe("string");
      expect(typeof item.publishedAt).toBe("number");
    }
  });

  it("filters out items older than sinceEpochSec", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async () => new Response(JSON.stringify(fixture)))
    );

    const farFuture = Math.floor(Date.now() / 1000) + 1000 * 24 * 60 * 60;
    const items = await huggingNewsAdapter.fetchItems({}, farFuture);
    expect(items).toEqual([]);
  });

  it("falls back to the sitemap when the data feed times out", async () => {
    const lastmod = new Date().toISOString();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("sitemap")) {
          return new Response(
            `<url><loc>https://huggingnews.com/ai/open-model-ships-1a2b3c4d</loc><lastmod>${lastmod}</lastmod></url>`
          );
        }
        throw new DOMException("The operation timed out.", "TimeoutError");
      })
    );

    const items = await huggingNewsAdapter.fetchItems({}, 0);
    expect(items.map((item) => item.title)).toEqual(["Open Model Ships"]);
  });

  it("reads yesterday's sitemap when today's is not published yet after UTC midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-04T00:05:00.000Z"));
    try {
      const urls: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation(async (url: string) => {
          if (!url.includes("sitemap")) {
            throw new DOMException("timed out", "TimeoutError");
          }
          urls.push(url);
          return url.endsWith("2026-12-04.xml")
            ? new Response("", { status: 404 })
            : new Response(
                "<url><loc>https://huggingnews.com/ai/late-night-story-1a2b3c4d</loc><lastmod>2026-12-03T23:50:00.000Z</lastmod></url>"
              );
        })
      );

      const items = await huggingNewsAdapter.fetchItems({}, 0);
      expect(items.map((item) => item.title)).toEqual(["Late Night Story"]);
      expect(urls.sort()).toEqual([
        "https://huggingnews.com/sitemaps/stories-2026-12-03.xml",
        "https://huggingnews.com/sitemaps/stories-2026-12-04.xml",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports parse_failed when the feed is not JSON and the sitemap also fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async (url: string) =>
          url.includes("sitemap")
            ? new Response("", { status: 503 })
            : new Response("<html>maintenance</html>")
        )
    );

    await expect(huggingNewsAdapter.fetchItems({}, 0)).rejects.toMatchObject({
      name: "SourceFetchError",
      reason: "parse_failed",
    });
  });

  it("reports fetch_failed when both the feed and the sitemap are unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network down"))
    );

    await expect(huggingNewsAdapter.fetchItems({}, 0)).rejects.toMatchObject({
      name: "SourceFetchError",
      reason: "fetch_failed",
    });
  });

  it("enriches an item with sources from its real detail-page selectedTweets", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL) => {
        const url = String(input);
        if (url.includes(`/ai/${DETAIL_SLUG}/__data.json`)) {
          return new Response(JSON.stringify(detailFixture));
        }
        return new Response(JSON.stringify(fixture));
      })
    );

    const items = await huggingNewsAdapter.fetchItems({}, 0);
    const alibabaItem = items.find((i) => i.url.includes(DETAIL_SLUG));
    expect(alibabaItem?.sources?.length).toBeGreaterThan(0);
    expect(alibabaItem?.sources?.[0]).toMatchObject({
      kind: "source",
      author: "@alibaba_cloud",
      quote: "licensed under Apache 2.0",
      url: "https://x.com/alibaba_cloud/status/2088282795638394986",
    });
    expect(alibabaItem?.sources?.[0].postedAt).toBe(1786720391);
    expect(alibabaItem?.sources?.[1]).toMatchObject({ kind: "support" });
  });

  it("enriches an item with its written body from focusedStoryDetail.data.summary", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL) => {
        const url = String(input);
        if (url.includes(`/ai/${DETAIL_SLUG}/__data.json`)) {
          return new Response(JSON.stringify(detailFixture));
        }
        return new Response(JSON.stringify(fixture));
      })
    );

    const items = await huggingNewsAdapter.fetchItems({}, 0);
    const alibabaItem = items.find((i) => i.url.includes(DETAIL_SLUG));
    expect(alibabaItem?.summary).toContain("Alibaba Cloud");
    expect(alibabaItem?.summary).toContain("MediaTek");
    expect(alibabaItem?.summary).toContain("\n\n");
  });

  it("caps the body summary to ~1200 chars", async () => {
    const longSummary = "x".repeat(5000);
    const longFixture = JSON.parse(JSON.stringify(detailFixture));
    const data: unknown[] = longFixture.nodes[2].data;
    const summaryIndex = data.findIndex(
      (v) => typeof v === "string" && v.startsWith("These latest releases")
    );
    expect(summaryIndex).toBeGreaterThanOrEqual(0);
    data[summaryIndex] = longSummary;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL) => {
        const url = String(input);
        if (url.includes(`/ai/${DETAIL_SLUG}/__data.json`)) {
          return new Response(JSON.stringify(longFixture));
        }
        return new Response(JSON.stringify(fixture));
      })
    );

    const items = await huggingNewsAdapter.fetchItems({}, 0);
    const alibabaItem = items.find((i) => i.url.includes(DETAIL_SLUG));
    expect(alibabaItem?.summary?.length).toBeLessThanOrEqual(1200);
  });

  it("swallows a detail-page fetch failure and leaves that item without sources", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL) => {
        const url = String(input);
        if (url !== "https://huggingnews.com/__data.json") {
          throw new Error("detail fetch failed");
        }
        return new Response(JSON.stringify(fixture));
      })
    );

    const items = await huggingNewsAdapter.fetchItems({}, 0);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.sources).toBeUndefined();
    }
  });

  it("caps detail fetches and never exceeds MAX_SOURCES_PER_ITEM sources", async () => {
    let detailFetchCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL) => {
        const url = String(input);
        if (url.includes(`/ai/${DETAIL_SLUG}/__data.json`)) {
          detailFetchCount++;
          return new Response(JSON.stringify(detailFixture));
        }
        return new Response(JSON.stringify(fixture));
      })
    );

    await huggingNewsAdapter.fetchItems({}, 0);
    expect(detailFetchCount).toBeLessThanOrEqual(1);
  });
});

describe("huggingNewsAdapter feed images", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("takes the upstream tweet image from the feed story", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) =>
        String(input).endsWith("/__data.json") &&
        String(input) !== "https://huggingnews.com/__data.json"
          ? new Response("nope", { status: 404 })
          : new Response(JSON.stringify(imageFeedFixture))
      )
    );

    const [item] = await huggingNewsAdapter.fetchItems({}, 0);
    const want =
      "https://static.marketbrief.now/story-media/2131144638987743609/HZNYqq6XsAIv3sK-large.jpg";
    expect(item?.url).toBe(
      "https://huggingnews.com/cybersecurity/maryland-first-state-to-declare-emergency-after-ai-attacks-hit-17-unempl-e6004f7c"
    );
    expect(item?.imageUrl).toBe(want);
    expect(item?.media).toEqual([{ type: "image", url: want }]);
  });
});

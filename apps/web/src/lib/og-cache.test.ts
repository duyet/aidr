import { afterEach, describe, expect, it, vi } from "vitest";
import { pngFromPixels } from "./__fixtures__/raster";
import { DAY_OG_HEIGHT, DAY_OG_WIDTH } from "./day-og";
import {
  cachedOgResponse,
  DAY_OG_RENDER_VERSION,
  dayOgObjectKey,
  dayOgPublicUrl,
  dayOgStaticKey,
  putDayCardObject,
  putDayCardStatic,
  validateDayCardPng,
} from "./og-cache";
import { storyOgHash, storyOgObjectKey, storyOgStaticKey } from "./story-og";
import type { FullFeedItem } from "./types";

function item(overrides: Partial<FullFeedItem> = {}): FullFeedItem {
  return {
    id: "abcdef12deadbeef",
    url: "https://publisher.example.com/story",
    title: "A useful AI story",
    title_vi: null,
    summary: "A short summary.",
    summary_vi: null,
    category: "Research",
    published_at: 1_790_268_030,
    points: 82,
    comments: 144,
    rank_score: 1,
    source_id: "fixture",
    tags: [],
    sources: [],
    llm_tokens: 0,
    source_lang: "en",
    image_url: "https://cdn.example.com/photo.png",
    ...overrides,
  };
}

function memoryBucket() {
  const objects = new Map<
    string,
    { bytes: ArrayBuffer; customMetadata: Record<string, string> }
  >();
  const bucket = {
    async get(key: string) {
      const obj = objects.get(key);
      return obj
        ? { body: obj.bytes.slice(0), customMetadata: obj.customMetadata }
        : null;
    },
    async put(
      key: string,
      bytes: ArrayBuffer,
      opts: { customMetadata: Record<string, string> }
    ) {
      objects.set(key, { bytes, customMetadata: opts.customMetadata });
    },
  };
  return { bucket: bucket as unknown as R2Bucket, objects };
}

function png(): Response {
  return new Response(new Uint8Array([1, 2, 3]), {
    headers: { "Content-Type": "image/png" },
  });
}

const request = new Request("https://aidr.today/api/og/abcdef12.png");

describe("OG card keys", () => {
  it("keeps story card keys when the day card version changes", async () => {
    const dayUrl = new URL("https://aidr.today/api/og/date/2026-10-03.png");
    const story = await storyOgObjectKey(item(), "en");
    const nextDay = dayOgObjectKey(dayUrl, `${DAY_OG_RENDER_VERSION}-next`);
    expect(nextDay).not.toBe(dayOgObjectKey(dayUrl));
    expect(await storyOgObjectKey(item(), "en")).toBe(story);
    expect(story.startsWith("og-story/")).toBe(true);
    expect(nextDay.startsWith("og-day/")).toBe(true);
  });

  it("gives an edited title a new card", async () => {
    expect(
      await storyOgObjectKey(item({ title: "A corrected AI story" }), "en")
    ).not.toBe(await storyOgObjectKey(item(), "en"));
  });

  it("gives a late Vietnamese title a new Vietnamese card only", async () => {
    const late = item({ title_vi: "Một câu chuyện AI hữu ích" });
    expect(await storyOgObjectKey(late, "vi")).not.toBe(
      await storyOgObjectKey(item(), "vi")
    );
    expect(await storyOgObjectKey(late, "en")).toBe(
      await storyOgObjectKey(item(), "en")
    );
  });

  it("gives a newly added photo a new card", async () => {
    expect(await storyOgObjectKey(item({ image_url: null }), "en")).not.toBe(
      await storyOgObjectKey(item(), "en")
    );
  });

  it("keeps the card whatever the counts are", async () => {
    expect(
      await storyOgObjectKey(item({ points: 500, comments: 900 }), "en")
    ).toBe(await storyOgObjectKey(item(), "en"));
    expect(await storyOgObjectKey(item({ points: 0, comments: 0 }), "en")).toBe(
      await storyOgObjectKey(item(), "en")
    );
  });

  it("keeps the Worker cache key apart from the static card key", async () => {
    const workerKey = await storyOgObjectKey(item(), "vi");
    const hash = workerKey.split("/")[1];
    expect(workerKey).toMatch(/^og-story\/[0-9a-f]{64}\/vi$/);
    expect(storyOgStaticKey(hash, "vi")).toBe(`og-story/${hash}/vi.png`);
    expect(storyOgStaticKey(hash, "vi")).not.toBe(workerKey);
  });
});

describe("a card drawn off the Worker", () => {
  const render = vi.fn(async () => new Response("slow"));
  const staticCard = {
    key: "og-story/h/en.png",
    cacheControl: "public, max-age=60",
  };
  const request = () =>
    new Request("https://aidr.today/api/og/abc.png?lang=en");

  it("wins over the copy the Worker drew", async () => {
    const { bucket, objects } = memoryBucket();
    const put = (key: string, text: string) =>
      objects.set(key, {
        bytes: new TextEncoder().encode(text).buffer as ArrayBuffer,
        customMetadata: {},
      });
    put("og-story/h/en", "large");
    put(staticCard.key, "small");
    const res = await cachedOgResponse(request(), undefined, render, {
      bucket,
      key: "og-story/h/en",
      staticCard,
    });
    expect(await res.text()).toBe("small");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(render).not.toHaveBeenCalled();
  });

  it("is stored under the Worker copy's key plus .png", async () => {
    const hash = await storyOgHash(item(), "en");
    expect(`${await storyOgObjectKey(item(), "en")}.png`).toBe(
      storyOgStaticKey(hash, "en")
    );
  });

  it("falls back to the stored copy when there is none", async () => {
    const { bucket, objects } = memoryBucket();
    objects.set("og-story/h/en", {
      bytes: new TextEncoder().encode("large").buffer as ArrayBuffer,
      customMetadata: {},
    });
    const res = await cachedOgResponse(request(), undefined, render, {
      bucket,
      key: "og-story/h/en",
      staticCard,
    });
    expect(await res.text()).toBe("large");
  });
});

describe("cachedOgResponse", () => {
  afterEach(() => vi.useRealTimers());

  it("serves a content-keyed card from R2 with no expiry", async () => {
    const { bucket } = memoryBucket();
    const render = vi.fn(async () => png());
    await cachedOgResponse(request, undefined, render, { bucket, key: "k" });
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 365 * 86_400_000);
    const res = await cachedOgResponse(request, undefined, render, {
      bucket,
      key: "k",
    });
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("re-renders a card that asked for a bounded lifetime", async () => {
    const { bucket } = memoryBucket();
    const render = vi.fn(async () => ({ response: png(), maxAgeSec: 60 }));
    await cachedOgResponse(request, undefined, render, { bucket, key: "k" });
    await cachedOgResponse(request, undefined, render, { bucket, key: "k" });
    expect(render).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 61_000);
    await cachedOgResponse(request, undefined, render, { bucket, key: "k" });
    expect(render).toHaveBeenCalledTimes(2);
  });
});

describe("putDayCardObject", () => {
  afterEach(() => vi.useRealTimers());

  const DAY_KEY = "og-day/v1/api/og/date/2026-10-15.png/en";
  const card = () =>
    new Response(new Uint8Array([1, 2, 3]), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=600, s-maxage=3600",
      },
    });

  it("writes the same bytes and metadata as the request path (bounded TTL)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-15T03:00:00Z"));
    const viaRequest = {
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
    } as unknown as R2Bucket;
    await cachedOgResponse(
      request,
      undefined,
      async () => ({ response: card(), maxAgeSec: 3600 }),
      { bucket: viaRequest, key: DAY_KEY }
    );
    const viaStep = {
      put: vi.fn(async () => undefined),
    } as unknown as R2Bucket;
    await putDayCardObject(viaStep, DAY_KEY, card(), 3600);
    expect(viaStep.put).toHaveBeenCalledTimes(1);
    expect(vi.mocked(viaStep.put).mock.calls[0]).toEqual(
      vi.mocked(viaRequest.put).mock.calls[0]
    );
  });

  it("writes the same bytes and metadata as the request path (no expiry)", async () => {
    const viaRequest = {
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
    } as unknown as R2Bucket;
    await cachedOgResponse(request, undefined, async () => card(), {
      bucket: viaRequest,
      key: DAY_KEY,
    });
    const viaStep = {
      put: vi.fn(async () => undefined),
    } as unknown as R2Bucket;
    await putDayCardObject(viaStep, DAY_KEY, card());
    expect(vi.mocked(viaStep.put).mock.calls[0]).toEqual(
      vi.mocked(viaRequest.put).mock.calls[0]
    );
    const options = vi.mocked(viaStep.put).mock.calls[0]?.[2] as {
      customMetadata: Record<string, string>;
    };
    expect(options.customMetadata.expiresAt).toBeUndefined();
  });
});

describe("validateDayCardPng", () => {
  const cardPng = () =>
    pngFromPixels(DAY_OG_WIDTH, DAY_OG_HEIGHT, (x, y) => [
      (x * 7 + y * 13) & 0xff,
      (x + y * 3) & 0xff,
      (x * y) & 0xff,
    ]);

  it("accepts a whole card-sized PNG", () => {
    const bytes = cardPng();
    expect(bytes.byteLength).toBeGreaterThanOrEqual(10_000);
    expect(validateDayCardPng(bytes, DAY_OG_WIDTH, DAY_OG_HEIGHT)).toBe(true);
  });

  it("rejects a PNG of the wrong dimensions", () => {
    const bytes = pngFromPixels(600, 315, (x, y) => [
      (x * 7 + y * 13) & 0xff,
      (x + y * 3) & 0xff,
      (x * y) & 0xff,
    ]);
    expect(bytes.byteLength).toBeGreaterThanOrEqual(10_000);
    expect(validateDayCardPng(bytes, DAY_OG_WIDTH, DAY_OG_HEIGHT)).toBe(false);
  });

  it("rejects a header-only render at the size floor", () => {
    const bytes = cardPng().slice(0, 33);
    expect(bytes.byteLength).toBeLessThan(2_000);
    expect(validateDayCardPng(bytes, DAY_OG_WIDTH, DAY_OG_HEIGHT)).toBe(false);
  });

  it("rejects a render truncated above the size floor, with a valid IHDR", () => {
    const whole = cardPng();
    const bytes = whole.slice(0, whole.byteLength - 12);
    expect(bytes.byteLength).toBeGreaterThanOrEqual(2_000);
    expect(validateDayCardPng(bytes, DAY_OG_WIDTH, DAY_OG_HEIGHT)).toBe(false);
  });

  it("rejects a whole-sized body whose IEND CRC is corrupted", () => {
    const bytes = cardPng();
    bytes[bytes.byteLength - 1] ^= 0xff;
    expect(validateDayCardPng(bytes, DAY_OG_WIDTH, DAY_OG_HEIGHT)).toBe(false);
  });

  it("rejects bytes that are not a PNG at all", () => {
    expect(
      validateDayCardPng(
        new Uint8Array(20_000).fill(7),
        DAY_OG_WIDTH,
        DAY_OG_HEIGHT
      )
    ).toBe(false);
  });

  it("rejects a card-sized body with a corrupted signature", () => {
    const bytes = cardPng();
    bytes[0] = 0;
    expect(validateDayCardPng(bytes, DAY_OG_WIDTH, DAY_OG_HEIGHT)).toBe(false);
  });
});

describe("static day card", () => {
  it("is keyed by date, language and tile version, outside the route's keys", () => {
    const key = dayOgStaticKey("2026-11-25", "vi", "k3f0a");
    expect(key).toBe("og-day-static/2026-11-25/vi/k3f0a.png");
    expect(key.startsWith("og-day/")).toBe(false);
    expect(dayOgPublicUrl("2026-11-25", "vi", "k3f0a")).toBe(
      "https://og.aidr.today/" + key
    );
    expect(dayOgStaticKey("2026-11-25", "vi", "k3f0b")).not.toBe(key);
  });

  it("is stored as an immutable PNG so the CDN keeps it", async () => {
    const put = vi.fn().mockResolvedValue(undefined);
    await putDayCardStatic(
      { put } as unknown as R2Bucket,
      "k",
      new Uint8Array(2)
    );
    expect(put.mock.calls[0][2].httpMetadata).toEqual({
      contentType: "image/png",
      cacheControl: "public, max-age=31536000, immutable",
    });
  });
});

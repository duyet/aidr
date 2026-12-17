import { describe, expect, it, vi } from "vitest";
import { EDGE_CACHE_STALE_S } from "./edge-cache-window";
import {
  globalHtmlCache,
  isGloballyCachedKey,
  purgeStoryHtml,
} from "./global-html-cache";
import { staticOffKey } from "./static-pages";

const HOME = "https://aidr.today/?lang=en&__v=2";

function fakeR2() {
  const objects = new Map<
    string,
    { body: string | ArrayBuffer; customMetadata: Record<string, string> }
  >();
  const bytes = (body: string | ArrayBuffer) =>
    typeof body === "string" ? new TextEncoder().encode(body).buffer : body;
  const r2 = {
    get: vi.fn(async (key: string) => {
      const o = objects.get(key);
      return o
        ? {
            customMetadata: o.customMetadata,
            arrayBuffer: async () => bytes(o.body),
            text: async () => new TextDecoder().decode(bytes(o.body)),
          }
        : null;
    }),
    put: vi.fn(
      async (
        key: string,
        body: string | ArrayBuffer,
        options?: { customMetadata?: Record<string, string> }
      ) => {
        objects.set(key, {
          body,
          customMetadata: options?.customMetadata ?? {},
        });
      }
    ),
    delete: vi.fn(async (keys: string[]) => {
      for (const key of keys) objects.delete(key);
    }),
  };
  return { r2, objects, binding: r2 as unknown as R2Bucket };
}

function entry(body = "<html>a</html>"): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "x-aidr-stored-at": "1792108800",
      "x-aidr-fresh": "300",
      "x-aidr-client-cc": "public, max-age=60, s-maxage=300",
      "cache-control": `s-maxage=${300 + EDGE_CACHE_STALE_S}`,
    },
  });
}

function htmlKeys(objects: Map<string, unknown>): string[] {
  return [...objects.keys()].filter((key) => key.startsWith("html/"));
}

describe("globalHtmlCache", () => {
  it("is off without the R2 binding or the version id", () => {
    const { binding, r2 } = fakeR2();
    expect(globalHtmlCache({})).toBeNull();
    expect(globalHtmlCache({ OG_CACHE: binding })).toBeNull();
    expect(
      globalHtmlCache({ CF_VERSION_METADATA: { id: "build-a" } })
    ).toBeNull();
    expect(r2.put).not.toHaveBeenCalled();
    expect(r2.get).not.toHaveBeenCalled();
  });

  it("does not write or read HTML when the bucket and version are present", async () => {
    const { binding, r2, objects } = fakeR2();
    const cache = globalHtmlCache({
      OG_CACHE: binding,
      CF_VERSION_METADATA: { id: "build-a" },
    });
    expect(cache).toBeNull();
    await cache?.put(new Request(HOME), entry(), 300);
    expect(await cache?.get(new Request(HOME))).toBeUndefined();
    expect(r2.put).not.toHaveBeenCalled();
    expect(r2.get).not.toHaveBeenCalled();
    expect(htmlKeys(objects)).toEqual([]);
  });

  it("does not store a settled story or a later build's copy", async () => {
    const { binding, r2, objects } = fakeR2();
    const a = globalHtmlCache({
      OG_CACHE: binding,
      CF_VERSION_METADATA: { id: "build-a" },
    });
    const b = globalHtmlCache({
      OG_CACHE: binding,
      CF_VERSION_METADATA: { id: "build-b" },
    });
    const story = new Request("https://aidr.today/74c9e10c?lang=en&__v=3");
    await a?.put(story, entry("<html>old</html>"), 3600, true);
    await b?.put(new Request(HOME), entry("<html>b</html>"), 300);
    expect(await a?.get(story)).toBeUndefined();
    expect(await b?.get(new Request(HOME))).toBeUndefined();
    expect(r2.put).not.toHaveBeenCalled();
    expect(r2.get).not.toHaveBeenCalled();
    expect(objects.size).toBe(0);
  });

  it("does not read a seeded html/ object or write over it", async () => {
    const { binding, r2, objects } = fakeR2();
    const key = `html/${encodeURIComponent(HOME)}`;
    objects.set(key, {
      body: "<html>plain</html>",
      customMetadata: {
        version: "build-a",
        expiresAt: String(Math.floor(Date.now() / 1000) + 100),
        encoding: "gzip",
      },
    });
    const cache = globalHtmlCache({
      OG_CACHE: binding,
      CF_VERSION_METADATA: { id: "build-a" },
      DB: {
        prepare: vi.fn(),
      } as unknown as D1Database,
    });
    await cache?.put(new Request(HOME), entry("<html>next</html>"), 300, true);
    expect(await cache?.get(new Request(HOME))).toBeUndefined();
    expect(r2.get).not.toHaveBeenCalled();
    expect(r2.put).not.toHaveBeenCalled();
    expect(objects.get(key)?.body).toBe("<html>plain</html>");
  });

  it("does not throw when the bucket would fail, because it never calls it", async () => {
    const { binding, r2 } = fakeR2();
    r2.get.mockRejectedValueOnce(new Error("R2 unavailable"));
    r2.put.mockRejectedValueOnce(new Error("R2 write failed"));
    const cache = globalHtmlCache({
      OG_CACHE: binding,
      CF_VERSION_METADATA: { id: "build-a" },
    });
    expect(cache).toBeNull();
    expect(r2.get).not.toHaveBeenCalled();
    expect(r2.put).not.toHaveBeenCalled();
  });
});

describe("purgeStoryHtml", () => {
  it("does not write or delete html/ keys", async () => {
    const { binding, r2, objects } = fakeR2();
    const htmlKey = `html/${encodeURIComponent("https://aidr.today/74c9e10c?lang=en&__v=3")}`;
    objects.set(htmlKey, {
      body: "<html>story</html>",
      customMetadata: {},
    });
    const id = "74c9e10cffff";
    await purgeStoryHtml({ OG_CACHE: binding }, [id]);
    expect(r2.delete).not.toHaveBeenCalled();
    expect(r2.get).not.toHaveBeenCalled();
    expect(objects.get(htmlKey)?.body).toBe("<html>story</html>");
    expect(r2.put).toHaveBeenCalledTimes(1);
    expect(r2.put).toHaveBeenCalledWith(staticOffKey(id), "");
    expect(htmlKeys(objects)).toEqual([htmlKey]);
  });
});

describe("isGloballyCachedKey", () => {
  it("admits the homepage, its blanked facets, stories and archives in one language", () => {
    for (const url of [
      HOME,
      "https://aidr.today/?lang=vi&__v=2",
      "https://aidr.today/?__l=en&__v=2",
      "https://aidr.today/?__l=vi&__v=2",
      "https://aidr.today/?lang=en&tag=&__v=2",
      "https://aidr.today/?category=&lang=en&tag=&__v=2",
      "https://aidr.today/74c9e10c?lang=en&__v=2",
      "https://aidr.today/74c9e10c?__l=vi&__v=2",
      "https://aidr.today/date/2026-12-01?lang=en&__v=2",
      "https://aidr.today/week/2026-W48?lang=vi&__v=2",
    ]) {
      expect(isGloballyCachedKey(new Request(url))).toBe(true);
    }
    for (const url of [
      "https://aidr.today/feed.xml?__l=en&__v=2",
      "https://aidr.today/about?__l=en&__v=2",
      "https://aidr.today/?lang=en&q=openai&__v=2",
      "https://aidr.today/?lang=en&tag=agents&__v=2",
      "https://aidr.today/?lang=en&tag=&tag=&__v=2",
      "https://aidr.today/?lang=en&__l=en&__v=2",
      "https://aidr.today/74c9e10c?lang=en",
      "https://aidr.today/74c9e10c?lang=en&x=1&__v=2",
    ]) {
      expect(isGloballyCachedKey(new Request(url))).toBe(false);
    }
  });

  it("admits an edition page key and does not store an HTML object for it", async () => {
    const { binding, objects, r2 } = fakeR2();
    const cache = globalHtmlCache({
      OG_CACHE: binding,
      CF_VERSION_METADATA: { id: "build-a" },
    });
    const at = (version: number) => new Request(`${HOME}&__c=${version}`);
    expect(isGloballyCachedKey(at(7))).toBe(true);

    await cache?.put(at(7), entry("<html>seven</html>"), 300);
    await cache?.put(at(8), entry("<html>eight</html>"), 300);
    expect(await cache?.get(at(7))).toBeUndefined();
    expect(await cache?.get(at(8))).toBeUndefined();
    expect(objects.size).toBe(0);
    expect(r2.put).not.toHaveBeenCalled();
    expect(r2.get).not.toHaveBeenCalled();
  });
});

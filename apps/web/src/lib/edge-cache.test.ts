import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bareLocalizedCacheLang,
  cachedLocaleResponse,
  cachedSsrResponse,
  EDGE_CACHE_HEADER,
  EDGE_CACHE_STALE_S,
  edgeCacheKey,
  hasAuthSignal,
  normalizedCacheUrl,
  sharedMaxAge,
} from "./edge-cache";
import {
  EDGE_CACHE_FRESH_MAX_S,
  EDGE_FRESH_HINT_HEADER,
} from "./edge-cache-window";
import { globalHtmlCache, purgeStoryHtml } from "./global-html-cache";
import { hasCanonicalLocaleQuery } from "./locale-url";
import {
  markStage,
  withRequestTiming,
  withServerTiming,
} from "./request-timing";
import { routeIndexability } from "./route-indexability";

const PUBLIC = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
const EXT =
  "https://aidr.today/?ref=extension&utm_source=extension&utm_medium=newtab&utm_campaign=aidr_ext&utm_content=link&lang=vi";

function get(url: string, headers: Record<string, string> = {}): Request {
  return new Request(url, { headers: { accept: "text/html", ...headers } });
}

function page(headers: Record<string, string> = {}, status = 200): Response {
  return new Response("<html></html>", {
    status,
    headers: {
      "content-type": "text/html",
      "cache-control": PUBLIC,
      ...headers,
    },
  });
}

async function settledPage(): Promise<Response> {
  return page({ [EDGE_FRESH_HINT_HEADER]: "settled" });
}

describe("normalizedCacheUrl", () => {
  it("drops tracking params and sorts the rest", () => {
    expect(normalizedCacheUrl(EXT).toString()).toBe(
      "https://aidr.today/?lang=vi"
    );
    expect(
      normalizedCacheUrl(
        "https://aidr.today/?q=b&fbclid=1&gclid=2&mc_eid=3&lang=vi&a=z"
      ).search
    ).toBe("?a=z&lang=vi&q=b");
  });

  it("keeps non-tracking params that merely look similar", () => {
    expect(
      normalizedCacheUrl("https://aidr.today/?reference=1&tag=ai").search
    ).toBe("?reference=1&tag=");
  });

  it("blanks the homepage facets so every tag shares one key", () => {
    const clean = (url: string) => normalizedCacheUrl(url).toString();
    expect(clean("https://aidr.today/?tag=agents&lang=en")).toBe(
      clean("https://aidr.today/?lang=en&tag=openai")
    );
    expect(clean("https://aidr.today/?tag=a&tag=b&lang=en")).toBe(
      "https://aidr.today/?lang=en&tag="
    );
    expect(clean("https://aidr.today/?category=Funding&lang=vi")).toBe(
      "https://aidr.today/?category=&lang=vi"
    );
    expect(clean("https://aidr.today/?q=gpt&lang=en")).toBe(
      "https://aidr.today/?lang=en&q=gpt"
    );
    expect(clean("https://aidr.today/data?tag=x")).toBe(
      "https://aidr.today/data?tag=x"
    );
  });

  it("renders the shared tag view as faceted, apart from the plain homepage", () => {
    const tag = normalizedCacheUrl("https://aidr.today/?tag=ai&lang=en");
    expect(
      routeIndexability({ pathname: "/", search: tag.searchParams }).robots
    ).toBe("noindex, follow");
    expect(edgeCacheKey(get(tag.toString()))?.url).not.toBe(
      edgeCacheKey(get("https://aidr.today/?lang=en"))?.url
    );
  });
});

describe("hasCanonicalLocaleQuery", () => {
  it("stays public with the extension tracking query", () => {
    expect(hasCanonicalLocaleQuery(new URL(EXT).search)).toBe(true);
  });
});

describe("edgeCacheKey", () => {
  it("gives tracking variants the same key as the clean URL", () => {
    const clean = edgeCacheKey(get("https://aidr.today/?lang=vi"));
    expect(clean).not.toBeNull();
    expect(edgeCacheKey(get(EXT))?.url).toBe(clean?.url);
    expect(edgeCacheKey(get("https://aidr.today/?lang=en"))?.url).not.toBe(
      clean?.url
    );
  });

  it("keys a story page by the story page code that renders it, and no other page", () => {
    const key = (url: string) =>
      new URL(edgeCacheKey(get(url))?.url ?? "").searchParams;
    expect(key("https://aidr.today/74c9e10c?lang=en")?.get("__v")).toBe(
      "4.test-render"
    );
    expect(key("https://aidr.today/?lang=en")?.get("__v")).toBe("4");
    expect(key("https://aidr.today/about?lang=en")?.get("__v")).toBe("4");
    expect(key("https://aidr.today/date/2026-10-12?lang=en")?.get("__v")).toBe(
      "4"
    );
  });

  it("keys day and week archives like story pages, not their Markdown twins", () => {
    expect(
      edgeCacheKey(get("https://aidr.today/date/2026-10-12?lang=en"))?.url
    ).toContain("/date/2026-10-12?");
    expect(
      edgeCacheKey(get("https://aidr.today/week/2026-W41?lang=vi"))?.url
    ).toContain("/week/2026-W41?");
    expect(edgeCacheKey(get("https://aidr.today/date/2026-10-12"))).toBeNull();
    expect(
      edgeCacheKey(get("https://aidr.today/date/2026-10-12.md?lang=en"))
    ).toBeNull();
    expect(
      bareLocalizedCacheLang(
        get("https://aidr.today/date/2026-10-12", { cookie: "news_lang=vi" })
      )
    ).toBe("vi");
    expect(
      bareLocalizedCacheLang(get("https://aidr.today/week/2026-W41"))
    ).toBe("vi");
  });

  it("never keys bare / (locale from cookie/Accept-Language)", () => {
    expect(edgeCacheKey(get("https://aidr.today/"))).toBeNull();
    expect(edgeCacheKey(get("https://aidr.today/?utm_source=x"))).toBeNull();
  });

  it("bypasses non-GET, non-HTML, private paths and invalid locales", () => {
    expect(edgeCacheKey(new Request(EXT, { method: "POST" }))).toBeNull();
    expect(edgeCacheKey(get(EXT, { accept: "application/json" }))).toBeNull();
    expect(edgeCacheKey(get("https://aidr.today/sign-in?lang=vi"))).toBeNull();
    expect(
      edgeCacheKey(get("https://aidr.today/subscribe?lang=vi&unsubscribe=1"))
    ).toBeNull();
    expect(edgeCacheKey(get("https://aidr.today/?lang=fr"))).toBeNull();
    expect(edgeCacheKey(get("https://aidr.today/?lang=vi&lang=en"))).toBeNull();
  });

  it("bypasses requests carrying auth", () => {
    expect(edgeCacheKey(get(EXT, { cookie: "__session=abc" }))).toBeNull();
    expect(edgeCacheKey(get(EXT, { authorization: "Bearer t" }))).toBeNull();
    expect(
      edgeCacheKey(get(EXT, { cookie: "__client_uat=1700000000" }))
    ).toBeNull();
    expect(
      edgeCacheKey(get(EXT, { cookie: "__client_uat=0; theme=dark" }))
    ).not.toBeNull();
  });

  it("keys neutral pages by the resolved locale", () => {
    const en = edgeCacheKey(
      get("https://aidr.today/about", { "accept-language": "en" })
    );
    const vi = edgeCacheKey(
      get("https://aidr.today/about?utm_source=x", { "accept-language": "vi" })
    );
    expect(en).not.toBeNull();
    expect(vi).not.toBeNull();
    expect(vi?.url).not.toBe(en?.url);
  });
});

describe("hasAuthSignal", () => {
  it("ignores unrelated cookies", () => {
    expect(hasAuthSignal(get(EXT, { cookie: "theme=dark" }))).toBe(false);
  });
});

describe("sharedMaxAge", () => {
  it("reads s-maxage from a public 200", () => {
    expect(sharedMaxAge(page())).toBe(300);
  });

  it("refuses private, no-store, set-cookie, vary * and non-200", () => {
    expect(sharedMaxAge(page({ "cache-control": "private, no-store" }))).toBe(
      0
    );
    expect(
      sharedMaxAge(page({ "cache-control": "no-store, s-maxage=300" }))
    ).toBe(0);
    expect(sharedMaxAge(page({ "set-cookie": "a=b" }))).toBe(0);
    expect(sharedMaxAge(page({ vary: "*" }))).toBe(0);
    expect(sharedMaxAge(page({}, 404))).toBe(0);
    expect(sharedMaxAge(page({}, 500))).toBe(0);
    expect(sharedMaxAge(page({ "cache-control": "public, max-age=60" }))).toBe(
      0
    );
  });
});

const store = new Map<string, Response>();
const fake = {
  match: vi.fn(async (req: Request) => store.get(req.url)?.clone()),
  put: vi.fn(async (req: Request, res: Response) => {
    store.set(req.url, res);
  }),
};

function setup() {
  vi.stubGlobal("caches", { default: fake });
  const pending: Promise<unknown>[] = [];
  return {
    ctx: { waitUntil: (p: Promise<unknown>) => void pending.push(p) },
    pending,
  };
}

function advance(seconds: number) {
  vi.setSystemTime(Date.now() + seconds * 1000);
}

function gate(body: () => Promise<Response>) {
  let release = () => {};
  const released = new Promise<void>((r) => {
    release = r;
  });
  const render = vi.fn(() => released.then(body));
  return { render, release };
}

const T0 = new Date("2026-10-16T00:00:00Z");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.mocked(console.log).mockRestore();
  store.clear();
  fake.match.mockClear();
  fake.put.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("pages that read only the locale", () => {
  const base = "https://aidr.today";
  const key = (path: string) => edgeCacheKey(get(base + path))?.url;

  it("shares one key across junk params for story, day, week and neutral pages", () => {
    for (const [clean, junk] of [
      ["/74c9e10c?lang=en", "/74c9e10c?lang=en&msclkid=X&x=1"],
      ["/date/2026-10-12?lang=vi", "/date/2026-10-12?x=2&lang=vi"],
      ["/week/2026-W41?lang=en", "/week/2026-W41?lang=en&q=abc"],
      ["/about", "/about?x=1&y=2"],
    ]) {
      expect(key(junk)).toBe(key(clean));
      expect(key(clean)).not.toBeUndefined();
    }
  });

  it("still separates languages", () => {
    expect(key("/74c9e10c?lang=en")).not.toBe(key("/74c9e10c?lang=vi"));
  });

  it("keeps the full query where the route reads its own params", () => {
    expect(key("/data?range=7d&lang=en")).not.toBe(key("/data?lang=en"));
    expect(key("/release?lang=en&x=1")).not.toBe(key("/release?lang=en"));
  });
});

describe("story 404 and canonical redirect", () => {
  const STORY = "https://aidr.today/74c9e10c?lang=en";
  const missing = () =>
    new Response("nope", {
      status: 404,
      headers: { "cache-control": "private, no-store" },
    });
  const moved = () =>
    new Response(null, {
      status: 307,
      headers: {
        "cache-control": "private, no-store",
        location: "/74c9e10c?lang=en",
      },
    });

  it("stores a 404 for 60s, keeps the client header private and never serves it stale", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(async () => missing());
    const first = await cachedSsrResponse(get(STORY + "&x=1"), ctx, render);
    await Promise.all(pending);
    expect(first.status).toBe(404);
    advance(59);
    const hit = await cachedSsrResponse(get(STORY + "&y=2"), ctx, render);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(hit.status).toBe(404);
    expect(hit.headers.get("cache-control")).toBe("private, no-store");
    expect(render).toHaveBeenCalledOnce();
    advance(2);
    const after = await cachedSsrResponse(get(STORY), ctx, render);
    expect(after.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("stores the canonical 307 for an hour with its Location", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(async () => moved());
    await cachedSsrResponse(get(STORY), ctx, render);
    await Promise.all(pending);
    advance(3599);
    const hit = await cachedSsrResponse(get(STORY + "&x=1"), ctx, render);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(hit.status).toBe(307);
    expect(hit.headers.get("location")).toBe("/74c9e10c?lang=en");
    expect(hit.headers.get("cache-control")).toBe("private, no-store");
    expect(render).toHaveBeenCalledOnce();
  });

  it("does not store a 404 that sets a cookie or a 500", async () => {
    const { ctx } = setup();
    for (const res of [
      new Response("x", { status: 404, headers: { "set-cookie": "a=b" } }),
      new Response("x", { status: 500 }),
    ]) {
      await cachedSsrResponse(get(STORY), ctx, async () => res);
    }
    expect(fake.put).not.toHaveBeenCalled();
  });
});

describe("cachedSsrResponse", () => {
  it("misses, stores without Vary, then hits for a differently-tracked URL", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(async () => page({ vary: "Cookie, Accept-Language" }));

    const first = await cachedSsrResponse(get(EXT), ctx, render);
    expect(first.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    await Promise.all(pending);
    expect(fake.put).toHaveBeenCalledOnce();
    const stored = store.values().next().value;
    expect(stored?.headers.get("vary")).toBeNull();
    expect(stored?.headers.get("cache-control")).toBe(
      `s-maxage=${300 + EDGE_CACHE_STALE_S}`
    );

    const second = await cachedSsrResponse(
      get("https://aidr.today/?lang=vi&utm_source=newsletter&fbclid=9"),
      ctx,
      render
    );
    expect(second.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(await second.text()).toBe("<html></html>");
    expect(render).toHaveBeenCalledOnce();
  });

  it("does not store private, set-cookie or non-200 responses", async () => {
    const { ctx } = setup();
    for (const res of [
      page({ "cache-control": "private, no-store" }),
      page({ "set-cookie": "a=b" }),
      page({}, 500),
    ]) {
      const out = await cachedSsrResponse(get(EXT), ctx, async () => res);
      expect(out.headers.get(EDGE_CACHE_HEADER)).toBeNull();
    }
    expect(fake.put).not.toHaveBeenCalled();
  });

  it("omits the ssr stage from a MISS that waited on nothing", async () => {
    const { ctx } = setup();
    const res = await withRequestTiming(async () =>
      withServerTiming(
        await cachedSsrResponse(get(EXT), ctx, async () => page())
      )
    );
    expect(res.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(res.headers.get("server-timing") ?? "").not.toContain("ssr;");
  });

  it("reports the ssr stage of a MISS that waited", async () => {
    const { ctx } = setup();
    const res = await withRequestTiming(async () =>
      withServerTiming(
        await cachedSsrResponse(get(EXT), ctx, async () => {
          vi.setSystemTime(Date.now() + 30);
          return page();
        })
      )
    );
    expect(res.headers.get("server-timing") ?? "").toContain("ssr;dur=30");
  });

  it("renders straight through for authed requests and bare /", async () => {
    const { ctx } = setup();
    const render = vi.fn(async () => page());
    await cachedSsrResponse(get(EXT, { cookie: "__session=x" }), ctx, render);
    await cachedSsrResponse(get("https://aidr.today/"), ctx, render);
    expect(fake.match).not.toHaveBeenCalled();
    expect(fake.put).not.toHaveBeenCalled();
  });
});

describe("stale-while-revalidate", () => {
  const v1 = () =>
    new Response("<html>v1</html>", {
      headers: { "content-type": "text/html", "cache-control": PUBLIC },
    });
  const v2 = async () =>
    new Response("<html>v2</html>", {
      headers: { "content-type": "text/html", "cache-control": PUBLIC },
    });

  async function seed(ctx: { waitUntil: (p: Promise<unknown>) => void }) {
    await cachedSsrResponse(get(EXT), ctx, async () => v1());
  }

  it("serves the stale body at once and swaps in the background render", async () => {
    const { ctx, pending } = setup();
    await seed(ctx);
    advance(301);

    const { render, release } = gate(v2);
    const stale = await cachedSsrResponse(get(EXT), ctx, render);
    expect(stale.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(stale.headers.get("server-timing")).toBe("aidr-cache;desc=STALE");
    expect(await stale.text()).toBe("<html>v1</html>");
    expect(render).toHaveBeenCalledOnce();
    expect(fake.put).toHaveBeenCalledOnce();

    release();
    await Promise.all(pending);
    expect(fake.put).toHaveBeenCalledTimes(2);
    const after = await cachedSsrResponse(get(EXT), ctx, render);
    expect(after.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(await after.text()).toBe("<html>v2</html>");
    expect(render).toHaveBeenCalledOnce();
  });

  it("renders once for concurrent stale hits on one key", async () => {
    const { ctx, pending } = setup();
    await seed(ctx);
    advance(301);
    const { render, release } = gate(v2);
    const a = await cachedSsrResponse(get(EXT), ctx, render);
    const b = await cachedSsrResponse(get(EXT), ctx, render);
    expect(a.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(b.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(render).toHaveBeenCalledOnce();
    release();
    await Promise.all(pending);
    advance(301);
    await cachedSsrResponse(get(EXT), ctx, render);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("keeps the background render's marks off the STALE response", async () => {
    const { ctx, pending } = setup();
    await seed(ctx);
    advance(301);
    const render = vi.fn(async () => {
      markStage("background");
      return v2();
    });
    const stale = await withRequestTiming(async () =>
      withServerTiming(await cachedSsrResponse(get(EXT), ctx, render))
    );
    expect(stale.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(render).toHaveBeenCalledOnce();
    const timing = stale.headers.get("server-timing") ?? "";
    expect(timing).toMatch(/^aidr-cache;desc=STALE, cache;dur=\d+, total;dur=/);
    expect(timing).not.toContain("background");
    await Promise.all(pending);
  });

  it("never renders on a fresh hit", async () => {
    const { ctx } = setup();
    await seed(ctx);
    advance(300);
    const render = vi.fn(v2);
    const hit = await cachedSsrResponse(get(EXT), ctx, render);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(render).not.toHaveBeenCalled();
  });

  it("re-renders inline past the stale window", async () => {
    const { ctx } = setup();
    await seed(ctx);
    advance(300 + EDGE_CACHE_STALE_S + 1);
    const render = vi.fn(v2);
    const out = await cachedSsrResponse(get(EXT), ctx, render);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(await out.text()).toBe("<html>v2</html>");
    expect(render).toHaveBeenCalledOnce();
  });

  it("keeps the old entry when the revalidation render is not storable", async () => {
    const { ctx, pending } = setup();
    await seed(ctx);
    advance(301);
    const render = vi.fn(async () => page({}, 500));
    await cachedSsrResponse(get(EXT), ctx, render);
    await Promise.all(pending);
    expect(fake.put).toHaveBeenCalledOnce();
    const again = await cachedSsrResponse(get(EXT), ctx, render);
    expect(again.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(await again.text()).toBe("<html>v1</html>");
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("swallows a failed revalidation and retries on the next stale hit", async () => {
    const { ctx, pending } = setup();
    await seed(ctx);
    advance(301);
    const render = vi.fn(async (): Promise<Response> => {
      throw new Error("D1 unavailable");
    });
    const first = await cachedSsrResponse(get(EXT), ctx, render);
    expect(first.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    await expect(Promise.all(pending)).resolves.toBeDefined();
    const again = await cachedSsrResponse(get(EXT), ctx, render);
    expect(again.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(await again.text()).toBe("<html>v1</html>");
    expect(render).toHaveBeenCalledTimes(2);
    await Promise.all(pending);
  });

  it("caps the fresh window at an hour whatever s-maxage the page declares", async () => {
    const { ctx, pending } = setup();
    const settled = async () =>
      page({
        "cache-control":
          "public, max-age=3600, s-maxage=86400, stale-while-revalidate=43200",
      });
    await cachedSsrResponse(get(EXT), ctx, settled);
    await Promise.all(pending);
    expect(store.values().next().value?.headers.get("cache-control")).toBe(
      "s-maxage=7200"
    );
    advance(3601);
    const render = vi.fn(settled);
    const out = await cachedSsrResponse(get(EXT), ctx, render);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(render).toHaveBeenCalledOnce();
    await Promise.all(pending);
  });

  it("serves a stale entry as HIT without a waitUntil context", async () => {
    const { ctx } = setup();
    await seed(ctx);
    advance(301);
    const render = vi.fn(v2);
    const out = await cachedSsrResponse(get(EXT), undefined, render);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(render).not.toHaveBeenCalled();
  });

  it("hands the client the render's own headers on HIT, STALE and MISS", async () => {
    const { ctx, pending } = setup();
    const render = async () =>
      page({ vary: "Cookie, Accept-Language", "x-extra": "kept" });
    const ssr = [
      await cachedSsrResponse(get(EXT), ctx, render),
      await cachedSsrResponse(get(EXT), ctx, render),
    ];
    advance(301);
    ssr.push(await cachedSsrResponse(get(EXT), ctx, render));
    await Promise.all(pending);
    expect(ssr.map((r) => r.headers.get(EDGE_CACHE_HEADER))).toEqual([
      "MISS",
      "HIT",
      "STALE",
    ]);
    for (const r of ssr) {
      expect(r.headers.get("cache-control")).toBe(PUBLIC);
      expect(r.headers.get("vary")).toBe("Cookie, Accept-Language");
      expect(r.headers.get("x-extra")).toBe("kept");
      expect(
        [...r.headers.keys()].filter((h) => h.startsWith("x-aidr-"))
      ).toEqual([EDGE_CACHE_HEADER]);
    }

    const SHARED = "public, max-age=300, s-maxage=600";
    const feed = async () =>
      new Response("<rss/>", {
        headers: {
          "cache-control": "private, no-store",
          vary: "Cookie, Accept-Language",
        },
      });
    const url = "https://aidr.today/feed.xml";
    const locale = [
      await cachedLocaleResponse(new Request(url), ctx, "vi", SHARED, feed),
      await cachedLocaleResponse(new Request(url), ctx, "vi", SHARED, feed),
    ];
    advance(601);
    locale.push(
      await cachedLocaleResponse(new Request(url), ctx, "vi", SHARED, feed)
    );
    await Promise.all(pending);
    expect(locale.map((r) => r.headers.get(EDGE_CACHE_HEADER))).toEqual([
      "MISS",
      "HIT",
      "STALE",
    ]);
    for (const r of locale) {
      expect(r.headers.get("cache-control")).toBe("private, no-store");
      expect(r.headers.get("vary")).toBe("Cookie, Accept-Language");
      expect(
        [...r.headers.keys()].filter((h) => h.startsWith("x-aidr-"))
      ).toEqual([EDGE_CACHE_HEADER]);
    }
    const storedFeed = [...store.entries()].find(([k]) =>
      k.includes("feed.xml")
    )?.[1];
    expect(storedFeed?.headers.get("cache-control")).toBe(
      `s-maxage=${600 + EDGE_CACHE_STALE_S}`
    );
  });
});

describe("renders stored for the clean URL", () => {
  const render = async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);
    const { robots } = routeIndexability({ pathname, search: searchParams });
    return page({ "x-robots-tag": robots });
  };
  const serve = {
    "https://aidr.today/": (
      url: string,
      ctx: ReturnType<typeof setup>["ctx"]
    ) => cachedLocaleResponse(get(url), ctx, "vi", PUBLIC, render),
    "https://aidr.today/?lang=vi": (
      url: string,
      ctx: ReturnType<typeof setup>["ctx"]
    ) => cachedSsrResponse(get(url), ctx, render),
    "https://aidr.today/74c9e10c?lang=en": (
      url: string,
      ctx: ReturnType<typeof setup>["ctx"]
    ) => cachedSsrResponse(get(url), ctx, render),
  };

  it("never keys a tokened link, so it renders from its own URL", () => {
    expect(
      edgeCacheKey(get("https://aidr.today/subscribe?token=x"))
    ).toBeNull();
  });

  for (const [clean, request] of Object.entries(serve)) {
    const tracked = `${clean}${clean.includes("?") ? "&" : "?"}utm_source=telegram`;

    it(`stays indexable after a tracked miss and revalidation: ${clean}`, async () => {
      const { ctx, pending } = setup();
      await request(tracked, ctx);
      await Promise.all(pending);
      const hit = await request(clean, ctx);
      expect(hit.headers.get("x-robots-tag")).toBe("index, follow");

      advance(301);
      await request(tracked, ctx);
      await Promise.all(pending);
      const revalidated = await request(clean, ctx);
      expect(revalidated.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
      expect(revalidated.headers.get("x-robots-tag")).toBe("index, follow");
    });
  }
});

describe("cachedLocaleResponse", () => {
  const SHARED = "public, max-age=300, s-maxage=600";
  const feed = (lang: string) =>
    new Response(`<rss lang="${lang}"/>`, {
      headers: {
        "cache-control": "private, no-store",
        vary: "Cookie, Accept-Language",
      },
    });

  it("keeps one copy per language and never leaks public headers to clients", async () => {
    const { ctx, pending } = setup();
    const url = "https://aidr.today/feed.xml?utm_source=x";
    const vi1 = await cachedLocaleResponse(
      new Request(url),
      ctx,
      "vi",
      SHARED,
      async () => feed("vi")
    );
    await Promise.all(pending);
    expect(vi1.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    const en = await cachedLocaleResponse(
      new Request(url),
      ctx,
      "en",
      SHARED,
      async () => feed("en")
    );
    expect(en.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    const render = vi.fn(async () => feed("vi"));
    const hit = await cachedLocaleResponse(
      new Request("https://aidr.today/feed.xml"),
      ctx,
      "vi",
      SHARED,
      render
    );
    expect(render).not.toHaveBeenCalled();
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(await hit.text()).toBe('<rss lang="vi"/>');
    expect(hit.headers.get("cache-control")).toBe("private, no-store");
    expect(hit.headers.get("vary")).toBe("Cookie, Accept-Language");
    expect(hit.headers.get("x-aidr-client-cc")).toBeNull();
  });

  it("bypasses signed-in readers", async () => {
    const { ctx } = setup();
    const render = vi.fn(async () => feed("vi"));
    await cachedLocaleResponse(
      new Request("https://aidr.today/feed.xml", {
        headers: { cookie: "__session=abc" },
      }),
      ctx,
      "vi",
      SHARED,
      render
    );
    expect(fake.put).not.toHaveBeenCalled();
  });
});

describe("settled story hint", () => {
  const STORY = "https://aidr.today/74c9e10c?lang=en";
  const settled = (headers: Record<string, string> = {}) =>
    page({ [EDGE_FRESH_HINT_HEADER]: "settled", ...headers });

  it("keeps a settled story fresh for an hour, not the 300s it declares, and hides the hint", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(async () => settled());
    const first = await cachedSsrResponse(get(STORY), ctx, render);
    await Promise.all(pending);
    expect(first.headers.get(EDGE_FRESH_HINT_HEADER)).toBeNull();
    expect(first.headers.get("cache-control")).toContain(
      `s-maxage=${EDGE_CACHE_FRESH_MAX_S},`
    );
    advance(1200);
    const hit = await cachedSsrResponse(get(STORY), ctx, render);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(hit.headers.get("cache-control")).toContain(
      `s-maxage=${EDGE_CACHE_FRESH_MAX_S - 1200},`
    );
    expect(hit.headers.get(EDGE_FRESH_HINT_HEADER)).toBeNull();
    expect(render).toHaveBeenCalledOnce();
    advance(EDGE_CACHE_FRESH_MAX_S - 1200 + 1);
    const stale = await cachedSsrResponse(get(STORY), ctx, render);
    expect(stale.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(stale.headers.get("cache-control")).toBe(PUBLIC);
  });

  it("keeps a settled day page fresh for no more than an hour", async () => {
    const { ctx, pending } = setup();
    const DAY = "https://aidr.today/date/2026-01-01?lang=en";
    const render = vi.fn(async () => settled());
    await cachedSsrResponse(get(DAY), ctx, render);
    await Promise.all(pending);
    advance(EDGE_CACHE_FRESH_MAX_S + 1);
    const later = await cachedSsrResponse(get(DAY), ctx, render);
    expect(later.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
  });

  it("never writes the hint into a stored copy, nor leaks it on a background refresh", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(async () => settled());
    await cachedSsrResponse(get(STORY), ctx, render);
    await Promise.all(pending);
    for (const [, stored] of fake.put.mock.calls) {
      expect(stored.headers.get(EDGE_FRESH_HINT_HEADER)).toBeNull();
    }
    advance(EDGE_CACHE_FRESH_MAX_S + 1);
    const stale = await cachedSsrResponse(get(STORY), ctx, render);
    await Promise.all(pending);
    expect(stale.headers.get(EDGE_FRESH_HINT_HEADER)).toBeNull();
    expect(render).toHaveBeenCalledTimes(2);
    for (const [, stored] of fake.put.mock.calls) {
      expect(stored.headers.get(EDGE_FRESH_HINT_HEADER)).toBeNull();
    }
  });

  it("does not hold a story that is still moving past 300s", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(async () => page());
    await cachedSsrResponse(get(STORY), ctx, render);
    await Promise.all(pending);
    advance(301);
    const next = await cachedSsrResponse(get(STORY), ctx, render);
    expect(next.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
  });

  it("never stores a hinted response that is private, set-cookie or not 200", async () => {
    const { ctx } = setup();
    for (const res of [
      settled({ "cache-control": "private, no-store" }),
      settled({ "set-cookie": "a=b" }),
      new Response("x", {
        status: 500,
        headers: { [EDGE_FRESH_HINT_HEADER]: "settled" },
      }),
    ]) {
      const out = await cachedSsrResponse(get(STORY), ctx, async () => res);
      expect(out.headers.get(EDGE_FRESH_HINT_HEADER)).toBeNull();
    }
    expect(fake.put).not.toHaveBeenCalled();
  });

  it("holds a bare story per language and still bypasses signed-in readers", async () => {
    const { ctx, pending } = setup();
    const bare = (lang: string) => async () =>
      settled({
        "cache-control": "private, no-store",
        vary: "Cookie, Accept-Language",
        "content-language": lang,
      });
    const url = "https://aidr.today/74c9e10c";
    await cachedLocaleResponse(
      get(url),
      ctx,
      "en",
      "public, max-age=60, s-maxage=300",
      bare("en")
    );
    await Promise.all(pending);
    advance(3000);
    const hit = await cachedLocaleResponse(
      get(url),
      ctx,
      "en",
      "public, max-age=60, s-maxage=300",
      bare("en")
    );
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(hit.headers.get("cache-control")).toBe("private, no-store");
    expect(hit.headers.get("vary")).toBe("Cookie, Accept-Language");
    expect(hit.headers.get(EDGE_FRESH_HINT_HEADER)).toBeNull();
    const render = vi.fn(bare("en"));
    fake.put.mockClear();
    await cachedLocaleResponse(
      get(url, { cookie: "__session=abc" }),
      ctx,
      "en",
      "public, max-age=60, s-maxage=300",
      render
    );
    expect(render).toHaveBeenCalledOnce();
    expect(fake.put).not.toHaveBeenCalled();
  });
});

describe("bareLocalizedCacheLang", () => {
  it("keys bare / by the reader's resolved language", () => {
    expect(bareLocalizedCacheLang(get("https://aidr.today/"))).toBe("vi");
    expect(
      bareLocalizedCacheLang(
        get("https://aidr.today/", { "accept-language": "en-US" })
      )
    ).toBe("en");
    expect(
      bareLocalizedCacheLang(get("https://aidr.today/?utm_source=x"))
    ).toBe("vi");
  });
  it("leaves canonical, signed-in, and non-HTML requests to other paths", () => {
    expect(
      bareLocalizedCacheLang(get("https://aidr.today/?lang=vi"))
    ).toBeNull();
    expect(
      bareLocalizedCacheLang(
        get("https://aidr.today/", { cookie: "__session=abc" })
      )
    ).toBeNull();
    expect(
      bareLocalizedCacheLang(
        new Request("https://aidr.today/", {
          headers: { accept: "application/json" },
        })
      )
    ).toBeNull();
  });
});

describe("global R2 tier", () => {
  const HOME = "https://aidr.today/?lang=en";
  const v1 = async () => page({ vary: "Cookie, Accept-Language" });
  const v2 = async () =>
    new Response("<html>v2</html>", {
      headers: { "content-type": "text/html", "cache-control": PUBLIC },
    });

  function kvTier() {
    const objects = new Map<
      string,
      { body: ArrayBuffer; customMetadata: Record<string, string> }
    >();
    const metadata: Record<string, string>[] = [];
    const kv = {
      get: vi.fn(async (key: string) => {
        const o = objects.get(key);
        return o
          ? {
              customMetadata: o.customMetadata,
              arrayBuffer: async () => o.body,
              text: async () => new TextDecoder().decode(o.body),
            }
          : null;
      }),
      put: vi.fn(
        async (
          key: string,
          body: ArrayBuffer | string,
          options?: { customMetadata?: Record<string, string> }
        ) => {
          const customMetadata = options?.customMetadata ?? {};
          const encoded =
            typeof body === "string"
              ? new TextEncoder().encode(body).buffer
              : body;
          objects.set(key, { body: encoded, customMetadata });
          metadata.push(customMetadata);
        }
      ),
      delete: vi.fn(async (keys: string[]) => {
        for (const key of keys) objects.delete(key);
      }),
    };
    const tier = globalHtmlCache({
      OG_CACHE: kv as unknown as R2Bucket,
      CF_VERSION_METADATA: { id: "build-a" },
    });
    return { kv, metadata, objects, tier };
  }

  function storedAt(url: string): string | null | undefined {
    return [...store.entries()]
      .find(([k]) => k.startsWith(url))?.[1]
      .headers.get("x-aidr-stored-at");
  }

  function htmlObjectKeys(objects: Map<string, unknown>): string[] {
    return [...objects.keys()].filter((key) => key.startsWith("html/"));
  }

  it("renders a cold colo and does not store the page in R2", async () => {
    const { ctx, pending } = setup();
    const { tier, kv, objects } = kvTier();
    const render = vi.fn(v1);
    const out = await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(out.headers.get("server-timing")).toBe("aidr-cache;desc=MISS");
    expect(render).toHaveBeenCalledOnce();
    expect(await out.text()).toBe("<html></html>");
    expect(out.headers.get("cache-control")).toBe(PUBLIC);
    expect(out.headers.get("vary")).toBe("Cookie, Accept-Language");
    expect(kv.put).not.toHaveBeenCalled();
    expect(kv.get).not.toHaveBeenCalled();
    expect(htmlObjectKeys(objects)).toEqual([]);

    const again = await cachedSsrResponse(get(HOME), ctx, render, tier);
    expect(again.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(render).toHaveBeenCalledOnce();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("keeps the colo copy's stored-at and does not write R2", async () => {
    const { ctx, pending } = setup();
    const { tier, kv } = kvTier();
    await cachedSsrResponse(get(HOME), ctx, v1, tier);
    await Promise.all(pending);
    const renderedAt = String(T0.getTime() / 1000);
    expect(storedAt(HOME)).toBe(renderedAt);
    advance(200);
    const hit = await cachedSsrResponse(get(HOME), ctx, vi.fn(v2), tier);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(storedAt(HOME)).toBe(renderedAt);
    expect(kv.put).not.toHaveBeenCalled();
    expect(kv.get).not.toHaveBeenCalled();
  });

  it("re-renders past the colo stale window and writes no R2 object", async () => {
    const { ctx, pending } = setup();
    const { tier, metadata, kv } = kvTier();
    await cachedSsrResponse(get(HOME), ctx, v1, tier);
    await Promise.all(pending);
    expect(metadata).toEqual([]);
    advance(300 + EDGE_CACHE_STALE_S + 1);

    const render = vi.fn(v2);
    const out = await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(await out.text()).toBe("<html>v2</html>");
    expect(render).toHaveBeenCalledOnce();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("re-renders a stale colo entry instead of reading R2", async () => {
    const { ctx, pending } = setup();
    const { tier, kv } = kvTier();
    await cachedSsrResponse(get(HOME), ctx, v1, tier);
    await Promise.all(pending);
    advance(301);
    const render = vi.fn(v2);
    const stale = await cachedSsrResponse(get(HOME), ctx, render, tier);
    expect(stale.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(await stale.text()).toBe("<html></html>");
    await Promise.all(pending);
    expect(render).toHaveBeenCalledOnce();
    const hit = await cachedSsrResponse(get(HOME), ctx, render, tier);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(await hit.text()).toBe("<html>v2</html>");
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("does not write R2 on a render or a hit", async () => {
    const { ctx, pending } = setup();
    const { tier, kv } = kvTier();
    const render = vi.fn(v2);
    await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(kv.put).not.toHaveBeenCalled();

    await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(render).toHaveBeenCalledTimes(1);
    expect(kv.put).not.toHaveBeenCalled();

    advance(301);
    await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(render).toHaveBeenCalledTimes(2);
    expect(kv.put).not.toHaveBeenCalled();

    store.clear();
    advance(10);
    const cold = await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(cold.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(render).toHaveBeenCalledTimes(3);
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("never sends a response the local cache would refuse to R2", async () => {
    const { ctx, pending } = setup();
    const { tier, kv } = kvTier();
    for (const res of [
      page({ "cache-control": "private, no-store" }),
      page({ "set-cookie": "a=b" }),
      page({}, 500),
    ]) {
      await cachedSsrResponse(get(HOME), ctx, async () => res, tier);
    }
    await cachedSsrResponse(
      get(HOME, { cookie: "__session=abc" }),
      ctx,
      v1,
      tier
    );
    await Promise.all(pending);
    expect(kv.put).not.toHaveBeenCalled();
    expect(fake.put).not.toHaveBeenCalled();
  });

  it("leaves searches and other routes out of R2", async () => {
    const { ctx, pending } = setup();
    const { tier, kv } = kvTier();
    await cachedSsrResponse(
      get("https://aidr.today/?lang=en&q=x"),
      ctx,
      v1,
      tier
    );
    await cachedSsrResponse(
      get("https://aidr.today/about?lang=en"),
      ctx,
      v1,
      tier
    );
    await cachedLocaleResponse(
      new Request("https://aidr.today/feed.xml"),
      ctx,
      "en",
      "public, max-age=300, s-maxage=600",
      async () => new Response("<rss/>"),
      tier
    );
    await Promise.all(pending);
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("caches story pages and tag views in the colo and not in R2", async () => {
    const { ctx, pending } = setup();
    const { tier, kv, objects } = kvTier();
    await cachedSsrResponse(
      get("https://aidr.today/74c9e10c?lang=en"),
      ctx,
      settledPage,
      tier
    );
    await cachedSsrResponse(
      get("https://aidr.today/?lang=en&tag=ai"),
      ctx,
      v1,
      tier
    );
    await Promise.all(pending);
    expect(kv.put).not.toHaveBeenCalled();
    expect(htmlObjectKeys(objects)).toEqual([]);
    const render = vi.fn(v2);
    const story = await cachedSsrResponse(
      get("https://aidr.today/74c9e10c?lang=en&utm_source=x"),
      ctx,
      render,
      tier
    );
    const otherTag = await cachedSsrResponse(
      get("https://aidr.today/?tag=agents&lang=en"),
      ctx,
      render,
      tier
    );
    expect(story.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(otherTag.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(render).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("renders a cold settled story instead of reading an older html/ object", async () => {
    const { ctx, pending } = setup();
    const { tier, objects, kv } = kvTier();
    const url = "https://aidr.today/74c9e10c?lang=en";
    objects.set("html/older-render", {
      body: new ArrayBuffer(0),
      customMetadata: {},
    });
    await cachedSsrResponse(get(url), ctx, settledPage, tier);
    await Promise.all(pending);
    expect(htmlObjectKeys(objects)).toEqual(["html/older-render"]);
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
    store.clear();
    const render = vi.fn(v2);
    const res = await cachedSsrResponse(get(url), ctx, render, tier);
    expect(res.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(render).toHaveBeenCalledOnce();
    expect(kv.get).not.toHaveBeenCalled();
  });

  it("does not write a story to R2, settled or not", async () => {
    const { ctx, pending } = setup();
    const { tier, metadata, kv } = kvTier();
    await cachedSsrResponse(
      get("https://aidr.today/74c9e10c?lang=en"),
      ctx,
      settledPage,
      tier
    );
    await cachedSsrResponse(
      get("https://aidr.today/74c9e10d?lang=en"),
      ctx,
      v1,
      tier
    );
    await Promise.all(pending);
    expect(metadata).toEqual([]);
    expect(kv.put).not.toHaveBeenCalled();
    expect(fake.put).toHaveBeenCalled();
  });

  it("drops a purged settled story from the colo after an hour and leaves html/ keys", async () => {
    const { ctx, pending } = setup();
    const { tier, objects, kv } = kvTier();
    const id = "74c9e10c0123";
    const htmlKey = "html/story";
    objects.set(htmlKey, { body: new ArrayBuffer(0), customMetadata: {} });
    await cachedSsrResponse(
      get("https://aidr.today/74c9e10c?lang=en"),
      ctx,
      settledPage,
      tier
    );
    await cachedLocaleResponse(
      get("https://aidr.today/74c9e10c"),
      ctx,
      "en",
      "public, max-age=60, s-maxage=300",
      settledPage,
      tier
    );
    await Promise.all(pending);
    expect(kv.put).not.toHaveBeenCalled();

    await purgeStoryHtml({ OG_CACHE: kv as unknown as R2Bucket }, [id]);
    expect(kv.delete).not.toHaveBeenCalled();
    expect(htmlObjectKeys(objects)).toEqual([htmlKey]);
    expect(kv.put.mock.calls.map(([key]) => key)).toEqual([
      "static-off/74c9e10c",
    ]);

    advance(EDGE_CACHE_FRESH_MAX_S + 1);
    const render = vi.fn(v2);
    const read = () =>
      cachedSsrResponse(
        get("https://aidr.today/74c9e10c?lang=en"),
        ctx,
        render,
        tier
      );
    const old = await read();
    expect(old.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    await Promise.all(pending);
    expect(render).toHaveBeenCalledOnce();
    const next = await read();
    expect(await next.text()).toBe("<html>v2</html>");
  });

  it("holds a tag view for 30 minutes and the plain homepage for its 300s", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(v1);
    await cachedSsrResponse(
      get("https://aidr.today/?lang=en&tag=ai"),
      ctx,
      render,
      null
    );
    await cachedSsrResponse(get(HOME), ctx, render, null);
    await Promise.all(pending);
    advance(1700);
    const tag = await cachedSsrResponse(
      get("https://aidr.today/?lang=en&tag=x"),
      ctx,
      render,
      null
    );
    const home = await cachedSsrResponse(get(HOME), ctx, render, null);
    await Promise.all(pending);
    expect(tag.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(home.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
  });

  it("shares bare / per resolved language", async () => {
    const { ctx, pending } = setup();
    const { tier, kv } = kvTier();
    const bare = async () =>
      new Response("<html>bare</html>", {
        headers: {
          "content-type": "text/html",
          "cache-control": "private, no-store",
          vary: "Cookie, Accept-Language",
        },
      });
    const serve = (render: () => Promise<Response>) =>
      cachedLocaleResponse(
        get("https://aidr.today/"),
        ctx,
        "en",
        "public, max-age=60, s-maxage=300",
        render,
        tier
      );
    await serve(bare);
    await Promise.all(pending);
    expect(kv.put).not.toHaveBeenCalled();
    expect(kv.get).not.toHaveBeenCalled();
    const render = vi.fn(bare);
    const out = await serve(render);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(out.headers.get("cache-control")).toBe("private, no-store");
    expect(render).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("keeps the colo copy when R2 reads and writes are not used", async () => {
    const { ctx, pending } = setup();
    const { tier, kv } = kvTier();
    kv.get.mockRejectedValueOnce(new Error("R2 unavailable"));
    kv.put.mockRejectedValueOnce(new Error("429 too many writes"));
    const out = await cachedSsrResponse(get(HOME), ctx, v1, tier);
    await Promise.all(pending);
    expect(out.status).toBe(200);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(kv.put).not.toHaveBeenCalled();
    expect(kv.get).not.toHaveBeenCalled();
    expect(fake.put).toHaveBeenCalledOnce();
    const hit = await cachedSsrResponse(get(HOME), ctx, v1, tier);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
  });
});

describe("content-versioned edition pages", () => {
  const HOME = "https://aidr.today/?lang=en";

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T00:00:00Z"));
    store.clear();
  });
  afterEach(() => vi.useRealTimers());

  it("renders again the moment the content version changes", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(async () => page());
    await cachedSsrResponse(get(HOME), ctx, render, null, 7);
    await Promise.all(pending);
    advance(5);
    const same = await cachedSsrResponse(get(HOME), ctx, render, null, 7);
    expect(same.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    const next = await cachedSsrResponse(get(HOME), ctx, render, null, 8);
    expect(next.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("stays a hit past the page's own lifetime while the version holds", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(async () => page());
    await cachedSsrResponse(get(HOME), ctx, render, null, 7);
    await Promise.all(pending);
    advance(899);
    const hit = await cachedSsrResponse(get(HOME), ctx, render, null, 7);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(render).toHaveBeenCalledOnce();

    const unversioned = vi.fn(async () => page());
    await cachedSsrResponse(get(HOME), ctx, unversioned);
    await Promise.all(pending);
    advance(301);
    const stale = await cachedSsrResponse(get(HOME), ctx, unversioned);
    expect(stale.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
  });

  it("versions the bare page and the feed the same way, per language", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(async () => page());
    const bare = () => get("https://aidr.today/", { cookie: "lang=vi" });
    await cachedLocaleResponse(bare(), ctx, "vi", PUBLIC, render, null, 7);
    await Promise.all(pending);
    const hit = await cachedLocaleResponse(
      bare(),
      ctx,
      "vi",
      PUBLIC,
      render,
      null,
      7
    );
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    const other = await cachedLocaleResponse(
      bare(),
      ctx,
      "en",
      PUBLIC,
      render,
      null,
      7
    );
    expect(other.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    const next = await cachedLocaleResponse(
      bare(),
      ctx,
      "vi",
      PUBLIC,
      render,
      null,
      8
    );
    expect(next.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
  });

  it("leaves a page with no content version on its old key", () => {
    expect(edgeCacheKey(get(HOME))?.url).toBe(
      edgeCacheKey(get(HOME), null)?.url
    );
    expect(edgeCacheKey(get(HOME), 7)?.url).toContain("__c=7");
  });
});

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
  EDGE_CACHE_SETTLED_FRESH_S,
  EDGE_FRESH_HINT_HEADER,
  STORY_SETTLED_FRESH_S,
} from "./edge-cache-window";
import {
  type GlobalHtmlCache,
  globalHtmlCache,
  purgeStoryHtml,
} from "./global-html-cache";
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

/** A story past its rank window, as `routes/$slug.tsx` answers it. */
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

  // Defect: one homepage render per tag. Crawlers follow every story's tag
  // links, and these were more than half of the homepage renders.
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
    // A search is not a facet; another path keeps its own values.
    expect(clean("https://aidr.today/?q=gpt&lang=en")).toBe(
      "https://aidr.today/?lang=en&q=gpt"
    );
    expect(clean("https://aidr.today/data?tag=x")).toBe(
      "https://aidr.today/data?tag=x"
    );
  });

  // Defect: the shared tag render reading as the indexable homepage, or the
  // plain homepage sharing the tag view's noindex copy.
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

  // Defect: /date and /week re-rendering on every request (they are not
  // localized paths in locale-routing, so no cache ever held them).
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

  // Defect: a render that waited on nothing still reported an `ssr` stage.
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

  // Defect: a render that did wait losing its `ssr` duration.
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

  // Defect: a stale hit blocking on the render, or the revalidation never stored.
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

  // Defect: every stale hit in an isolate re-rendering (thundering herd).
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

  // Defect: the background render writing its stage marks into the stale
  // request's Server-Timing, which then reports work it never waited on.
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

  // Defect: revalidating inside the fresh window.
  it("never renders on a fresh hit", async () => {
    const { ctx } = setup();
    await seed(ctx);
    advance(300);
    const render = vi.fn(v2);
    const hit = await cachedSsrResponse(get(EXT), ctx, render);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(render).not.toHaveBeenCalled();
  });

  // Defect: serving content of unbounded age from a dormant colo.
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

  // Defect: a transient 500 wiping a good copy.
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

  // Defect: a failed revalidation escaping waitUntil, wiping the entry, or
  // leaving its key marked in flight so no later stale hit ever retries.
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

  // Defect: a settled day archive (`s-maxage=86400`) staying fresh in the
  // Worker for a day, so Worker + CDN lifetime outlives the /assets/* chunks
  // its HTML names (issue #702).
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

  // Defect: no waitUntil means no background work; serve as a hit, no render.
  it("serves a stale entry as HIT without a waitUntil context", async () => {
    const { ctx } = setup();
    await seed(ctx);
    advance(301);
    const render = vi.fn(v2);
    const out = await cachedSsrResponse(get(EXT), undefined, render);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(render).not.toHaveBeenCalled();
  });

  // Defect: the CDN caching a page for the Worker's stale window, or seeing internal headers.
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

// Defect (#1267): a tracked click rendered a noindex page that was stored for
// the clean URL.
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
    // Downstream caches still see the per-reader policy.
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

  it("keeps a settled story fresh for hours, not the 300s it declares, and hides the hint", async () => {
    const { ctx, pending } = setup();
    const render = vi.fn(async () => settled());
    const first = await cachedSsrResponse(get(STORY), ctx, render);
    await Promise.all(pending);
    expect(first.headers.get(EDGE_FRESH_HINT_HEADER)).toBeNull();
    advance(STORY_SETTLED_FRESH_S - 1);
    const hit = await cachedSsrResponse(get(STORY), ctx, render);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(hit.headers.get(EDGE_FRESH_HINT_HEADER)).toBeNull();
    expect(render).toHaveBeenCalledOnce();
    advance(2);
    const stale = await cachedSsrResponse(get(STORY), ctx, render);
    expect(stale.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
  });

  // Defect: a past day page held for the story window, so a story rejected
  // after its day settled stayed listed for a week instead of 36h.
  it("keeps a settled day page to the shorter settled window", async () => {
    const { ctx, pending } = setup();
    const DAY = "https://aidr.today/date/2026-01-01?lang=en";
    const render = vi.fn(async () => settled());
    await cachedSsrResponse(get(DAY), ctx, render);
    await Promise.all(pending);
    advance(EDGE_CACHE_SETTLED_FRESH_S + 1);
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
    advance(STORY_SETTLED_FRESH_S + 1);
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
          body: ArrayBuffer,
          options: { customMetadata: Record<string, string> }
        ) => {
          objects.set(key, { body, customMetadata: options.customMetadata });
          metadata.push(options.customMetadata);
        }
      ),
      delete: vi.fn(async (keys: string[]) => {
        for (const key of keys) objects.delete(key);
      }),
    };
    const tier = globalHtmlCache({
      OG_CACHE: kv as unknown as R2Bucket,
      CF_VERSION_METADATA: { id: "build-a" },
    }) as GlobalHtmlCache;
    return { kv, metadata, objects, tier };
  }

  /** Render once on "another colo": R2 and the local cache both hold it. */
  async function renderElsewhere(
    tier: GlobalHtmlCache,
    ctx: { waitUntil: (p: Promise<unknown>) => void },
    pending: Promise<unknown>[],
    render: () => Promise<Response> = v1
  ) {
    await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    store.clear();
  }

  function storedAt(url: string): string | null | undefined {
    return [...store.entries()]
      .find(([k]) => k.startsWith(url))?.[1]
      .headers.get("x-aidr-stored-at");
  }

  // Defect: a cold colo rendering (1.2 s) while another colo's copy sits in
  // R2, or the copy reaching the client with the Worker's internal headers.
  it("serves a cold colo from R2 without rendering and keeps it locally", async () => {
    const { ctx, pending } = setup();
    const { tier } = kvTier();
    await renderElsewhere(tier, ctx, pending);
    advance(120);

    const render = vi.fn(v2);
    const out = await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("R2");
    expect(out.headers.get("server-timing")).toBe("aidr-cache;desc=R2");
    expect(render).not.toHaveBeenCalled();
    expect(await out.text()).toBe("<html></html>");
    expect(out.headers.get("cache-control")).toBe(PUBLIC);
    expect(out.headers.get("vary")).toBe("Cookie, Accept-Language");
    expect(out.headers.get("content-type")).toBe("text/html");
    expect(
      [...out.headers.keys()].filter((h) => h.startsWith("x-aidr-"))
    ).toEqual([EDGE_CACHE_HEADER]);
    expect(console.log).toHaveBeenLastCalledWith({
      event: "html-cache",
      state: "R2",
      path: "/",
      lang: "en",
      age: 120,
      global: true,
    });

    const again = await cachedSsrResponse(get(HOME), ctx, render, tier);
    expect(again.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(render).not.toHaveBeenCalled();
  });

  // Defect: restamping a R2 copy on arrival, so each colo it reaches restarts
  // its fresh and stale windows and the HTML outlives its build's chunks.
  it("keeps the copy's original stored-at in the local cache", async () => {
    const { ctx, pending } = setup();
    const { tier } = kvTier();
    await renderElsewhere(tier, ctx, pending);
    const renderedAt = String(T0.getTime() / 1000);
    advance(200);
    await cachedSsrResponse(get(HOME), ctx, vi.fn(v2), tier);
    await Promise.all(pending);
    expect(storedAt(HOME)).toBe(renderedAt);

    advance(101);
    const render = vi.fn(v2);
    const later = await cachedSsrResponse(get(HOME), ctx, render, tier);
    expect(later.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    await Promise.all(pending);
  });

  // Defect: a dormant R2 copy served past the Worker's stale window, or one
  // R2 keeps longer than the local cache would.
  it("renders over a R2 copy past the stale window and stamps an expiry of fresh + stale", async () => {
    const { ctx, pending } = setup();
    const { tier, metadata } = kvTier();
    await renderElsewhere(tier, ctx, pending);
    expect(metadata).toEqual([
      {
        version: "build-a",
        expiresAt: String(
          Math.floor(Date.now() / 1000) + 300 + EDGE_CACHE_STALE_S
        ),
        encoding: "gzip",
      },
    ]);
    advance(300 + EDGE_CACHE_STALE_S + 1);

    const render = vi.fn(v2);
    const out = await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(await out.text()).toBe("<html>v2</html>");
    expect(render).toHaveBeenCalledOnce();
  });

  // Defect: a stale colo rendering although another colo already refreshed
  // R2, so every colo renders once per window anyway.
  it("refreshes a stale local entry from a fresh R2 copy without rendering", async () => {
    const { ctx, pending } = setup();
    const { tier } = kvTier();
    await cachedSsrResponse(get(HOME), ctx, v1, tier);
    await Promise.all(pending);
    const oldColo = new Map(store);
    store.clear();

    advance(610);
    await cachedSsrResponse(get(HOME), ctx, v2, tier);
    await Promise.all(pending);
    for (const [k, v] of oldColo) store.set(k, v);

    advance(90);
    const render = vi.fn(v2);
    const stale = await cachedSsrResponse(get(HOME), ctx, render, tier);
    expect(stale.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(await stale.text()).toBe("<html></html>");
    await Promise.all(pending);
    expect(render).not.toHaveBeenCalled();
    const hit = await cachedSsrResponse(get(HOME), ctx, render, tier);
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(await hit.text()).toBe("<html>v2</html>");
  });

  // Defect: a render that leaves R2 holding a stale copy (the old write
  // interval was longer than the homepage's fresh window), so every other
  // colo renders again; or a write on a hit.
  it("refreshes R2 on every storable render and never on a hit", async () => {
    const { ctx, pending } = setup();
    const { tier, kv } = kvTier();
    const render = vi.fn(v2);
    await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(kv.put).toHaveBeenCalledTimes(1);

    await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(render).toHaveBeenCalledTimes(1);
    expect(kv.put).toHaveBeenCalledTimes(1);

    advance(301);
    await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(render).toHaveBeenCalledTimes(2);
    expect(kv.put).toHaveBeenCalledTimes(2);

    // Another colo with an old local copy now finds R2 fresh: no render.
    store.clear();
    advance(10);
    const cold = await cachedSsrResponse(get(HOME), ctx, render, tier);
    await Promise.all(pending);
    expect(cold.headers.get(EDGE_CACHE_HEADER)).toBe("R2");
    expect(render).toHaveBeenCalledTimes(2);
  });

  // Defect: a response the local cache refuses (private, Set-Cookie, an
  // error, a signed-in view) still reaching every colo through R2.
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

  // Defect: searches and the feed reading or writing R2, whose key counts no
  // fresh window can bound.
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

  // Defect: crawlers walking stories and tag links, each a render on every
  // colo they reach (story MISS share 92% in 2 days of logs to 2026-12-10).
  it("shares story pages and every tag view of the homepage through R2", async () => {
    const { ctx, pending } = setup();
    const { tier, kv } = kvTier();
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
    expect(kv.put).toHaveBeenCalledTimes(2);
    store.clear();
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
    await Promise.all(pending);
    expect(story.headers.get(EDGE_CACHE_HEADER)).toBe("R2");
    expect(otherTag.headers.get(EDGE_CACHE_HEADER)).toBe("R2");
    expect(render).not.toHaveBeenCalled();
  });

  // Defect: a moving story's copy written to R2, where crawlers spread over
  // colos almost never read it back inside its 10 minutes (about 250K class A
  // writes a month for under 1M CPU-ms); or a settled copy not marked so and
  // dropped at the next deploy.
  it("writes a story to R2 only once settled, and marks it settled", async () => {
    const { ctx, pending } = setup();
    const { tier, metadata } = kvTier();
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
    expect(metadata.map((m) => m.settled)).toEqual(["1"]);
    expect(Number(metadata[0]?.expiresAt)).toBe(
      Math.floor(Date.now() / 1000) + STORY_SETTLED_FRESH_S + EDGE_CACHE_STALE_S
    );
  });

  // Defect: a rejected or unmerged story served from a colo's own copy for
  // the whole 36h settled window. A colo holds a shared key at most an hour,
  // then asks R2, so a purge reaches every colo within that hour.
  it("keeps a settled story an hour per colo and re-renders it after a purge", async () => {
    const { ctx, pending } = setup();
    const { tier, objects, kv } = kvTier();
    const STORY = "https://aidr.today/74c9e10c0123?lang=en";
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
    expect(objects.size).toBe(2);

    // Past the colo's hour: STALE, refreshed from R2 without a render.
    advance(3601);
    const render = vi.fn(v2);
    const stale = await cachedSsrResponse(
      get("https://aidr.today/74c9e10c?lang=en"),
      ctx,
      render,
      tier
    );
    await Promise.all(pending);
    expect(stale.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(render).not.toHaveBeenCalled();
    const hit = await cachedSsrResponse(
      get("https://aidr.today/74c9e10c?lang=en"),
      ctx,
      render,
      tier
    );
    expect(hit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");

    // Purged (bare and ?lang= keys alike): the next refresh renders.
    await purgeStoryHtml({ OG_CACHE: kv as unknown as R2Bucket }, [
      STORY.slice(19, 31),
    ]);
    expect(objects.size).toBe(0);
    advance(3601);
    await cachedSsrResponse(
      get("https://aidr.today/74c9e10c?lang=en"),
      ctx,
      render,
      tier
    );
    await Promise.all(pending);
    expect(render).toHaveBeenCalledOnce();
  });

  // Defect: a tag view rendered every 5 minutes like the live homepage,
  // although crawlers are most of its readers.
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

  // Defect: bare / (private to clients, keyed by resolved language) left off
  // R2, so most cold-colo readers still render.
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
    expect(kv.put).toHaveBeenCalledOnce();
    store.clear();
    const render = vi.fn(bare);
    const out = await serve(render);
    await Promise.all(pending);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("R2");
    expect(out.headers.get("cache-control")).toBe("private, no-store");
    expect(render).not.toHaveBeenCalled();
  });

  // Defect: a R2 outage failing or slowing the page into an error.
  it("renders through a failed R2 read and keeps the local copy on a failed write", async () => {
    const { ctx, pending } = setup();
    const { tier, kv } = kvTier();
    kv.get.mockRejectedValueOnce(new Error("R2 unavailable"));
    kv.put.mockRejectedValueOnce(new Error("429 too many writes"));
    const out = await cachedSsrResponse(get(HOME), ctx, v1, tier);
    await Promise.all(pending);
    expect(out.status).toBe(200);
    expect(out.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(kv.put).toHaveBeenCalledOnce();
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

  // The reader-facing rule: a publish shows at once, whatever is cached.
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

  // The cost rule: with no content change there is nothing to render. The
  // homepage declares 300s, after which every colo used to render again.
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

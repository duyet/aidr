import { afterEach, describe, expect, it, vi } from "vitest";
import { handleClerkProxy } from "../../worker/clerk-proxy.js";
import {
  canonicalRoutePath,
  INDEXABLE_ROBOTS,
  NOINDEX_FOLLOW_ROBOTS,
  NOINDEX_NOFOLLOW_ROBOTS,
  PRIVATE_CACHE_CONTROL,
  routeIndexability,
  withRouteIndexabilityHeaders,
} from "./route-indexability";
import {
  articleHead,
  type HeadMeta,
  notFoundHead,
  routeRobotsMeta,
} from "./seo";
import { SITE_URL } from "./site";

function metaContent(tags: HeadMeta[], key: string): string | undefined {
  const hit = tags.find(
    (tag) =>
      ("name" in tag && tag.name === key) ||
      ("property" in tag && tag.property === key) ||
      (key === "title" && "title" in tag)
  );
  return hit && "content" in hit
    ? hit.content
    : hit && "title" in hit
      ? hit.title
      : undefined;
}

function policyForUrl(path: string, method = "GET") {
  const url = new URL(path, SITE_URL);
  return routeIndexability({
    pathname: url.pathname,
    search: url.searchParams,
    method,
  });
}

describe("routeIndexability", () => {
  it("keeps public base pages, stories, and allowlisted APIs indexable", () => {
    for (const pathname of [
      "/",
      "/abcdef12",
      "/date/2026-10-02",
      "/papers/2026-12-14",
      "/papers/p/2612.11844",
      "/models/hf/qwen/qwen4-35b-a3b",
      "/models/openrouter/openai/gpt-6.3-astra",
      "/models/benchmarks/gpqa_diamond",
      "/about",
      "/data",
      "/subscribe",
    ]) {
      expect(routeIndexability({ pathname })).toMatchObject({
        kind: "public",
        robots: INDEXABLE_ROBOTS,
      });
    }

    for (const pathname of [
      "/api/public",
      "/api/feed",
      "/api/feed/freshness",
      "/api/extension",
      "/api/health",
      "/api/system",
      "/api/system/overview",
      "/api/og/abcdef12",
      "/api/og/date/2026-10-03.png",
      "/api/story/abcdef12",
      "/api/story/abcdef12.md",
      `/api/thumb/${"ab".repeat(32)}`,
      "/api/paper-thumb/2612.11463",
    ]) {
      expect(routeIndexability({ pathname })).toMatchObject({
        kind: "api",
        robots: NOINDEX_FOLLOW_ROBOTS,
      });
    }
  });

  it("lets crawlers follow a thin model page without indexing it", async () => {
    const pathname = "/models/hf/lab/solo";
    expect(routeIndexability({ pathname, thin: true }).robots).toBe(
      NOINDEX_FOLLOW_ROBOTS
    );

    const request = new Request(`${SITE_URL}${pathname}?lang=en`);
    const html = { "Content-Type": "text/html" };
    const thin = await withRouteIndexabilityHeaders(
      request,
      new Response("x", {
        headers: { ...html, "X-Robots-Tag": NOINDEX_FOLLOW_ROBOTS },
      })
    );
    const full = await withRouteIndexabilityHeaders(
      request,
      new Response("x", { headers: html })
    );
    expect(thin.headers.get("X-Robots-Tag")).toBe(NOINDEX_FOLLOW_ROBOTS);
    expect(full.headers.get("X-Robots-Tag")).toBe(INDEXABLE_ROBOTS);
  });

  it.each([
    ["an extra segment", `/api/thumb/${"ab".repeat(32)}/extra`],
    ["a file extension", `/api/thumb/${"ab".repeat(32)}.png`],
    ["63 hex characters", `/api/thumb/${"a".repeat(63)}`],
    ["65 hex characters", `/api/thumb/${"a".repeat(65)}`],
    ["a version prefix", `/api/thumb/v1/${"ab".repeat(32)}`],
  ])("keeps a thumb path with %s private", (_label, pathname) => {
    expect(routeIndexability({ pathname })).toMatchObject({
      kind: "private",
      cacheControl: PRIVATE_CACHE_CONTROL,
    });
  });

  it.each([
    ["an extra segment", "/api/paper-thumb/2612.11463/extra"],
    ["a file extension", "/api/paper-thumb/2612.11463.png"],
    ["a story id", `/api/paper-thumb/${"ab".repeat(32)}`],
    ["a path trick", "/api/paper-thumb/../admin"],
  ])("keeps a paper thumb path with %s private", (_label, pathname) => {
    expect(routeIndexability({ pathname })).toMatchObject({
      kind: "private",
      cacheControl: PRIVATE_CACHE_CONTROL,
    });
  });

  it("keeps mail and its inbox private so they are never cached or indexed", () => {
    for (const path of ["/mail", "/mail/inbox", "/mail/inbox/"]) {
      const policy = routeIndexability({ pathname: path });
      expect(policy.robots).toBe("noindex, nofollow");
      expect(policy.cacheControl).toBe("private, no-store");
    }
  });

  it("keeps the account page private so it is never cached or indexed", () => {
    for (const path of ["/account", "/account/"]) {
      const policy = routeIndexability({ pathname: path });
      expect(policy.robots).toBe("noindex, nofollow");
      expect(policy.cacheControl).toBe("private, no-store");
    }
  });

  it("lets a Clerk script pinned to an exact version carry its own cache headers", () => {
    const pathname = "/__clerk/npm/@clerk/ui@1.47.2/dist/ui.browser.js";
    const policy = routeIndexability({ pathname, status: 200 });
    expect(policy).toMatchObject({
      kind: "private",
      robots: NOINDEX_NOFOLLOW_ROBOTS,
    });
    expect(policy.cacheControl).toBeUndefined();
    expect(routeIndexability({ pathname, status: 404 }).cacheControl).toBe(
      PRIVATE_CACHE_CONTROL
    );
    expect(routeIndexability({ pathname, method: "POST" }).cacheControl).toBe(
      PRIVATE_CACHE_CONTROL
    );
    expect(
      routeIndexability({
        pathname: "/__clerk/npm/@clerk/ui@1/dist/ui.browser.js",
      }).cacheControl
    ).toBe(PRIVATE_CACHE_CONTROL);
  });

  it("defaults unknown API routes to private and uncached", () => {
    for (const pathname of [
      "/api/not-allowlisted",
      "/api/feed/freshness/child",
      "/api/subscribe",
      "/__clerk/v1/client",
    ]) {
      expect(routeIndexability({ pathname })).toMatchObject({
        kind: "private",
        robots: NOINDEX_NOFOLLOW_ROBOTS,
        cacheControl: PRIVATE_CACHE_CONTROL,
      });
    }
  });

  it.each(["q", "search", "filter", "utm_source"])(
    "makes unknown query-bearing public HTML noindex, follow: ?%s",
    (param) => {
      expect(
        routeIndexability({
          pathname: "/about",
          search: new URLSearchParams([[param, "value"]]),
        })
      ).toMatchObject({
        kind: "faceted",
        robots: NOINDEX_FOLLOW_ROBOTS,
      });
    }
  );

  it.each([
    "token",
    "access_token",
    "api_key",
    "client_secret",
    "settings",
    "preview",
    "secret",
  ])(
    "treats sensitive query presence as private even when blank: %s",
    (param) => {
      expect(
        routeIndexability({
          pathname: "/",
          search: new URLSearchParams([[param, "   "]]),
        })
      ).toMatchObject({
        kind: "private",
        robots: NOINDEX_NOFOLLOW_ROBOTS,
        cacheControl: PRIVATE_CACHE_CONTROL,
      });
    }
  );

  it("keeps one explicit locale query indexable and rejects locale variants", () => {
    expect(
      routeIndexability({
        pathname: "/mcp",
        search: new URLSearchParams([["lang", "vi"]]),
      })
    ).toMatchObject({ kind: "public", robots: INDEXABLE_ROBOTS });
    expect(
      routeIndexability({
        pathname: "/mcp",
        search: new URLSearchParams([
          ["lang", "vi"],
          ["q", "agents"],
        ]),
      })
    ).toMatchObject({ kind: "faceted", robots: NOINDEX_FOLLOW_ROBOTS });
    for (const search of [
      new URLSearchParams([["locale", "en"]]),
      new URLSearchParams([["lang", "fr"]]),
      new URLSearchParams([
        ["lang", "en"],
        ["lang", "vi"],
      ]),
    ]) {
      expect(routeIndexability({ pathname: "/mcp", search })).toMatchObject({
        kind: "private",
        cacheControl: PRIVATE_CACHE_CONTROL,
      });
    }
  });

  it("allows an explicitly localized subscribe preview to use its API policy", () => {
    expect(
      routeIndexability({
        pathname: "/api/subscribe/preview",
        search: new URLSearchParams([["lang", "en"]]),
      })
    ).toMatchObject({ kind: "api", robots: NOINDEX_FOLLOW_ROBOTS });
    expect(
      routeIndexability({ pathname: "/api/subscribe/preview" })
    ).toMatchObject({ kind: "private" });
  });

  it("makes non-sensitive blank queries noindex without treating them as tokens", () => {
    expect(
      routeIndexability({
        pathname: "/subscribe",
        search: new URLSearchParams([["tab", ""]]),
      })
    ).toMatchObject({ kind: "faceted", robots: NOINDEX_FOLLOW_ROBOTS });
  });

  it("uses the same data-tab parser for whitespace, case, and aliases", () => {
    for (const value of [" admin ", "ADMIN"]) {
      const search = new URLSearchParams([["tab", value]]);
      expect(routeIndexability({ pathname: "/data", search })).toMatchObject({
        kind: "private",
        robots: NOINDEX_NOFOLLOW_ROBOTS,
      });
    }
  });

  it("fails closed for repeated or conflicting data tabs", () => {
    for (const query of [
      "tab=admin&tab=overview",
      "tab=overview&tab=admin",
      "tab=admin&tab=admin",
    ]) {
      expect(
        routeIndexability({
          pathname: "/data",
          search: new URLSearchParams(query),
        })
      ).toMatchObject({ kind: "faceted", robots: NOINDEX_FOLLOW_ROBOTS });
    }
  });

  it.each([
    ["/%73ign-in/account", "private"],
    ["/%61pi/%61dmin/items", "private"],
    ["/%73ubscribe", "public"],
    ["/api/%73ubscribe/preview", "private"],
    ["/api/%6dcp", "private"],
    ["/%61bcdef12", "public"],
  ] as const)("classifies encoded path alias %s", (path, kind) => {
    expect(policyForUrl(path).kind).toBe(kind);
  });

  it("classifies encoded subscribe settings as private", () => {
    expect(
      policyForUrl("/%73ubscribe?settings=subscriber-token")
    ).toMatchObject({
      kind: "private",
      robots: NOINDEX_NOFOLLOW_ROBOTS,
    });
  });

  it("rejects encoded separators and duplicate path separators", () => {
    expect(canonicalRoutePath("/%61bout")).toBe("/about");
    expect(canonicalRoutePath("/%73ign%2Fin")).toBeNull();
    expect(canonicalRoutePath("/about//alias")).toBeNull();
    expect(policyForUrl("/%73ign%2Fin")).toMatchObject({
      kind: "private",
      cacheControl: PRIVATE_CACHE_CONTROL,
    });
  });

  it("keeps the model compare view and faceted boards out of the index", () => {
    expect(routeIndexability({ pathname: "/models/compare" }).robots).toBe(
      NOINDEX_FOLLOW_ROBOTS
    );
    expect(
      routeIndexability({
        pathname: "/models/benchmarks/gpqa_diamond",
        search: { lang: "en", source: "epoch" },
      }).robots
    ).toBe(NOINDEX_FOLLOW_ROBOTS);
    expect(
      routeIndexability({ pathname: "/models/hf/qwen", status: 404 }).robots
    ).toBe(NOINDEX_FOLLOW_ROBOTS);
  });

  it("keeps unknown HTML routes noindex and uncached", () => {
    expect(routeIndexability({ pathname: "/missing-page" })).toMatchObject({
      kind: "not-found",
      robots: NOINDEX_FOLLOW_ROBOTS,
      cacheControl: PRIVATE_CACHE_CONTROL,
    });
  });

  it("does not force no-store on the unlisted submit document", () => {
    expect(routeIndexability({ pathname: "/contribute/new" })).toMatchObject({
      kind: "public",
      robots: NOINDEX_FOLLOW_ROBOTS,
    });
    expect(
      routeIndexability({ pathname: "/contribute/new" }).cacheControl
    ).toBeUndefined();
    expect(
      routeIndexability({
        pathname: "/contribute/new",
        search: new URLSearchParams([["lang", "en"]]),
      }).cacheControl
    ).toBeUndefined();
    expect(
      routeIndexability({
        pathname: "/contribute/new",
        search: new URLSearchParams([["token", "secret"]]),
      })
    ).toMatchObject({
      kind: "private",
      cacheControl: PRIVATE_CACHE_CONTROL,
    });
  });
});

describe("/api/mcp indexability (#227)", () => {
  it("is noindex, nofollow, private for every method", () => {
    for (const method of ["GET", "HEAD", "POST"]) {
      const policy = routeIndexability({
        pathname: "/api/mcp",
        search: new URLSearchParams(),
        method,
        status: 200,
      });
      expect(policy.robots).toBe(NOINDEX_NOFOLLOW_ROBOTS);
      expect(policy.cacheControl).toBe(PRIVATE_CACHE_CONTROL);
    }
  });

  it("is noindex, nofollow even with a locale query", () => {
    const policy = policyForUrl("/api/mcp?lang=en");
    expect(policy.robots).toBe(NOINDEX_NOFOLLOW_ROBOTS);
  });

  it("stays noindex on the real response headers", async () => {
    const response = await withRouteIndexabilityHeaders(
      new Request(`${SITE_URL}/api/mcp`, { method: "POST" }),
      Response.json({ jsonrpc: "2.0", id: 1, result: { tools: [] } })
    );
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(response.headers.get("Cache-Control")).toBe(PRIVATE_CACHE_CONTROL);
  });
});

describe("story response indexability", () => {
  const item = {
    id: "abcdef12deadbeef",
    title: "Published story",
    source_lang: "en" as const,
    summary: "A published story summary.",
    image_url: null,
    category: "Research",
  };
  const canonical = `${SITE_URL}/abcdef12?lang=vi`;

  async function responseForStory(
    path: string,
    status: number,
    head: ReturnType<typeof articleHead> | ReturnType<typeof notFoundHead>
  ) {
    const response = await withRouteIndexabilityHeaders(
      new Request(`${SITE_URL}${path}`),
      new Response(status === 200 ? "story" : "missing", {
        status,
        headers: { "Cache-Control": "public, max-age=300" },
      })
    );
    return {
      head,
      response,
      meta: [...head.meta, routeRobotsMeta({ pathname: path, status })],
    };
  }

  it("keeps a valid story indexable, cached, and canonical", async () => {
    const { head, response, meta } = await responseForStory(
      "/abcdef12",
      200,
      articleHead(item)
    );

    expect(response.status).toBe(200);
    expect(metaContent(meta, "robots")).toBe(INDEXABLE_ROBOTS);
    expect(response.headers.get("X-Robots-Tag")).toBe(INDEXABLE_ROBOTS);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(head.links).toContainEqual({ rel: "canonical", href: canonical });
  });

  it.each(["missing", "unpublished"])(
    "makes a %s story response 404, noindex, and uncached",
    async (state) => {
      const title =
        state === "unpublished" ? "Unpublished story" : "Page not found";
      const { head, response, meta } = await responseForStory(
        "/abcdef12",
        404,
        notFoundHead(`${title} | AI;DR`)
      );

      expect(response.status).toBe(404);
      expect(metaContent(meta, "robots")).toBe(NOINDEX_FOLLOW_ROBOTS);
      expect(response.headers.get("X-Robots-Tag")).toBe(NOINDEX_FOLLOW_ROBOTS);
      expect(response.headers.get("Cache-Control")).toBe(PRIVATE_CACHE_CONTROL);
      expect(head.links.some((link) => link.rel === "canonical")).toBe(false);
    }
  );

  it("overrides a public policy on a final server error", async () => {
    const response = await withRouteIndexabilityHeaders(
      new Request(`${SITE_URL}/about`),
      new Response("down", {
        status: 503,
        headers: { "Cache-Control": "public, max-age=300" },
      })
    );
    const meta = routeRobotsMeta({ pathname: "/about", status: 503 });

    expect(response.status).toBe(503);
    expect(meta).toEqual({ name: "robots", content: NOINDEX_FOLLOW_ROBOTS });
    expect(response.headers.get("X-Robots-Tag")).toBe(NOINDEX_FOLLOW_ROBOTS);
    expect(response.headers.get("Cache-Control")).toBe(PRIVATE_CACHE_CONTROL);
  });
});

describe("withRouteIndexabilityHeaders", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mirrors indexability without downgrading a public cache", async () => {
    const response = await withRouteIndexabilityHeaders(
      new Request(`${SITE_URL}/about`),
      new Response("ok", {
        headers: { "Cache-Control": "public, max-age=60" },
      })
    );

    expect(response.headers.get("X-Robots-Tag")).toBe(INDEXABLE_ROBOTS);
    expect(response.headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin"
    );
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60");
  });

  it("mirrors a faceted noindex policy and preserves its public cache", async () => {
    const response = await withRouteIndexabilityHeaders(
      new Request(`${SITE_URL}/?utm_source=newsletter`),
      new Response("results", {
        headers: { "Cache-Control": "public, max-age=60" },
      })
    );

    expect(response.headers.get("X-Robots-Tag")).toBe(NOINDEX_FOLLOW_ROBOTS);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60");
  });

  it("overrides public caching for tokenized and unknown API responses", async () => {
    for (const path of [
      "/api/subscribe?token=secret",
      "/api/not-allowlisted",
    ]) {
      const response = await withRouteIndexabilityHeaders(
        new Request(`${SITE_URL}${path}`),
        new Response("private", {
          headers: { "Cache-Control": "public, max-age=300" },
        })
      );

      expect(response.headers.get("X-Robots-Tag")).toBe(
        NOINDEX_NOFOLLOW_ROBOTS
      );
      expect(response.headers.get("Cache-Control")).toBe(PRIVATE_CACHE_CONTROL);
      expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    }
  });

  it("applies private headers to encoded route aliases", async () => {
    for (const path of [
      "/%73ign-in/account",
      "/%61pi/%61dmin/items",
      "/%73ubscribe?settings=token",
      "/api/%73ubscribe/preview",
      "/api/%6dcp",
    ]) {
      const response = await withRouteIndexabilityHeaders(
        new Request(`${SITE_URL}${path}`),
        new Response("private", {
          headers: { "Cache-Control": "public, max-age=300" },
        })
      );

      expect(response.headers.get("X-Robots-Tag")).toBe(
        NOINDEX_NOFOLLOW_ROBOTS
      );
      expect(response.headers.get("Cache-Control")).toBe(PRIVATE_CACHE_CONTROL);
      expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    }
  });

  it("keeps an explicit-lang day-card PNG on the public header the route set", async () => {
    const recent =
      "public, max-age=600, s-maxage=3600, stale-while-revalidate=3600";
    const settled =
      "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

    for (const [path, cacheControl] of [
      ["/api/og/date/2026-10-03.png?lang=en", recent],
      ["/api/og/date/2026-09-01.png?lang=en", settled],
    ] as const) {
      const response = await withRouteIndexabilityHeaders(
        new Request(`${SITE_URL}${path}`),
        new Response(new Uint8Array([137, 80, 78, 71]), {
          headers: {
            "Cache-Control": cacheControl,
            "Content-Type": "image/png",
          },
        })
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("image/png");
      expect(response.headers.get("Cache-Control")).toBe(cacheControl);
      expect(response.headers.get("X-Robots-Tag")).toBe(NOINDEX_FOLLOW_ROBOTS);
    }

    const missing = await withRouteIndexabilityHeaders(
      new Request(`${SITE_URL}/api/og/date/2026-10-03.png?lang=en`),
      new Response("missing", {
        status: 404,
        headers: { "Cache-Control": recent },
      })
    );

    expect(missing.status).toBe(404);
    expect(missing.headers.get("Cache-Control")).toBe(PRIVATE_CACHE_CONTROL);
  });

  it("allowlists feed freshness as a cacheable noindex API", async () => {
    const response = await withRouteIndexabilityHeaders(
      new Request(`${SITE_URL}/api/feed/freshness`),
      new Response('{"freshness":"ok"}', {
        headers: { "Cache-Control": "public, max-age=60, s-maxage=120" },
      })
    );

    expect(
      routeIndexability({ pathname: "/api/feed/freshness" })
    ).toMatchObject({
      kind: "api",
      robots: NOINDEX_FOLLOW_ROBOTS,
    });
    expect(response.headers.get("X-Robots-Tag")).toBe(NOINDEX_FOLLOW_ROBOTS);
    expect(response.headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin"
    );
    expect(response.headers.get("Cache-Control")).toBe(
      "public, max-age=60, s-maxage=120"
    );
  });

  it("keeps an encoded whitespace admin data tab private in meta and headers", async () => {
    const url = new URL("/data?tab=%20admin", SITE_URL);
    const response = await withRouteIndexabilityHeaders(
      new Request(url),
      new Response("admin view", {
        headers: { "Cache-Control": "public, max-age=300" },
      })
    );
    const meta = routeRobotsMeta({
      pathname: url.pathname,
      search: url.searchParams,
    });

    expect(meta).toEqual({
      name: "robots",
      content: NOINDEX_NOFOLLOW_ROBOTS,
    });
    expect(response.headers.get("X-Robots-Tag")).toBe(NOINDEX_NOFOLLOW_ROBOTS);
    expect(response.headers.get("Cache-Control")).toBe(PRIVATE_CACHE_CONTROL);
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
  });

  it("keeps PR #149 Markdown responses noindex, follow, and cacheable", async () => {
    const response = await withRouteIndexabilityHeaders(
      new Request(`${SITE_URL}/api/story/abcdef12.md?lang=en`),
      new Response("# story", {
        headers: {
          "Cache-Control": "public, max-age=300",
          Link: `<${SITE_URL}/abcdef12>; rel="canonical"`,
        },
      })
    );

    expect(response.headers.get("X-Robots-Tag")).toBe(NOINDEX_FOLLOW_ROBOTS);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(response.headers.get("Link")).toContain(`${SITE_URL}/abcdef12`);
  });
});

describe("Clerk proxy indexability", () => {
  const CLERK_PROXY_URL = `${SITE_URL}/__clerk`;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function proxyRequest(path = "/__clerk/v1/client"): Request {
    return new Request(`${SITE_URL}${path}`);
  }

  async function wrapProxyResponse(
    response: Response,
    request = proxyRequest(),
    env = {
      CLERK_SECRET_KEY: "server-secret",
      CLERK_PROXY_URL: CLERK_PROXY_URL,
    }
  ) {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    return withRouteIndexabilityHeaders(
      request,
      handleClerkProxy(request, env)
    );
  }

  it("wraps a successful proxy response as private", async () => {
    const response = await wrapProxyResponse(
      new Response("ok", { headers: { "Cache-Control": "public, max-age=60" } })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("X-Robots-Tag")).toBe(NOINDEX_NOFOLLOW_ROBOTS);
    expect(response.headers.get("Cache-Control")).toBe(PRIVATE_CACHE_CONTROL);
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
  });

  it("preserves a proxy redirect while applying private headers", async () => {
    const response = await wrapProxyResponse(
      new Response(null, {
        status: 302,
        headers: { Location: "https://frontend-api.clerk.dev/v1/next" },
      })
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(`${CLERK_PROXY_URL}/v1/next`);
    expect(response.headers.get("X-Robots-Tag")).toBe(NOINDEX_NOFOLLOW_ROBOTS);
  });

  it("wraps a proxy misconfiguration error without caching it", async () => {
    const request = proxyRequest();
    const response = await withRouteIndexabilityHeaders(
      request,
      handleClerkProxy(request, {})
    );

    expect(response.status).toBe(503);
    expect(response.headers.get("X-Robots-Tag")).toBe(NOINDEX_NOFOLLOW_ROBOTS);
    expect(response.headers.get("Cache-Control")).toBe(PRIVATE_CACHE_CONTROL);
  });

  it("wraps malformed proxy and upstream error responses", async () => {
    for (const [upstream, request, expectedStatus] of [
      [
        new Response("bad gateway", { status: 502, statusText: "Bad Gateway" }),
        proxyRequest(),
        502,
      ],
      [Response.error(), proxyRequest(), 502],
      [
        new Response("invalid path", { status: 400 }),
        proxyRequest("/__clerk/%zz"),
        400,
      ],
    ] as const) {
      const response = await wrapProxyResponse(upstream, request);

      expect(response.status).toBe(expectedStatus);
      expect(response.headers.get("X-Robots-Tag")).toBe(
        NOINDEX_NOFOLLOW_ROBOTS
      );
      expect(response.headers.get("Cache-Control")).toBe(PRIVATE_CACHE_CONTROL);
    }
  });
});

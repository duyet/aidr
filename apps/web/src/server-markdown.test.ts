import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import handler from "@tanstack/react-start/server-entry";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../worker/types";
import { archiveDateOfSec } from "./lib/day-archive";
import { llmsTxt } from "./lib/llms-txt";

vi.mock("@tanstack/react-start/server-entry", () => ({
  default: { fetch: vi.fn() },
}));
vi.mock("../worker/ingest-schedule", () => ({
  ensureIngestAlarm: vi.fn(),
  tickIngest: vi.fn(),
}));
vi.mock("../worker/ingest-scheduler", () => ({
  NewsIngestScheduler: class {},
}));
vi.mock("../worker/workflow", () => ({ NewsIngestWorkflow: class {} }));

const { default: server } = await import("./server");

const PUBLISHED_AT = 1_787_000_000;
const DAY = archiveDateOfSec(PUBLISHED_AT) as string;
const STORY_ID = "a1b2c3d4".padEnd(64, "0");
const BROWSER_ACCEPT =
  "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

const ROW = {
  id: STORY_ID,
  url: "https://www.example.com/post",
  title: "OpenAI ships a faster reasoning model",
  title_vi: "OpenAI ra mắt mô hình suy luận nhanh hơn",
  summary: "English summary.",
  summary_vi: "Tóm tắt tiếng Việt.",
  category: "Models",
  published_at: PUBLISHED_AT,
  points: 120,
  comments: 30,
  rank_score: 42,
  source_id: "hn",
  tags: '["openai"]',
  image_url: null,
};

function fakeDb(): D1Database {
  const dispatch = (sql: string): unknown[] => {
    if (sql.includes("FROM items i")) return [ROW];
    return [];
  };
  const prepare = (sql: string) => {
    const stmt = {
      bind: () => stmt,
      all: async () => ({ results: dispatch(sql) }),
      first: async () => dispatch(sql)[0] ?? null,
      run: async () => ({ success: true }),
    };
    return stmt;
  };
  return {
    prepare,
    batch: async (stmts: Array<{ all(): Promise<unknown> }>) =>
      Promise.all(stmts.map((stmt) => stmt.all())),
  } as unknown as D1Database;
}

async function fetchPath(path: string, accept: string): Promise<Response> {
  const env = { DB: fakeDb() } as unknown as Env;
  return server.fetch(
    new Request(`https://aidr.today${path}`, { headers: { accept } }),
    env
  );
}

function varyNames(response: Response): string[] {
  return (response.headers.get("vary") ?? "")
    .split(",")
    .map((v) => v.trim().toLowerCase());
}

beforeEach(() => {
  vi.mocked(handler.fetch).mockImplementation(
    async () =>
      new Response("<!doctype html><html></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Accept: text/markdown on page URLs", () => {
  it.each([
    [
      "/?lang=en",
      "https://aidr.today/?lang=en",
      "# AI;DR: today's ranked AI news",
    ],
    [
      `/date/${DAY}?lang=en`,
      `https://aidr.today/date/${DAY}?lang=en`,
      "# AI news for",
    ],
    [
      "/a1b2c3d4?lang=en",
      "https://aidr.today/a1b2c3d4?lang=en",
      "OpenAI ships",
    ],
  ])(
    "%s answers Markdown with its canonical page",
    async (path, canonical, text) => {
      const response = await fetchPath(path, "text/markdown, text/html;q=0.9");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/markdown");
      expect(response.headers.get("link")).toContain(
        `<${canonical}>; rel="canonical"`
      );
      expect(varyNames(response)).toContain("accept");
      expect(await response.text()).toContain(text);
      expect(handler.fetch).not.toHaveBeenCalled();
    }
  );

  it("keeps HTML for a browser and advertises the Markdown twin", async () => {
    const response = await fetchPath("/?lang=en", BROWSER_ACCEPT);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(varyNames(response)).toContain("accept");
    expect(response.headers.get("link")).toContain(
      '<https://aidr.today/index.md?lang=en>; rel="alternate"; type="text/markdown"'
    );
  });

  it("adds Vary: Accept to an inner edge-cache hit", async () => {
    const cached = new Response("<html>cached</html>", {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "s-maxage=3900",
        "x-aidr-client-cc": "public, max-age=60, s-maxage=300",
        "x-aidr-stored-at": String(Math.floor(Date.now() / 1000)),
        "x-aidr-fresh": "300",
      },
    });
    vi.stubGlobal("caches", {
      default: { match: vi.fn(async () => cached), put: vi.fn() },
    });
    const response = await fetchPath("/a1b2c3d4?lang=en", BROWSER_ACCEPT);
    expect(response.headers.get("x-aidr-cache")).toBe("HIT");
    expect(await response.text()).toBe("<html>cached</html>");
    expect(varyNames(response)).toContain("accept");
  });

  it("does not split the cache of a page without a Markdown twin", async () => {
    const response = await fetchPath("/submit?lang=en", BROWSER_ACCEPT);
    expect(varyNames(response)).not.toContain("accept");
  });
});

const MCP_HTML = `<html><head><title>MCP | AI;DR</title></head><body><nav>Menu</nav><main><h1>MCP Server</h1><p>Read ranked news. <a href="/api/mcp">Endpoint</a></p></main></body></html>`;

describe("rendered Markdown twins of the other pages", () => {
  beforeEach(() => {
    vi.mocked(handler.fetch).mockImplementation(async (request: Request) => {
      const path = new URL(request.url).pathname;
      return path === "/mcp" || path === "/release/v0.1.23"
        ? new Response(MCP_HTML, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          })
        : new Response("missing", { status: 404 });
    });
  });

  it("/mcp.md renders the HTML page as Markdown with the key facts", async () => {
    const response = await fetchPath("/mcp.md?lang=en", "*/*");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/markdown; charset=utf-8"
    );
    expect(response.headers.get("link")).toBe(
      '<https://aidr.today/mcp?lang=en>; rel="canonical"'
    );
    const body = await response.text();
    expect(body.startsWith("# MCP Server\n\n- **What:**")).toBe(true);
    expect(body).toContain(
      "Read ranked news. [Endpoint](https://aidr.today/api/mcp)"
    );
    expect(body).not.toContain("Menu");
    const rendered = vi.mocked(handler.fetch).mock.calls[0]?.[0] as Request;
    expect(rendered.url).toBe("https://aidr.today/mcp?lang=en");
    expect(rendered.headers.get("accept")).toBe("text/html");
  });

  it("serves /release/vX.Y.Z.md and answers Accept: text/markdown on the page", async () => {
    const twin = await fetchPath("/release/v0.1.23.md?lang=en", "*/*");
    expect(twin.status).toBe(200);
    expect(await twin.text()).toContain("# MCP Server");
    const negotiated = await fetchPath(
      "/mcp?lang=en",
      "text/markdown, text/html;q=0.9"
    );
    expect(negotiated.headers.get("content-type")).toContain("text/markdown");
    expect(varyNames(negotiated)).toContain("accept");
    expect(await negotiated.text()).toContain("Read ranked news.");
  });

  it("advertises the twin on the HTML page", async () => {
    const response = await fetchPath("/mcp?lang=en", BROWSER_ACCEPT);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(varyNames(response)).toContain("accept");
    expect(response.headers.get("link")).toContain(
      '<https://aidr.today/mcp.md?lang=en>; rel="alternate"; type="text/markdown"'
    );
  });

  it("falls through to the normal 404 when the page does not render", async () => {
    const response = await fetchPath("/models.md?lang=en", "*/*");
    expect(response.headers.get("content-type") ?? "").not.toContain(
      "text/markdown"
    );
    expect(response.status).toBe(404);
  });

  it("keeps the hand-made /about.md", async () => {
    const response = await fetchPath("/about.md", "*/*");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("### ");
  });
});

describe("Apple App Site Association", () => {
  it("answers JSON at the well-known path, not the SPA shell", async () => {
    const res = await fetchPath(
      "/.well-known/apple-app-site-association",
      BROWSER_ACCEPT
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    const body = (await res.json()) as {
      webcredentials: { apps: string[] };
      applinks: { apps: string[]; details: { appIDs: string[] }[] };
    };
    expect(body.webcredentials).toEqual({
      apps: ["P4A6CR6C3X.oneni.aidr.app"],
    });
    expect(body.applinks.apps).toEqual([]);
    expect(body.applinks.details[0]?.appIDs).toEqual([
      "P4A6CR6C3X.oneni.aidr.app",
    ]);
    expect(handler.fetch).not.toHaveBeenCalled();
  });
});

describe("Markdown URL aliases", () => {
  it.each([
    ["/index.md?lang=en", "# AI;DR: today's ranked AI news"],
    ["/index.html.md?lang=en", "# AI;DR: today's ranked AI news"],
    ["/a1b2c3d4.md?lang=en", "OpenAI ships"],
  ])("%s serves Markdown", async (path, text) => {
    const response = await fetchPath(path, "*/*");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/markdown");
    expect(await response.text()).toContain(text);
  });

  it("lists the ranked story with category, host and time on the home twin", async () => {
    const response = await fetchPath("/index.md?lang=en", "*/*");
    expect(response.headers.get("cache-control")).toContain("public");
    expect(response.headers.get("link")).toBe(
      '<https://aidr.today/?lang=en>; rel="canonical"'
    );
    const body = await response.text();
    expect(body).toContain(
      `1. [OpenAI ships a faster reasoning model](https://aidr.today/a1b2c3d4?lang=en) — Models · example.com · ${new Date(PUBLISHED_AT * 1000).toISOString().replace(".000", "")}`
    );
  });
});

describe("every llms.txt link reaches a real route", () => {
  const routeSource = readFileSync(
    fileURLToPath(new URL("./routeTree.gen.ts", import.meta.url)),
    "utf8"
  );
  const block = /interface FileRoutesByFullPath \{([^}]*)\}/.exec(
    routeSource
  )?.[1];
  const declared = [...(block ?? "").matchAll(/'([^']+)':/g)]
    .map((match) => match[1] as string)
    .filter((path) => !["/$", "/$slug", "/$cat/$slug"].includes(path))
    .map(
      (path) =>
        new RegExp(
          `^${path
            .replace(/\/$/, "")
            .replace(/\/\$$/, "(?:/.*)?")
            .replace(/\$[a-z]+/gi, "[^/]+")}/?$`
        )
    );

  it("parses the generated route table", () => {
    expect(declared.length).toBeGreaterThan(20);
  });

  it("serves each aidr link from the Worker or a declared route", async () => {
    const links = [
      ...llmsTxt().matchAll(/\]\((https:\/\/aidr\.today[^)\s]*)\)/g),
    ].map((match) => new URL(match[1] as string));
    expect(links.length).toBeGreaterThan(30);
    for (const url of links) {
      vi.mocked(handler.fetch).mockClear();
      const served = await fetchPath(`${url.pathname}${url.search}`, "*/*");
      if (served.headers.get("content-type")?.includes("text/markdown")) {
        continue;
      }
      if (!vi.mocked(handler.fetch).mock.calls.length) continue;
      const path = url.pathname;
      const isStory = /^\/[0-9a-f]{8}$/.test(path);
      expect(
        isStory || declared.some((route) => route.test(path)),
        `${path} fell through to the SPA catch-all`
      ).toBe(true);
    }
  });
});

describe("/llms-full.txt", () => {
  it("is llms.txt followed by today's edition", async () => {
    const response = await fetchPath("/llms-full.txt", "*/*");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("public");
    const body = await response.text();
    expect(body.startsWith(llmsTxt())).toBe(true);
    expect(body).toContain("# AI;DR: today's ranked AI news");
    expect(body).toContain("[OpenAI ships a faster reasoning model]");
  });

  it("serves the map alone when the edition cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      prepare: () => {
        throw new Error("D1 unavailable");
      },
    } as unknown as D1Database;
    const response = await server.fetch(
      new Request("https://aidr.today/llms-full.txt"),
      { DB: broken } as unknown as Env
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(llmsTxt());
  });
});

import handler from "@tanstack/react-start/server-entry";
import { describe, expect, it, vi } from "vitest";
import type { Env } from "../worker/types";

vi.mock("@tanstack/react-start/server-entry", () => ({
  default: {
    fetch: vi.fn(
      async () =>
        new Response("<html>rendered</html>", {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        })
    ),
  },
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

const FILES: Record<string, string> = {
  "/en/abcdef12": '<html lang="en">static en</html>',
};

const env = {
  ASSETS: {
    fetch: vi.fn(async (req: Request) => {
      const body = FILES[new URL(req.url).pathname];
      return body === undefined
        ? new Response("missing", { status: 404 })
        : new Response(body, { status: 200 });
    }),
  },
} as unknown as Env;

const CHROME = "Mozilla/5.0 Chrome/130";

function get(path: string, headers: Record<string, string> = {}) {
  return server.fetch(
    new Request(`https://aidr.today${path}`, {
      headers: { "user-agent": CHROME, accept: "text/html", ...headers },
    }),
    env
  );
}

describe("static story pages", () => {
  it("serves a settled story's file without a render", async () => {
    const render = vi.mocked(handler.fetch);
    render.mockClear();
    const res = await get("/abcdef12?lang=en");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(FILES["/en/abcdef12"]);
    expect(render).not.toHaveBeenCalled();
    expect(res.headers.get("content-language")).toBe("en");
    expect(res.headers.get("x-aidr-cache")).toBe("STATIC");
    expect(res.headers.get("cache-control")).toMatch(/^public, /);
    expect(res.headers.get("x-robots-tag")).toBe("index, follow");
  });

  it("renders the Vietnamese page when only the English file exists", async () => {
    const render = vi.mocked(handler.fetch);
    render.mockClear();
    const res = await get("/abcdef12?lang=vi");
    expect(render).toHaveBeenCalled();
    expect(await res.text()).not.toContain("static en");
  });

  it("stamps a story render with the story page code that made it, and no other page", async () => {
    const story = await get("/abcdef12?lang=vi");
    expect(story.headers.get("x-aidr-story-render")).toBe("test-render");
    const about = await get("/about?lang=vi");
    expect(about.headers.has("x-aidr-story-render")).toBe(false);
  });

  it("sends a bare story with a language cookie to the shared language URL", async () => {
    const render = vi.mocked(handler.fetch);
    render.mockClear();
    const response = await get("/abcdef12", { cookie: "news_lang=en" });
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://aidr.today/abcdef12?lang=en"
    );
    expect(render).not.toHaveBeenCalled();
  });

  it("sends a static path with no file yet to its own language, whatever the cookie", async () => {
    const res = await get("/en/fedcba98?utm_source=x", {
      cookie: "news_lang=vi",
    });
    expect(res.status).toBe(307);
    const to = new URL(res.headers.get("location") ?? "", "https://aidr.today");
    expect(to.pathname).toBe("/fedcba98");
    expect(to.searchParams.get("lang")).toBe("en");
    expect(to.searchParams.get("utm_source")).toBe("x");
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
  });
});

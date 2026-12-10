/**
 * Crawlers that robots.txt bans site-wide must not cost a render (#1140).
 */
import handler from "@tanstack/react-start/server-entry";
import { describe, expect, it, vi } from "vitest";
import type { Env } from "../worker/types";

vi.mock("@tanstack/react-start/server-entry", () => ({
  default: { fetch: vi.fn(async () => new Response("<html></html>")) },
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

const env = {} as Env;
const get = (path: string, ua: string) =>
  server.fetch(
    new Request(`https://aidr.today${path}`, {
      headers: { "user-agent": ua, accept: "text/html" },
    }),
    env
  );

describe("robots-banned crawlers", () => {
  it.each([
    "Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)",
    "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
    "Mozilla/5.0 (compatible; DataForSeoBot/1.0; +https://dataforseo.com/dataforseo-bot)",
  ])("get 403 on a story page without a render: %s", async (ua) => {
    const render = vi.mocked(handler.fetch);
    render.mockClear();
    const response = await get("/abcdef12", ua);
    expect(response.status).toBe(403);
    expect(render).not.toHaveBeenCalled();
  });

  it("still serves a normal reader and robots.txt to a banned crawler", async () => {
    const render = vi.mocked(handler.fetch);
    render.mockClear();
    const reader = await get("/abcdef12?lang=en", "Mozilla/5.0 Chrome/130");
    expect(reader.status).toBe(200);
    expect(render).toHaveBeenCalled();
    const robots = await get("/robots.txt", "SemrushBot/7");
    expect(robots.status).toBe(200);
  });
});

const GOOGLEBOT =
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const GPTBOT =
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)";
const PREVIEW = "facebookexternalhit/1.1";
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

// AI crawlers fetched /sign-in?redirect_url=... from every story despite
// robots.txt, each URL its own render (about 5% of CPU, 2026-12 report).
describe("crawlers on robots-disallowed paths", () => {
  it.each([GPTBOT, GOOGLEBOT, "meta-externalagent/1.1"])(
    "get 403 on /sign-in without a render: %s",
    async (ua) => {
      const render = vi.mocked(handler.fetch);
      render.mockClear();
      const response = await get("/sign-in?redirect_url=%2Fabcdef12", ua);
      expect(response.status).toBe(403);
      expect(render).not.toHaveBeenCalled();
    }
  );

  // SEO and link previews: a crawler or preview bot must still get story,
  // day and home pages rendered.
  it.each([GOOGLEBOT, GPTBOT, PREVIEW])(
    "still renders story, day and home pages for %s",
    async (ua) => {
      for (const path of [
        "/abcdef12?lang=en",
        "/date/2026-12-01?lang=en",
        "/?lang=en",
      ]) {
        const render = vi.mocked(handler.fetch);
        render.mockClear();
        const response = await get(path, ua);
        expect(response.status).toBe(200);
        expect(render).toHaveBeenCalled();
      }
    }
  );

  it("still renders /sign-in for a reader", async () => {
    const render = vi.mocked(handler.fetch);
    render.mockClear();
    const response = await get("/sign-in", CHROME);
    expect(response.status).toBe(200);
    expect(render).toHaveBeenCalled();
  });
});

// Headless clients request `/null` as an image; it must not render the app.
describe("stringified null paths", () => {
  it.each(["/null", "/undefined"])(
    "%s is a 404 without a render",
    async (path) => {
      const render = vi.mocked(handler.fetch);
      render.mockClear();
      const response = await get(path, CHROME);
      expect(response.status).toBe(404);
      expect(render).not.toHaveBeenCalled();
    }
  );
});

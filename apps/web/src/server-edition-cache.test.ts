import handler from "@tanstack/react-start/server-entry";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../worker/types";
import { bumpContentVersion, markEdgePurged } from "./lib/content-version";
import { contentVersionDb } from "./lib/content-version.fixture";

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
vi.mock("../worker/workflow", () => ({
  NewsIngestWorkflow: class {},
}));

const { default: server } = await import("./server");

const FEED = "public, max-age=60, s-maxage=120, stale-while-revalidate=300";

function respondWith(cacheControl: string) {
  vi.mocked(handler.fetch).mockImplementation(async () =>
    Response.json({ days: [] }, { headers: { "Cache-Control": cacheControl } })
  );
}

async function get(path: string, db: D1Database): Promise<Response> {
  return server.fetch(
    new Request(`https://aidr.today${path}`, {
      headers: { Accept: "application/json" },
    }),
    { DB: db } as Env
  );
}

beforeEach(() => vi.mocked(handler.fetch).mockReset());

describe("edition routes at the edge", () => {
  it("holds the feed until the next purge once a purge is on record", async () => {
    const db = contentVersionDb();
    await markEdgePurged(db, 1);
    respondWith(FEED);
    const response = await get("/api/feed?lang=en", db);
    expect(response.headers.get("cache-tag")).toBe("edition");
    expect(response.headers.get("cloudflare-cdn-cache-control")).toBe(
      "max-age=21600, stale-while-revalidate=3600"
    );
    expect(response.headers.get("cache-control")).toBe(FEED);
  });

  it("drops back to the short lifetime as soon as content changes unpurged", async () => {
    const db = contentVersionDb();
    await markEdgePurged(db, 1);
    await bumpContentVersion(db, 1000);
    respondWith(FEED);
    const response = await get("/api/feed?lang=en", db);
    expect(response.headers.get("cache-tag")).toBe("edition");
    expect(response.headers.has("cloudflare-cdn-cache-control")).toBe(false);
  });

  it("keeps a language-cookie feed redirect private and untagged", async () => {
    const db = contentVersionDb();
    await markEdgePurged(db, 1);
    respondWith("private, no-store");
    const response = await server.fetch(
      new Request("https://aidr.today/api/feed", {
        headers: { Accept: "application/json", Cookie: "news_lang=vi" },
      }),
      { DB: db } as Env
    );
    expect(response.status).toBe(307);
    expect(response.headers.get("Location")).toBe(
      "https://aidr.today/api/feed?lang=vi"
    );
    expect(response.headers.get("cache-control")).toBe(
      "private, max-age=604800"
    );
    expect(response.headers.has("cache-tag")).toBe(false);
    expect(response.headers.has("cloudflare-cdn-cache-control")).toBe(false);
    expect(handler.fetch).not.toHaveBeenCalled();
  });

  it("does not touch a route outside the edition", async () => {
    const db = contentVersionDb();
    await markEdgePurged(db, 1);
    respondWith(FEED);
    const response = await get("/api/models?lang=en", db);
    expect(response.headers.has("cache-tag")).toBe(false);
  });
});

/**
 * The Worker stamps the edge policy on edition routes after every other
 * wrapper. The defects guarded: a publish that readers do not see because
 * the edge kept the previous feed, and a private (cookie-language) response
 * tagged as if a shared cache could hold it.
 */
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
      "max-age=900, stale-while-revalidate=300"
    );
    // Browsers keep the short policy: no purge reaches them.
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

  it("leaves a cookie-language response private and untagged", async () => {
    const db = contentVersionDb();
    await markEdgePurged(db, 1);
    respondWith("private, no-store");
    const response = await get("/api/feed", db);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.has("cache-tag")).toBe(false);
    expect(response.headers.has("cloudflare-cdn-cache-control")).toBe(false);
  });

  it("does not touch a route outside the edition", async () => {
    const db = contentVersionDb();
    await markEdgePurged(db, 1);
    respondWith(FEED);
    const response = await get("/api/models?lang=en", db);
    expect(response.headers.has("cache-tag")).toBe(false);
  });
});

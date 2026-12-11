/**
 * An API route's own Cache-Control must survive the Worker's response
 * wrappers. `withRouteIndexabilityHeaders` stamps `private, no-store` on every
 * `/api/*` path it does not allowlist, which silently turned the day-long
 * public thumb policy into an uncacheable response (issue #891).
 */
import handler from "@tanstack/react-start/server-entry";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../worker/types";
import { weekCacheControl } from "./lib/week";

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

const THUMB_CACHE_CONTROL =
  "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";
const ITEM_ID = "ab".repeat(32);
const THUMB_PATH = `/api/thumb/${ITEM_ID}?u=${encodeURIComponent(
  "https://cdn.example.com/hero.png"
)}`;

async function fetchPath(path: string): Promise<Response> {
  return server.fetch(
    new Request(`https://aidr.today${path}`, {
      headers: { Accept: "image/webp,*/*" },
    }),
    {} as Env
  );
}

beforeEach(() => {
  vi.mocked(handler.fetch).mockReset();
  vi.mocked(handler.fetch).mockImplementation(
    async () =>
      new Response(new Uint8Array([1, 2, 3]), {
        headers: {
          "Content-Type": "image/webp",
          "Cache-Control": THUMB_CACHE_CONTROL,
        },
      })
  );
});

describe("/api/thumb through the Worker response chain", () => {
  it("keeps the route's public Cache-Control", async () => {
    const response = await fetchPath(THUMB_PATH);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(THUMB_CACHE_CONTROL);
    expect(response.headers.get("x-robots-tag")).toBe("noindex, follow");
  });

  it("turns private when the query carries a credential-shaped key", async () => {
    const response = await fetchPath(`${THUMB_PATH}&token=abc`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });
});

/**
 * The iPhone app reads a month in one request and a closed week once; both
 * routes declare public policies that the wrapper used to replace with
 * private, no-store because neither path was allowlisted (R1-PERF-3, -10).
 */
describe("/api/calendar and /api/week through the Worker response chain", () => {
  const PAST_MONTH =
    "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400";

  function answerWith(cacheControl: string) {
    vi.mocked(handler.fetch).mockImplementation(
      async () =>
        new Response("{}", {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": cacheControl,
          },
        })
    );
  }

  it("keeps the public policy of a past calendar month", async () => {
    answerWith(PAST_MONTH);
    const response = await fetchPath("/api/calendar?month=2026-10");
    expect(response.headers.get("cache-control")).toBe(PAST_MONTH);
    expect(response.headers.get("x-robots-tag")).toBe("noindex, follow");
  });

  it("gives a closed week a day-long s-maxage and the open week five minutes", async () => {
    const closed = weekCacheControl("2020-W10", Date.now());
    expect(closed).toContain("s-maxage=86400");
    answerWith(closed);
    expect(
      (await fetchPath("/api/week/2020-W10")).headers.get("cache-control")
    ).toBe(closed);

    const open = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
    answerWith(open);
    expect(
      (await fetchPath("/api/week/2026-W49")).headers.get("cache-control")
    ).toBe(open);
  });

  it("still turns a calendar request carrying a credential-shaped key private", async () => {
    answerWith(PAST_MONTH);
    const response = await fetchPath("/api/calendar?month=2026-10&token=abc");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("/api/models through the Worker response chain", () => {
  it("keeps the feed's public policy for an explicit lang", async () => {
    const policy =
      "public, max-age=300, s-maxage=600, stale-while-revalidate=1800";
    vi.mocked(handler.fetch).mockImplementation(
      async () =>
        new Response("{}", {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": policy,
          },
        })
    );
    const response = await fetchPath("/api/models?lang=en");
    expect(response.headers.get("cache-control")).toBe(policy);
  });
});

describe("an /api path outside the public allowlist", () => {
  it("is private even when the handler answers public", async () => {
    const response = await fetchPath("/api/not-allowlisted");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});

/**
 * Clerk's token refresh can add Set-Cookie to a GET on any route. A shared
 * cache outside Cloudflare could store one reader's session cookie under a
 * public `s-maxage` and replay it to others (issue #898).
 */
describe("a response carrying Set-Cookie", () => {
  const PUBLIC_IMAGE_CACHE_CONTROL = "public, max-age=300, s-maxage=3600";
  const refreshCookie = [["__session", "refreshed"].join("="), "Path=/"].join(
    "; "
  );

  function answerWith(headers: Record<string, string>) {
    vi.mocked(handler.fetch).mockImplementation(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": PUBLIC_IMAGE_CACHE_CONTROL,
            Vary: "Accept-Encoding",
            ...headers,
          },
        })
    );
  }

  it("goes out private on a public /api/og route, Vary intact", async () => {
    answerWith({ "Set-Cookie": refreshCookie });
    const response = await fetchPath("/api/og/abcdef12.png");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("set-cookie")).toBe(refreshCookie);
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
  });

  it("goes out private on /feed.json, which skips the route wrapper", async () => {
    answerWith({ "Set-Cookie": refreshCookie });
    const response = await fetchPath("/feed.json");
    expect(handler.fetch).toHaveBeenCalledOnce();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("leaves the public policy alone when no cookie is set", async () => {
    answerWith({});
    const response = await fetchPath("/api/og/abcdef12.png");
    expect(response.headers.get("cache-control")).toBe(
      PUBLIC_IMAGE_CACHE_CONTROL
    );
  });
});

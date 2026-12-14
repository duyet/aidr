import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../worker/types";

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

const ENV = {
  CLERK_SECRET_KEY: "server-secret",
  CLERK_PROXY_URL: "https://aidr.today/__clerk",
} as unknown as Env;

const PINNED = "/__clerk/npm/@clerk/clerk-js@6.50.1/dist/clerk.browser.js";

function upstream(): Response {
  const headers = new Headers({
    "Content-Type": "application/javascript",
    "Cache-Control": "private, no-store",
  });
  headers.append("Set-Cookie", "__cf_bm=abc; Domain=frontend-api.clerk.dev");
  return new Response("console.log(1)", { headers });
}

function fetchPath(path: string, method = "GET"): Promise<Response> {
  return server.fetch(
    new Request(`https://aidr.today${path}`, { method }),
    ENV
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("the Clerk proxy through the Worker response chain", () => {
  it("lets every reader share a script pinned to an exact version", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(upstream()));
    const response = await fetchPath(PINNED);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable"
    );
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it.each([
    [
      "a floating major",
      "/__clerk/npm/@clerk/clerk-js@6/dist/clerk.browser.js",
    ],
    ["a client call", "/__clerk/v1/client"],
    ["the environment", "/__clerk/v1/environment"],
  ])("keeps %s private", async (_label, path) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(upstream()));
    const response = await fetchPath(path);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("set-cookie")).toContain("__cf_bm=abc");
  });

  it("keeps a pinned script private when upstream does not answer 200", async () => {
    const failed = upstream();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("missing", { status: 404, headers: failed.headers })
        )
    );
    const response = await fetchPath(PINNED);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("never shares a write to a pinned path", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(upstream()));
    const response = await fetchPath(PINNED, "POST");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});

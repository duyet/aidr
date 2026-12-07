import { describe, expect, it, vi } from "vitest";

const scheduled = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("cloudflare:workers", () => ({
  env: {},
  waitUntil: (job: Promise<unknown>) => {
    scheduled.push(job);
  },
}));

import { Route } from "./e";

type Post = (args: { request: Request; context: unknown }) => Promise<Response>;
const post = (Route.options.server as unknown as { handlers: { POST: Post } })
  .handlers.POST;

const TOKEN = ["phc", "route", "token"].join("_");
const body = JSON.stringify({
  id: "3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f",
  events: [{ name: "read_original" }],
});
const request = (headers: Record<string, string> = {}) =>
  new Request("https://aidr.today/api/e", {
    method: "POST",
    headers: { "X-AIDR-Client": "ios/0.1.0+12", ...headers },
    body,
  });

describe("POST /api/e", () => {
  it("keeps the forward alive through waitUntil and answers 204 no-store", async () => {
    scheduled.length = 0;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
    const res = await post({
      request: request(),
      context: {
        env: {
          // resolveWorkerEnv falls back to the runtime env without a DB.
          DB: {},
          POSTHOG_PROJECT_TOKEN: TOKEN,
          POSTHOG_HOST: "https://ph.example.test",
        },
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(scheduled).toHaveLength(1);
    await Promise.all(scheduled);
    expect(fetchSpy).toHaveBeenCalledOnce();
    fetchSpy.mockRestore();
  });

  it("answers 204 and sends nothing without a token (defect: an unset token errors the app)", async () => {
    scheduled.length = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await post({ request: request(), context: { env: {} } });
    expect(res.status).toBe(204);
    expect(scheduled).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

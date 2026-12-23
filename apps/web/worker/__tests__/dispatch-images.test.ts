import { afterEach, describe, expect, it, vi } from "vitest";
import type { IngestContext } from "../ingest/context";
import { dispatchImageRenders } from "../ingest/dispatch-images";

function ctx(env: Record<string, unknown>, dryRun = false): IngestContext {
  return {
    env,
    mode: { dryRun, steps: null },
    step: { do: (_name: string, fn: () => unknown) => fn() },
  } as unknown as IngestContext;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("dispatchImageRenders", () => {
  const token = { GITHUB_ALERT_TOKEN: "t" };

  it("dispatches both image workflows on master after a publishing run", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    await dispatchImageRenders(ctx(token), 3);
    const calls = fetch.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([url]) => url.split("/workflows/")[1])).toEqual([
      "story-thumbs.yml/dispatches",
      "og-cards.yml/dispatches",
    ]);
    for (const [, init] of calls) {
      expect(init.body).toBe(JSON.stringify({ ref: "master" }));
    }
  });

  it("stays quiet with nothing published or on a dry run", async () => {
    const fetch = vi.fn();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", fetch);
    await dispatchImageRenders(ctx(token), 0);
    await dispatchImageRenders(ctx(token, true), 3);
    await dispatchImageRenders(ctx({}, true), 3);
    await dispatchImageRenders(ctx({}), 0);
    expect(fetch).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns, and calls nothing, when a publishing run has no token", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await dispatchImageRenders(ctx({}), 3);
    expect(fetch).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("GITHUB_ALERT_TOKEN is not set")
    );
  });

  it("only logs when GitHub refuses the token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 403 }))
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(dispatchImageRenders(ctx(token), 1)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("HTTP 403"));
  });
});

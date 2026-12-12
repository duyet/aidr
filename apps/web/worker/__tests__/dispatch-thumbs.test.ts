/**
 * Ingest starts the thumbnail render because GitHub's cron fires it
 * only a few times a day. The defects guarded: a dry run or an empty run
 * starting a job, and a token without Actions: write failing the ingest run.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IngestContext } from "../ingest/context";
import { dispatchThumbRender } from "../ingest/dispatch-thumbs";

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

describe("dispatchThumbRender", () => {
  const token = { GITHUB_ALERT_TOKEN: "t" };

  it("dispatches the workflow on master after a publishing run", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    await dispatchThumbRender(ctx(token), 3);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/actions/workflows/story-thumbs.yml/dispatches");
    expect(init.body).toBe(JSON.stringify({ ref: "master" }));
  });

  it("stays quiet with nothing published or on a dry run", async () => {
    const fetch = vi.fn();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", fetch);
    await dispatchThumbRender(ctx(token), 0);
    await dispatchThumbRender(ctx(token, true), 3);
    await dispatchThumbRender(ctx({}, true), 3);
    await dispatchThumbRender(ctx({}), 0);
    expect(fetch).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns, and calls nothing, when a publishing run has no token", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await dispatchThumbRender(ctx({}), 3);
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
    await expect(dispatchThumbRender(ctx(token), 1)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("HTTP 403"));
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IngestContext } from "../ingest/context";
import {
  INDEXNOW_KEY,
  indexNowUrls,
  type RunChanges,
  submitIndexNow,
} from "../ingest/indexnow";
import type { RunStepInfo } from "../run-stats";

const SITE = "https://aidr.today";
const ID = "abcdef12".padEnd(64, "0");
// 01:00 on December 21 in Vietnam, still December 20 in UTC.
const AT = Date.parse("2026-12-20T18:00:00Z") / 1000;

function changes(over: Partial<RunChanges> = {}): RunChanges {
  return {
    publishedRows: [{ id: ID, item: { publishedAt: AT } }],
    rewritten: { en: [], vi: [] },
    ...over,
  };
}

function ctx(
  vars: Record<string, unknown> = { INDEXNOW_ENABLED: "true" },
  dryRun = false
) {
  const steps: RunStepInfo[] = [];
  const context = {
    env: vars,
    steps,
    mode: { dryRun, steps: null },
    step: { do: (_name: string, fn: () => unknown) => fn() },
  } as unknown as IngestContext;
  return { context, steps };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("indexNowUrls", () => {
  it("lists canonical story, home and day pages in both languages", () => {
    expect(indexNowUrls(changes()).sort()).toEqual(
      ["vi", "en"]
        .flatMap((lang) =>
          ["/", "/abcdef12", "/date/2026-12-21"].map(
            (path) => `${SITE}${path}?lang=${lang}`
          )
        )
        .sort()
    );
  });

  it("names a backfilled story in the language it changed, and no other page", () => {
    expect(
      indexNowUrls(
        changes({ publishedRows: [], rewritten: { en: [], vi: [ID] } })
      )
    ).toEqual([`${SITE}/abcdef12?lang=vi`]);
  });

  it("names a story once when the run both published and translated it", () => {
    const urls = indexNowUrls(changes({ rewritten: { en: [ID], vi: [ID] } }));
    expect(urls).toHaveLength(new Set(urls).size);
    expect(urls).toHaveLength(6);
  });
});

describe("submitIndexNow", () => {
  it("sends one POST whose key matches the public key file", async () => {
    const fetch = vi.fn(
      async (_url: string, _init: RequestInit) =>
        new Response(null, { status: 202 })
    );
    vi.stubGlobal("fetch", fetch);
    const { context, steps } = ctx();

    await submitIndexNow(context, changes());

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.indexnow.org/indexnow");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      host: "aidr.today",
      key: INDEXNOW_KEY,
      urlList: indexNowUrls(changes()),
    });
    expect(
      readFileSync(
        join(import.meta.dirname, `../../public/${INDEXNOW_KEY}.txt`),
        "utf8"
      )
    ).toBe(INDEXNOW_KEY);
    expect(steps).toEqual([
      { name: "indexnow", action: "sent 6 URLs", reason: "HTTP 202" },
    ]);
  });

  it("sends nothing on a local run, a dry run or a run with no change", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const runs: [ReturnType<typeof ctx>, RunChanges][] = [
      [ctx({}), changes()],
      [ctx({ INDEXNOW_ENABLED: "true" }, true), changes()],
      [ctx(), changes({ publishedRows: [] })],
    ];
    for (const [{ context, steps }, change] of runs) {
      await submitIndexNow(context, change);
      expect(steps.map((step) => step.action)).toEqual(["skipped"]);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [403, "failed to send 6 URLs"],
    [429, "6 URLs not taken"],
    [503, "6 URLs not taken"],
  ])("records HTTP %i and lets the run go on", async (status, action) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status }))
    );
    const { context, steps } = ctx();
    await submitIndexNow(context, changes());
    expect(steps).toEqual([
      { name: "indexnow", action, reason: `HTTP ${status}` },
    ]);
  });

  it("lets the run go on when nobody answers", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      })
    );
    const { context, steps } = ctx();
    await submitIndexNow(context, changes());
    expect(steps).toEqual([
      { name: "indexnow", action: "6 URLs not sent", reason: "no answer" },
    ]);
  });
});

import { describe, expect, it } from "vitest";
import {
  type IngestSourceRow,
  mergeSourceHealth,
  parseRunSourceHealth,
  SOURCE_SKIP_REASONS as READ_MODEL_SKIP_REASONS,
  sourceStaleThreshold,
} from "../../src/lib/system-queries.js";
import {
  carrySourceEmptyRuns,
  describeSkipReason,
  emptySourceHealth,
  nextEmptyRuns,
  nextFailedRuns,
  parsePreviousStreaks,
  parseSourceHealth,
  resolveSkipReason,
  type SourceRunHealth,
} from "../source-health.js";
import {
  DEFAULT_STALE_AFTER_RUNS,
  FETCH_FAILED_ALERT_RUNS,
  SOURCE_REGISTRY,
  staleAfterRunsFor,
} from "../sources/catalog.js";

const ARXIV_MIN_OVERRIDE = 144;

function health(patch: Partial<SourceRunHealth> = {}): SourceRunHealth {
  return { ...emptySourceHealth(), ...patch };
}

function ingestRow(patch: Partial<IngestSourceRow> = {}): IngestSourceRow {
  return {
    id: "hn",
    name: "Hacker News",
    type: "hn",
    enabled: true,
    itemCount: 10,
    lastItemAt: 1790500000,
    config: {},
    ...patch,
  };
}

describe("skip reasons", () => {
  it("reports a transport failure, a bad body, and a quiet feed differently", () => {
    expect(
      resolveSkipReason({
        failure: "fetch_failed",
        fetched: 0,
        newItems: 0,
        rejected: 0,
      })
    ).toBe("fetch_failed");
    expect(
      resolveSkipReason({
        failure: "parse_failed",
        fetched: 0,
        newItems: 0,
        rejected: 0,
      })
    ).toBe("parse_failed");
    expect(resolveSkipReason({ fetched: 0, newItems: 0, rejected: 0 })).toBe(
      "empty"
    );
  });

  it("calls out a source whose every item fell below the relevance floor", () => {
    expect(resolveSkipReason({ fetched: 9, newItems: 9, rejected: 9 })).toBe(
      "all_rejected_below_relevance"
    );
    expect(resolveSkipReason({ fetched: 9, newItems: 9, rejected: 8 })).toBe(
      ""
    );
    expect(resolveSkipReason({ fetched: 20, newItems: 0, rejected: 0 })).toBe(
      ""
    );
  });

  it("never invents a reason for a source that delivered items", () => {
    expect(resolveSkipReason({ fetched: 3, newItems: 3, rejected: 0 })).toBe(
      ""
    );
  });

  it("has a human label for every enum value", () => {
    for (const reason of [
      "fetch_failed",
      "parse_failed",
      "empty",
      "all_rejected_below_relevance",
      "disabled",
    ] as const) {
      expect(describeSkipReason(reason).length).toBeGreaterThan(0);
    }
    expect(describeSkipReason("")).toBe("");
  });
});

describe("per-source stats parsing", () => {
  it("reads a well-formed record", () => {
    expect(
      parseSourceHealth({
        fetched: 4,
        scored: 2,
        accepted: 1,
        rejected: 1,
        merged: 0,
        skipReason: "",
        emptyRuns: 0,
        failedRuns: 7,
      })
    ).toEqual({
      fetched: 4,
      scored: 2,
      accepted: 1,
      rejected: 1,
      merged: 0,
      skipReason: "",
      emptyRuns: 0,
      failedRuns: 7,
    });
  });

  it("rejects a non-record and repairs a partially-written one", () => {
    expect(parseSourceHealth(null)).toBeNull();
    expect(parseSourceHealth([])).toBeNull();
    expect(parseSourceHealth("nope")).toBeNull();
    const repaired = parseSourceHealth({ fetched: 3, skipReason: "bogus" });
    expect(repaired).toMatchObject({ fetched: 3, skipReason: "", scored: 0 });
  });

  it("does the same on the web read model side", () => {
    expect(parseRunSourceHealth({ fetched: 2 })).toMatchObject({
      fetched: 2,
      skipReason: "",
    });
    expect(parseRunSourceHealth({ skipReason: "fetch_failed" })).toMatchObject({
      skipReason: "fetch_failed",
    });
    expect(parseRunSourceHealth(undefined)).toBeNull();
    expect(parseRunSourceHealth({ fetched: "many" })).toMatchObject({
      fetched: 0,
    });
  });
});

describe("empty-run streak", () => {
  it("resets on any delivered item and increments on silence", () => {
    expect(nextEmptyRuns(9, 1)).toBe(0);
    expect(nextEmptyRuns(0, 0)).toBe(1);
    expect(nextEmptyRuns(41, 0)).toBe(42);
    expect(nextEmptyRuns(-3, 0)).toBe(1);
    expect(nextEmptyRuns(1.7, 0)).toBe(2);
  });

  it("carries streaks forward per source and starts newcomers at zero", () => {
    const current = {
      hn: health({ fetched: 5 }),
      arxiv: health({ fetched: 0, skipReason: "empty" }),
      "vnexpress-tech": health({ fetched: 0, skipReason: "empty" }),
    };
    const previous = {
      hn: health({ fetched: 0, emptyRuns: 3 }),
      arxiv: health({ fetched: 0, emptyRuns: 70 }),
    };
    const carried = carrySourceEmptyRuns(current, previous, new Set());
    expect(carried.hn.emptyRuns).toBe(0);
    expect(carried.arxiv.emptyRuns).toBe(71);
    expect(carried["vnexpress-tech"].emptyRuns).toBe(1);
    expect(carried.arxiv.skipReason).toBe("empty");
  });

  it("writes 0 for the push source so a streak that cannot reset is not kept", () => {
    const past = DEFAULT_STALE_AFTER_RUNS + 100;
    const carried = carrySourceEmptyRuns(
      {
        user: health({ fetched: 0, skipReason: "empty" }),
        "arstechnica-ai": health({ fetched: 0, skipReason: "empty" }),
      },
      {
        user: health({ emptyRuns: past }),
        "arstechnica-ai": health({ emptyRuns: past }),
      },
      new Set(["user"])
    );
    expect(carried.user.fetched).toBe(0);
    expect(carried.user.emptyRuns).toBe(0);
    expect(carried["arstechnica-ai"].emptyRuns).toBe(past + 1);
  });

  it("holds every push id at 0, not just `user`, and still ages an rss id", () => {
    const past = DEFAULT_STALE_AFTER_RUNS + 100;
    const carried = carrySourceEmptyRuns(
      {
        external: health({ fetched: 0, skipReason: "empty" }),
        "rss-external": health({ fetched: 0, skipReason: "empty" }),
      },
      {
        external: health({ emptyRuns: past }),
        "rss-external": health({ emptyRuns: past }),
      },
      new Set(["external"])
    );
    expect(carried.external.fetched).toBe(0);
    expect(carried.external.emptyRuns).toBe(0);
    expect(carried["rss-external"].emptyRuns).toBe(past + 1);
  });

  it("keeps holding `user` at 0 when the caller has no type information", () => {
    const carried = carrySourceEmptyRuns(
      { user: health({ fetched: 0, skipReason: "empty" }) },
      { user: health({ emptyRuns: 400 }) },
      new Set()
    );
    expect(carried.user.emptyRuns).toBe(0);
  });

  it("reads the previous run's streaks out of a stats blob", () => {
    expect(
      parsePreviousStreaks(
        JSON.stringify({
          bySource: { hn: 1 },
          sourceHealth: {
            hn: { emptyRuns: 12 },
            arxiv: { emptyRuns: 5, failedRuns: 5 },
          },
        })
      )
    ).toEqual({
      hn: { emptyRuns: 12, failedRuns: 0 },
      arxiv: { emptyRuns: 5, failedRuns: 5 },
    });
    expect(
      parsePreviousStreaks(JSON.stringify({ bySource: { hn: 1 } }))
    ).toEqual({});
    expect(parsePreviousStreaks("not json")).toEqual({});
    expect(parsePreviousStreaks(null)).toEqual({});
  });
});

describe("fetch-failure streak", () => {
  it("alerts after 48 failed runs, one day at the 30-minute cadence", () => {
    expect(FETCH_FAILED_ALERT_RUNS).toBe(48);
    const { failing } = mergeSourceHealth(
      [ingestRow({ id: "xai" }), ingestRow({ id: "mistral" })],
      {
        sourceHealth: {
          xai: { ...emptySourceHealth(), failedRuns: 48 },
          mistral: { ...emptySourceHealth(), failedRuns: 47 },
        },
      }
    );
    expect(failing).toEqual(["xai"]);
  });

  it("fires long before the 336-run empty-feed threshold would", () => {
    const { stale, failing } = mergeSourceHealth(
      [ingestRow({ id: "reddit-ml" })],
      {
        sourceHealth: {
          "reddit-ml": {
            ...emptySourceHealth(),
            fetched: 0,
            skipReason: "fetch_failed",
            emptyRuns: 135,
            failedRuns: 135,
          },
        },
      }
    );
    expect(stale).toEqual([]);
    expect(failing).toEqual(["reddit-ml"]);
  });

  it("is not tripped by a quiet feed, however long it stays quiet", () => {
    const { failing } = mergeSourceHealth([ingestRow({ id: "mistral" })], {
      sourceHealth: {
        mistral: {
          ...emptySourceHealth(),
          skipReason: "empty",
          emptyRuns: 600,
          failedRuns: 0,
        },
      },
    });
    expect(failing).toEqual([]);
  });

  it("advances only on fetch_failed and resets on anything else", () => {
    expect(nextFailedRuns(0, "fetch_failed")).toBe(1);
    expect(nextFailedRuns(47, "fetch_failed")).toBe(48);
    expect(nextFailedRuns(2, "blocked")).toBe(3);
    expect(nextFailedRuns(47, "parse_failed")).toBe(0);
    expect(nextFailedRuns(47, "empty")).toBe(0);
    expect(nextFailedRuns(47, "")).toBe(0);
    expect(nextFailedRuns(-4, "fetch_failed")).toBe(1);
  });

  it("carries the streak forward per source, resets on a good run, and holds push rows at 0", () => {
    const carried = carrySourceEmptyRuns(
      {
        blocked: health({ skipReason: "fetch_failed" }),
        recovered: health({ fetched: 3 }),
        quiet: health({ skipReason: "empty" }),
        fresh: health({ skipReason: "fetch_failed" }),
        user: health({ skipReason: "fetch_failed" }),
      },
      {
        blocked: health({ emptyRuns: 47, failedRuns: 47 }),
        recovered: health({ emptyRuns: 60, failedRuns: 60 }),
        quiet: health({ emptyRuns: 60, failedRuns: 12 }),
        user: health({ failedRuns: 30 }),
      },
      new Set()
    );
    expect(carried.blocked.failedRuns).toBe(48);
    expect(carried.recovered.failedRuns).toBe(0);
    expect(carried.quiet.failedRuns).toBe(0);
    expect(carried.fresh.failedRuns).toBe(1);
    expect(carried.user.failedRuns).toBe(0);
  });

  it("lists failing ids beside stale ids in the read model, off-rows excluded", () => {
    const sources = [
      ingestRow({ id: "blocked" }),
      ingestRow({ id: "ok" }),
      ingestRow({ id: "off-source", enabled: false }),
      ingestRow({ id: "pushed", type: "push" }),
    ];
    const {
      health: merged,
      stale,
      failing,
    } = mergeSourceHealth(sources, {
      sourceHealth: {
        blocked: {
          ...emptySourceHealth(),
          skipReason: "fetch_failed",
          emptyRuns: 48,
          failedRuns: 48,
        },
        ok: { ...emptySourceHealth(), fetched: 2 },
        "off-source": {
          ...emptySourceHealth(),
          skipReason: "disabled",
          failedRuns: 900,
        },
        pushed: { ...emptySourceHealth(), failedRuns: 900 },
      },
    });
    expect(failing).toEqual(["blocked"]);
    expect(stale).toEqual([]);
    expect(merged.blocked).toMatchObject({
      failing: true,
      failAfterRuns: 48,
      failedRuns: 48,
    });
    expect(merged.ok).toMatchObject({ failing: false });
    expect(merged["off-source"]).toMatchObject({ failing: false });
  });
});

describe("stale detector", () => {
  it("flags a source only once it passes its own threshold", () => {
    const staleAt = (emptyRuns: number) =>
      mergeSourceHealth([ingestRow({ id: "hn" })], {
        sourceHealth: { hn: { ...emptySourceHealth(), emptyRuns } },
      }).stale;
    expect(staleAt(48)).toEqual([]);
    expect(
      staleAt(335),
      "the documented default is 336 consecutive runs (7 days at the 30-minute cadence)"
    ).toEqual([]);
    expect(staleAt(336)).toEqual(["hn"]);
  });

  it("keeps the default above the quietest real feed in the registry", () => {
    expect(DEFAULT_STALE_AFTER_RUNS).toBe(336);
    expect(DEFAULT_STALE_AFTER_RUNS).toBeGreaterThan(ARXIV_MIN_OVERRIDE);
  });

  it("gives arXiv the lower weekend-safe threshold and every other row the default", () => {
    for (const spec of SOURCE_REGISTRY) {
      expect(staleAfterRunsFor(spec.id)).toBe(
        spec.staleAfterRuns ?? DEFAULT_STALE_AFTER_RUNS
      );
    }
    expect(staleAfterRunsFor("techcrunch-ai")).toBe(DEFAULT_STALE_AFTER_RUNS);
    expect(staleAfterRunsFor("some-operator-source")).toBe(
      DEFAULT_STALE_AFTER_RUNS
    );
    expect(ARXIV_MIN_OVERRIDE).toBeGreaterThan(108);
  });

  it("keeps the read model's thresholds in step with the worker", () => {
    for (const spec of SOURCE_REGISTRY) {
      expect(sourceStaleThreshold(spec.id)).toBe(staleAfterRunsFor(spec.id));
    }
  });
});

describe("read-model merge", () => {
  it("keeps disabled, observed, and unknown as three distinct states", () => {
    const sources = [
      ingestRow({ id: "hn" }),
      ingestRow({ id: "off-source", enabled: false }),
      ingestRow({ id: "no-stats-source" }),
    ];
    const { health: merged, stale } = mergeSourceHealth(sources, {
      sourceHealth: { hn: { ...emptySourceHealth(), emptyRuns: 3 } },
    });
    expect(merged.hn).toMatchObject({
      observed: true,
      emptyRuns: 3,
      stale: false,
      staleAfterRuns: 336,
    });
    expect(merged["off-source"]).toMatchObject({
      observed: true,
      skipReason: "disabled",
      stale: false,
    });
    expect(merged["no-stats-source"]).toMatchObject({
      observed: false,
      fetched: 0,
      skipReason: "",
    });
    expect(stale).toEqual([]);
  });

  it("flags the stale ids and leaves the rest out", () => {
    const sources = [
      ingestRow({ id: "hn" }),
      ingestRow({ id: "dead-feed" }),
      ingestRow({ id: "off-source", enabled: false }),
    ];
    const { stale } = mergeSourceHealth(sources, {
      sourceHealth: {
        hn: { ...emptySourceHealth(), fetched: 4 },
        "dead-feed": {
          ...emptySourceHealth(),
          emptyRuns: 336,
          skipReason: "fetch_failed",
        },
        "off-source": {
          ...emptySourceHealth(),
          emptyRuns: 5000,
          skipReason: "disabled",
        },
      },
    });
    expect(stale).toEqual(["dead-feed"]);
  });

  it("does not report a push source stale when the stored streak is past the threshold", () => {
    const past = DEFAULT_STALE_AFTER_RUNS + 100;
    const { health: merged, stale } = mergeSourceHealth(
      [
        ingestRow({ id: "user", name: "User submissions", type: "push" }),
        ingestRow({
          id: "arstechnica-ai",
          name: "Ars Technica AI",
          type: "rss",
        }),
      ],
      {
        sourceHealth: {
          user: {
            ...emptySourceHealth(),
            emptyRuns: past,
            skipReason: "empty",
          },
          "arstechnica-ai": {
            ...emptySourceHealth(),
            emptyRuns: past,
            skipReason: "empty",
          },
        },
      }
    );
    expect(merged.user).toMatchObject({
      observed: true,
      fetched: 0,
      emptyRuns: past,
      stale: false,
    });
    expect(merged["arstechnica-ai"]).toMatchObject({ stale: true });
    expect(stale).toEqual(["arstechnica-ai"]);
  });

  it("treats a run with no sourceHealth at all as unknown, not as a mass failure", () => {
    const { health: merged, stale } = mergeSourceHealth(
      [ingestRow({ id: "hn" })],
      null
    );
    expect(merged.hn.observed).toBe(false);
    expect(stale).toEqual([]);
  });

  it("treats an unparseable health value as unknown", () => {
    const { health: merged } = mergeSourceHealth([ingestRow({ id: "hn" })], {
      sourceHealth: { hn: "corrupted" as never },
    });
    expect(merged.hn.observed).toBe(false);
  });

  it("never emits a skip reason outside the shared enum", () => {
    const { health: merged } = mergeSourceHealth([ingestRow({ id: "hn" })], {
      sourceHealth: {
        hn: { ...emptySourceHealth(), skipReason: "boom" as never },
      },
    });
    expect(merged.hn).toMatchObject({ observed: true, skipReason: "" });
    expect(READ_MODEL_SKIP_REASONS).toContain("fetch_failed");
  });
});

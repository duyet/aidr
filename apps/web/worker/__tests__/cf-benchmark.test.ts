import { describe, expect, it } from "vitest";
import {
  breaches,
  monthlyUsd,
  ogImageFrom,
  pickStories,
  renderMarkdown,
  type Sample,
  staleEdition,
  summarize,
  tallyThumbs,
  type UsageRows,
  usageMetrics,
} from "../../scripts/cf-benchmark.js";

const sample = (over: Partial<Sample> = {}): Sample => ({
  ttfbMs: 100,
  totalMs: 120,
  status: "200",
  bytes: 1000,
  cf: "HIT",
  aidr: "HIT",
  ...over,
});

const rows: UsageRows = {
  invocations: [
    { requests: 700, errors: 7, cpuTimeUs: 14_000_000 },
    { requests: 700, errors: 0, cpuTimeUs: 7_000_000 },
  ],
  d1: [{ rowsRead: 7000, rowsWritten: 70 }],
  cache: [
    { cacheStatus: "hit", requests: 1500 },
    { cacheStatus: "miss", requests: 500 },
    { cacheStatus: "bypass", requests: 100 },
  ],
};

const resized = { resized: 8, probed: 8 };

describe("cf-benchmark", () => {
  it("summarizes latency percentiles, the largest body and every cache state", () => {
    const summary = summarize("home", [
      sample({ ttfbMs: 300, cf: "MISS" }),
      sample({ ttfbMs: 100 }),
      sample({ ttfbMs: 200, bytes: 2000 }),
    ]);
    expect(summary).toMatchObject({
      ttfbP50: 200,
      ttfbP95: 300,
      bytes: 2000,
      status: "200:3",
      cf: "MISS:1,HIT:2",
    });
  });

  it("turns analytics rows into per-day numbers and shares", () => {
    expect(usageMetrics(rows, 7)).toEqual({
      days: 7,
      requestsPerDay: 300,
      invocationsPerDay: 200,
      cpuMsPerDay: 3000,
      errorsPerDay: 1,
      d1RowsReadPerDay: 1000,
      d1RowsWrittenPerDay: 10,
      cacheHitShare: 1500 / 2100,
    });
  });

  it("counts a publisher redirect as a failed resize, and a 404 as neither", () => {
    expect(
      tallyThumbs([
        { status: 200, type: "image/webp" },
        { status: 302, type: "" },
        { status: 302, type: "" },
        { status: 404, type: "text/plain" },
      ])
    ).toEqual({ resized: 1, probed: 3 });
  });

  it("prices a month at list rates", () => {
    expect(
      monthlyUsd({
        ...usageMetrics(rows, 7),
        requestsPerDay: 1_000_000,
        cpuMsPerDay: 1_000_000,
        d1RowsReadPerDay: 1_000_000,
        d1RowsWrittenPerDay: 1_000_000,
      })
    ).toBeCloseTo(30 * (0.3 + 0.02 + 0.001 + 1));
  });

  it("passes a healthy run", () => {
    const surfaces = [
      summarize("home", [sample()]),
      summarize("thumb", [sample({ status: "302>200" })]),
    ];
    const usage = usageMetrics(rows, 7);
    expect(breaches(surfaces, usage, resized)).toEqual([]);
    expect(renderMarkdown(surfaces, usage, resized, [])).toContain(
      "All budgets met."
    );
  });

  it("names each broken budget, including a failed status after good ones", () => {
    const surfaces = [
      summarize("home", [sample({ ttfbMs: 5000 })]),
      summarize("feed", [sample({ status: "500" }), sample()]),
      summarize("thumb", [sample({ bytes: 600_000 })]),
    ];
    expect(
      breaches(surfaces, usageMetrics(rows, 7), { resized: 1, probed: 8 })
    ).toEqual([
      "home: TTFB p50 5000 ms > 600 ms",
      "feed: status 500:1,200:1",
      "thumb: 600000 B > 100000 B",
      "thumbnails: 1 of 8 newest were resized",
    ]);
  });

  it("treats unreadable or missing data as a breach, not as healthy", () => {
    expect(breaches([], { error: "no permission" }, resized)).toEqual([
      "usage unreadable: no permission",
    ]);
    expect(
      breaches([], usageMetrics({ ...rows, cache: [] }, 7), {
        resized: 0,
        probed: 0,
      })
    ).toEqual([
      "thumbnails: 0 of 0 newest were resized",
      "cacheHitShare: no data",
    ]);
  });

  it("picks the newest story, and the newest ones with a picture", () => {
    expect(
      pickStories({
        days: [
          { items: [{ id: "a", image_url: null }] },
          { items: [{ id: "b", image_url: "https://x.test/b.png" }] },
        ],
      })
    ).toEqual({ id: "a", images: [{ id: "b", url: "https://x.test/b.png" }] });
    expect(() => pickStories({ days: [] })).toThrow("no stories");
  });

  it("reads the og:image out of a rendered page", () => {
    expect(
      ogImageFrom(
        '<meta property="og:image" content="https://aidr.today/api/og/a.png?lang=en&amp;v=2"/>'
      )
    ).toBe("https://aidr.today/api/og/a.png?lang=en&v=2");
    expect(ogImageFrom("<html></html>")).toBeNull();
  });
});

// The check that proves a purge reached the edge on the live site: local
// tests cannot exercise Workers Cache at all.
describe("staleEdition", () => {
  const probe = { changedAt: 1000, purged: true, nowS: 1600 };

  it("passes a feed stored after the last content change", () => {
    expect(staleEdition({ ...probe, feedAgeS: 590 })).toBeNull();
    expect(staleEdition({ ...probe, feedAgeS: 0 })).toBeNull();
  });

  it("names a feed the edge kept from before the change", () => {
    expect(staleEdition({ ...probe, feedAgeS: 700 })).toBe(
      "edition: the feed at the edge is 700 s old, content changed 600 s ago"
    );
  });

  it("says nothing before the content version is deployed", () => {
    expect(staleEdition(null)).toBeNull();
  });
});

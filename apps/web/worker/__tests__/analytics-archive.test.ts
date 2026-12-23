import { afterEach, describe, expect, it, vi } from "vitest";
import {
  basinIngestHeaders,
  basinRollupSql,
  mergeTraffic,
  mergeUsageActive,
  mergeUsageDaily,
  mergeUsageVersions,
  readBasinRollup,
  recordsFromRollup,
  rollupFromBasinRows,
  settledArchiveDay,
  usageVersionSql,
  windowDaysOf,
} from "../analytics-archive.js";

const OLD = "old-account";
const LIVE = "live-account";

describe("settledArchiveDay", () => {
  it("archives yesterday after 01:00 UTC and the day before that earlier", () => {
    expect(settledArchiveDay(Date.parse("2026-12-17T01:00:00Z"))).toBe(
      "2026-12-16"
    );
    expect(settledArchiveDay(Date.parse("2026-12-17T00:30:00Z"))).toBe(
      "2026-12-15"
    );
  });
});

describe("mergeUsageDaily", () => {
  it("keeps the live row for the same account and adds a different account", () => {
    const merged = mergeUsageDaily(
      [
        {
          day: "2026-12-16",
          client: "ios-app",
          hits: 10,
          account: LIVE,
          asOf: "2026-12-16T02:00:00Z",
        },
        {
          day: "2026-12-16",
          client: "ios-app",
          hits: 4,
          account: OLD,
          asOf: "2026-12-16T02:00:00Z",
        },
        {
          day: "2026-12-01",
          client: "web",
          hits: 8,
          account: OLD,
          asOf: "2026-12-02T02:00:00Z",
        },
      ],
      [{ day: "2026-12-16", client: "ios-app", hits: 12 }],
      LIVE
    );
    expect(merged).toEqual([
      { day: "2026-12-16", client: "ios-app", hits: 16 },
      { day: "2026-12-01", client: "web", hits: 8 },
    ]);
  });

  it("keeps the newer snapshot when the same account was dumped twice", () => {
    const merged = mergeUsageDaily(
      [
        {
          day: "2026-12-01",
          client: "web",
          hits: 3,
          account: OLD,
          asOf: "2026-12-02T02:00:00Z",
        },
        {
          day: "2026-12-01",
          client: "web",
          hits: 9,
          account: OLD,
          asOf: "2026-12-03T02:00:00Z",
        },
      ],
      [],
      LIVE
    );
    expect(merged).toEqual([{ day: "2026-12-01", client: "web", hits: 9 }]);
  });
});

describe("mergeUsageVersions", () => {
  it("sums hits across accounts and keeps the later last-seen", () => {
    const merged = mergeUsageVersions(
      [
        {
          day: "",
          client: "ios-app",
          version: "0.1.48",
          hits: 5,
          lastSeen: "2026-12-01T00:00:00Z",
          account: OLD,
          asOf: "2026-12-02T00:00:00Z",
        },
      ],
      [
        {
          client: "ios-app",
          version: "0.1.48",
          hits: 2,
          lastSeen: "2026-12-17T00:00:00Z",
        },
      ],
      LIVE
    );
    expect(merged).toEqual([
      {
        client: "ios-app",
        version: "0.1.48",
        hits: 7,
        lastSeen: "2026-12-17T00:00:00Z",
      },
    ]);
  });

  it("sums each day instead of keeping only the newest", () => {
    const merged = mergeUsageVersions(
      [
        {
          day: "2026-12-01",
          client: "ios-app",
          version: "0.1.48",
          hits: 40,
          lastSeen: "2026-12-01T00:00:00Z",
          account: OLD,
          asOf: "2026-12-02T00:00:00Z",
        },
        {
          day: "2026-12-02",
          client: "ios-app",
          version: "0.1.48",
          hits: 3,
          lastSeen: "2026-12-02T00:00:00Z",
          account: OLD,
          asOf: "2026-12-03T00:00:00Z",
        },
      ],
      [],
      LIVE
    );
    expect(merged).toEqual([
      {
        client: "ios-app",
        version: "0.1.48",
        hits: 43,
        lastSeen: "2026-12-02T00:00:00Z",
      },
    ]);
  });

  it("adds a day after a snapshot and not a day already inside it", () => {
    const merged = mergeUsageVersions(
      [
        {
          day: "",
          client: "ios-app",
          version: "0.1.48",
          hits: 100,
          lastSeen: "2026-12-10T00:00:00Z",
          account: OLD,
          asOf: "2026-12-10T02:00:00Z",
        },
        {
          day: "2026-12-09",
          client: "ios-app",
          version: "0.1.48",
          hits: 5,
          lastSeen: "2026-12-09T00:00:00Z",
          account: OLD,
          asOf: "2026-12-11T00:00:00Z",
        },
        {
          day: "2026-12-11",
          client: "ios-app",
          version: "0.1.48",
          hits: 7,
          lastSeen: "2026-12-11T08:00:00Z",
          account: OLD,
          asOf: "2026-12-12T00:00:00Z",
        },
      ],
      [],
      LIVE
    );
    expect(merged).toEqual([
      {
        client: "ios-app",
        version: "0.1.48",
        hits: 107,
        lastSeen: "2026-12-11T08:00:00Z",
      },
    ]);
  });
});

describe("mergeUsageActive", () => {
  it("adds the old account's day to the live day", () => {
    expect(
      mergeUsageActive(
        [
          {
            day: "2026-12-16",
            dau: 3,
            mau: 1,
            installs: 1,
            account: OLD,
            asOf: "2026-12-17T02:00:00Z",
          },
        ],
        [{ day: "2026-12-16", dau: 4, mau: 2, installs: 0 }],
        LIVE
      )
    ).toEqual([{ day: "2026-12-16", dau: 7, mau: 3, installs: 1 }]);
  });
});

describe("mergeTraffic", () => {
  it("adds requests from the old account and keeps the busier percentile", () => {
    const merged = mergeTraffic(
      [
        {
          hour: "2026-12-16T05:00:00.000Z",
          status: "success",
          requests: 100,
          errors: 2,
          wallP50Us: 1_000,
          wallP99Us: 9_000,
          durationP99Us: 8_000,
          account: OLD,
          asOf: "2026-12-17T02:00:00Z",
        },
      ],
      [
        {
          hour: "2026-12-16T05:00:00.000Z",
          status: "success",
          requests: 40,
          errors: 1,
          wallP50Us: 2_000,
          wallP99Us: 4_000,
          durationP99Us: 3_000,
          account: LIVE,
          asOf: "2026-12-17T06:00:00Z",
        },
      ],
      LIVE
    );
    expect(merged).toEqual([
      {
        hour: "2026-12-16T05:00:00.000Z",
        status: "success",
        requests: 140,
        errors: 3,
        wallP50Us: 1_000,
        wallP99Us: 9_000,
        durationP99Us: 8_000,
        account: "merged",
        asOf: "2026-12-17T06:00:00Z",
      },
    ]);
  });

  it("does not add a second copy of the live account's own hour", () => {
    const merged = mergeTraffic(
      [
        {
          hour: "2026-12-16T05:00:00.000Z",
          status: "success",
          requests: 100,
          errors: 0,
          wallP50Us: null,
          wallP99Us: null,
          durationP99Us: null,
          account: LIVE,
          asOf: "2026-12-16T06:00:00Z",
        },
      ],
      [
        {
          hour: "2026-12-16T05:00:00.000Z",
          status: "success",
          requests: 12,
          errors: 0,
          wallP50Us: null,
          wallP99Us: null,
          durationP99Us: null,
          account: LIVE,
          asOf: "2026-12-17T06:00:00Z",
        },
      ],
      LIVE
    );
    expect(merged[0]?.requests).toBe(12);
  });
});

describe("basin rows", () => {
  it("round-trips a rollup through the pipeline record", () => {
    const rollup = rollupFromBasinRows(
      recordsFromRollup(
        {
          usageDaily: [
            {
              day: "2026-12-01",
              client: "web",
              hits: 4,
              account: OLD,
              asOf: "2026-12-02T00:00:00Z",
            },
          ],
          usageVersions: [],
          usageActive: [],
          traffic: [],
        },
        "2026-12-02T00:00:00Z"
      ).map((record) => ({ ...record }))
    );
    expect(rollup.usageDaily).toEqual([
      {
        day: "2026-12-01",
        client: "web",
        hits: 4,
        account: OLD,
        asOf: "2026-12-02T00:00:00Z",
      },
    ]);
  });

  it("keeps a version day in the bucket and reads it back", () => {
    const rollup = rollupFromBasinRows(
      recordsFromRollup(
        {
          usageDaily: [],
          usageVersions: [
            {
              day: "2026-12-11",
              client: "ios-app",
              version: "0.1.56",
              hits: 7,
              lastSeen: "2026-12-11T08:00:00Z",
              account: OLD,
              asOf: "2026-12-12T00:00:00Z",
            },
          ],
          usageActive: [],
          traffic: [],
        },
        "2026-12-12T00:00:00Z"
      ).map((record) => ({ ...record }))
    );
    expect(rollup.usageVersions).toEqual([
      {
        day: "2026-12-11",
        client: "ios-app",
        version: "0.1.56",
        hits: 7,
        lastSeen: "2026-12-11T08:00:00Z",
        account: OLD,
        asOf: "2026-12-12T00:00:00Z",
      },
    ]);
  });
});

describe("basin query", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const env = { BASIN_SQL_TOKEN: ["basin", "sql", "test"].join("-") };

  /** A Basin table that honors the bucket cursor, the order and the LIMIT. */
  function stubBasin(table: { bucket: string; dim: string }[]) {
    const sorted = [...table].sort((a, b) =>
      a.bucket === b.bucket
        ? a.dim.localeCompare(b.dim)
        : a.bucket < b.bucket
          ? 1
          : -1
    );
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const { query } = JSON.parse(String(init.body)) as { query: string };
      const limit = Number(/LIMIT (\d+)/.exec(query)?.[1]);
      const from = /bucket <= '((?:[^']|'')*)'/
        .exec(query)?.[1]
        ?.replaceAll("''", "'");
      const rows = sorted
        .filter((row) => from === undefined || row.bucket <= from)
        .slice(0, limit)
        .map((row) => ({
          kind: "usage_daily",
          account: LIVE,
          hits: 1,
          as_of: "2026-12-17T02:00:00Z",
          ...row,
        }));
      return Response.json({ success: true, result: { rows } });
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }
  const day = (back: number) =>
    new Date(Date.parse("2026-12-16T00:00:00Z") - back * 86_400_000)
      .toISOString()
      .slice(0, 10);

  it("reads a table past 10,000 rows whole: every day, no row twice", async () => {
    // 70 rows a day, so the first page ends in the middle of a day.
    const table = Array.from({ length: 21_000 }, (_, i) => ({
      bucket: day(Math.floor(i / 70)),
      dim: `client-${i % 70}`,
    }));
    const fetchMock = stubBasin(table);

    const rollup = await readBasinRollup(env);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(rollup?.usageDaily).toHaveLength(21_000);
    const keys = rollup?.usageDaily.map((row) => `${row.day} ${row.client}`);
    expect(new Set(keys).size).toBe(21_000);
    expect(rollup?.usageDaily.at(-1)?.day).toBe(day(299));
  });

  it("asks once when the rows fit, without OFFSET", async () => {
    const fetchMock = stubBasin([{ bucket: day(0), dim: "web" }]);
    expect((await readBasinRollup(env))?.usageDaily).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { query } = JSON.parse(String(fetchMock.mock.calls[0]?.[1].body));
    expect(query).toContain("ORDER BY bucket DESC");
    expect(query).not.toContain("OFFSET");
    expect(query).not.toContain("bucket <=");
  });

  it("fails instead of answering short when the rows cannot be paged", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    // One bucket larger than a page: the cursor cannot move past it.
    let fetchMock = stubBasin(
      Array.from({ length: 10_001 }, (_, i) => ({
        bucket: day(0),
        dim: `client-${i}`,
      }))
    );
    expect(await readBasinRollup(env)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock = stubBasin(
      Array.from({ length: 110_000 }, (_, i) => ({
        bucket: day(Math.floor(i / 1000)),
        dim: `client-${i % 1000}`,
      }))
    );
    expect(await readBasinRollup(env)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(error).toHaveBeenCalledTimes(2);
  });

  it("escapes a quote in the page cursor", () => {
    expect(basinRollupSql(undefined, "2026-12-16|o'x")).toContain(
      "AND bucket <= '2026-12-16|o''x'"
    );
  });

  it("reads traffic hours only for the traffic window", () => {
    expect(basinRollupSql()).toContain("WHERE kind != 'traffic_hour'");
    expect(basinRollupSql(Date.parse("2026-12-10T05:00:00Z"))).toContain(
      "WHERE kind = 'traffic_hour' AND bucket >= '2026-12-10'"
    );
    expect(usageVersionSql(3, "2026-12-11")).toContain(
      "GROUP BY day, client, version"
    );
  });

  it("sends a bearer token only when the stream requires one", () => {
    expect(basinIngestHeaders()).toEqual({
      "content-type": "application/json",
    });
    expect(basinIngestHeaders("ingest-token").authorization).toBe(
      "Bearer ingest-token"
    );
  });
});

describe("windowDaysOf", () => {
  it("counts the inclusive span and never shrinks the live window", () => {
    expect(windowDaysOf(["2026-12-01", "2026-12-03"], 14)).toBe(14);
    expect(windowDaysOf(["2026-09-01", "2026-12-01"], 14)).toBe(92);
  });
});

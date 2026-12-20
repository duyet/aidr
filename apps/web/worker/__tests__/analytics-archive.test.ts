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

  it("keeps the newest rows and warns when the table outgrows one query", async () => {
    const row = {
      kind: "usage_daily",
      account: LIVE,
      bucket: "2026-12-16",
      dim: "web",
      hits: 1,
      as_of: "2026-12-17T02:00:00Z",
    };
    // Answers every query with as many rows as its LIMIT allows.
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const limit = Number(/LIMIT (\d+)/.exec(String(init.body))?.[1]);
      const rows = Array.from({ length: limit }, () => row);
      return Response.json({ success: true, result: { rows } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const rollup = await readBasinRollup({
      BASIN_SQL_TOKEN: ["basin", "sql", "test"].join("-"),
    });

    expect(rollup?.usageDaily).toHaveLength(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { query } = JSON.parse(String(fetchMock.mock.calls[0]?.[1].body));
    expect(query).toContain("ORDER BY bucket DESC");
    expect(query).not.toContain("OFFSET");
    expect(warn).toHaveBeenCalledOnce();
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

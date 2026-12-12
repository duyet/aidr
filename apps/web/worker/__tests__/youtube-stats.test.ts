import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import {
  syncYoutubePostStats,
  YOUTUBE_STATS_MAX_VIDEOS,
  type YoutubeStatsEnv,
} from "../notify/youtube-stats.js";
import { YoutubeTokenError } from "../youtube-token.js";

const MIGRATION = readFileSync(
  new URL("../../migrations/0073_post_stats.sql", import.meta.url),
  "utf8"
);
const NOW = Date.UTC(2026, 11, 12, 6, 0, 0);
const ACCESS = ["access", "token", "value"].join("-");

function d1(sqlite: DatabaseSync): YoutubeStatsEnv["DB"] {
  const prepare = (sql: string) => {
    let args: unknown[] = [];
    const stmt = {
      bind: (...a: unknown[]) => {
        args = a;
        return stmt;
      },
      first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
      all: async () => ({
        results: sqlite.prepare(sql).all(...(args as never[])),
      }),
      run: async () => {
        sqlite.prepare(sql).run(...(args as never[]));
        return { success: true };
      },
    };
    return stmt;
  };
  return {
    prepare,
    batch: async (stmts: { run: () => Promise<unknown> }[]) =>
      Promise.all(stmts.map((s) => s.run())),
  } as unknown as YoutubeStatsEnv["DB"];
}

type Video = {
  date: string;
  youtube_id?: string;
  short_id?: string;
  youtube_id_vi?: string;
  short_id_vi?: string;
};

function setup(videos: Video[]) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE day_videos (
    date TEXT PRIMARY KEY, youtube_id TEXT, short_id TEXT,
    youtube_id_vi TEXT, short_id_vi TEXT)`);
  sqlite.exec(MIGRATION);
  for (const v of videos) {
    sqlite
      .prepare("INSERT INTO day_videos VALUES (?, ?, ?, ?, ?)")
      .run(
        v.date,
        v.youtube_id ?? null,
        v.short_id ?? null,
        v.youtube_id_vi ?? null,
        v.short_id_vi ?? null
      );
  }
  const stats = () =>
    sqlite
      .prepare(
        "SELECT channel, ref, day, impressions, clicks FROM post_stats ORDER BY ref"
      )
      .all();
  return { env: { DB: d1(sqlite) } as YoutubeStatsEnv, stats };
}

const token = async () => ACCESS;

function api(counts: Record<string, string>) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const items = Object.entries(counts).map(([id, viewCount]) => ({
      id,
      statistics: { viewCount },
    }));
    return new Response(JSON.stringify({ items }), { status: 200 });
  }) as unknown as typeof fetch;
}

describe("syncYoutubePostStats", () => {
  it("stores each day video's lifetime views, clicks NULL, in one call (defect: a Short or the VI cut is missed, or one call per video)", async () => {
    const { env, stats } = setup([
      {
        date: "2026-12-11",
        youtube_id: "aaaaaaaaaaa",
        short_id: "bbbbbbbbbbb",
        youtube_id_vi: "ccccccccccc",
      },
      { date: "2026-12-10", youtube_id: "aaaaaaaaaaa" },
    ]);
    const fetcher = api({
      aaaaaaaaaaa: "1200",
      bbbbbbbbbbb: "34",
      ccccccccccc: "5",
    });
    expect(
      await syncYoutubePostStats(env, {
        now: NOW,
        fetcher,
        getAccessToken: token,
      })
    ).toEqual({ status: "synced", videos: 3 });
    expect(stats()).toEqual([
      {
        channel: "youtube",
        ref: "aaaaaaaaaaa",
        day: "2026-12-12",
        impressions: 1200,
        clicks: null,
      },
      {
        channel: "youtube",
        ref: "bbbbbbbbbbb",
        day: "2026-12-12",
        impressions: 34,
        clicks: null,
      },
      {
        channel: "youtube",
        ref: "ccccccccccc",
        day: "2026-12-12",
        impressions: 5,
        clicks: null,
      },
    ]);
    const calls = vi.mocked(fetcher).mock.calls;
    expect(calls).toHaveLength(1);
    const url = new URL(String(calls[0]?.[0]));
    expect(url.searchParams.get("part")).toBe("statistics");
    expect(url.searchParams.get("id")?.split(",")).toEqual([
      "aaaaaaaaaaa",
      "bbbbbbbbbbb",
      "ccccccccccc",
    ]);
    expect(String(calls[0]?.[0])).not.toContain(ACCESS);
    const headers = (calls[0]?.[1]?.headers ?? {}) as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${ACCESS}`);
  });

  it("asks YouTube once a day, not on every alarm", async () => {
    const { env } = setup([{ date: "2026-12-11", youtube_id: "aaaaaaaaaaa" }]);
    const fetcher = api({ aaaaaaaaaaa: "1" });
    await syncYoutubePostStats(env, {
      now: NOW,
      fetcher,
      getAccessToken: token,
    });
    expect(
      await syncYoutubePostStats(env, {
        now: NOW + 3_600_000,
        fetcher,
        getAccessToken: token,
      })
    ).toEqual({ status: "skipped", reason: "synced today" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("leaves out a video older than the 28-day window", async () => {
    const { env } = setup([
      { date: "2026-12-11", youtube_id: "aaaaaaaaaaa" },
      { date: "2026-10-01", youtube_id: "zzzzzzzzzzz" },
    ]);
    const fetcher = api({ aaaaaaaaaaa: "1" });
    await syncYoutubePostStats(env, {
      now: NOW,
      fetcher,
      getAccessToken: token,
    });
    const id = new URL(
      String(vi.mocked(fetcher).mock.calls[0]?.[0])
    ).searchParams.get("id");
    expect(id).toBe("aaaaaaaaaaa");
  });

  it("writes NULL, not zero, for a video YouTube does not return", async () => {
    const { env, stats } = setup([
      {
        date: "2026-12-11",
        youtube_id: "aaaaaaaaaaa",
        short_id: "bbbbbbbbbbb",
      },
    ]);
    await syncYoutubePostStats(env, {
      now: NOW,
      fetcher: api({ aaaaaaaaaaa: "9" }),
      getAccessToken: token,
    });
    expect(stats().map((r) => r.impressions)).toEqual([9, null]);
  });

  it("writes nothing when no credential is configured, so a later mint is picked up the same day", async () => {
    const { env, stats } = setup([
      { date: "2026-12-11", youtube_id: "aaaaaaaaaaa" },
    ]);
    const fetcher = api({});
    expect(
      await syncYoutubePostStats(env, {
        now: NOW,
        fetcher,
        getAccessToken: async () => {
          throw new YoutubeTokenError("not_configured");
        },
      })
    ).toEqual({ status: "unconfigured" });
    expect(stats()).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("writes NULL rows on an API error so the day's gate holds", async () => {
    const { env, stats } = setup([
      { date: "2026-12-11", youtube_id: "aaaaaaaaaaa" },
    ]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetcher = vi.fn(
      async () => new Response("{}", { status: 403 })
    ) as unknown as typeof fetch;
    expect(
      await syncYoutubePostStats(env, {
        now: NOW,
        fetcher,
        getAccessToken: token,
      })
    ).toEqual({ status: "stopped", reason: "videos.list HTTP 403", videos: 1 });
    expect(stats()).toEqual([
      {
        channel: "youtube",
        ref: "aaaaaaaaaaa",
        day: "2026-12-12",
        impressions: null,
        clicks: null,
      },
    ]);
    expect(
      await syncYoutubePostStats(env, {
        now: NOW + 3_600_000,
        fetcher,
        getAccessToken: token,
      })
    ).toEqual({ status: "skipped", reason: "synced today" });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("writes NULL rows when the refresh token is rejected", async () => {
    const { env, stats } = setup([
      { date: "2026-12-11", youtube_id: "aaaaaaaaaaa" },
    ]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await syncYoutubePostStats(env, {
      now: NOW,
      fetcher: api({}),
      getAccessToken: async () => {
        throw new YoutubeTokenError("invalid_grant");
      },
    });
    expect(result).toMatchObject({ status: "stopped", videos: 1 });
    expect(stats()).toHaveLength(1);
    warn.mockRestore();
  });

  it("caps one call at the API's 50 ids", async () => {
    const { env } = setup(
      Array.from({ length: 60 }, (_, i) => ({
        date: `2026-12-11#${String(i).padStart(2, "0")}`,
        youtube_id: `v${String(i).padStart(10, "0")}`,
      }))
    );
    const fetcher = api({});
    await syncYoutubePostStats(env, {
      now: NOW,
      fetcher,
      getAccessToken: token,
    });
    const id = new URL(
      String(vi.mocked(fetcher).mock.calls[0]?.[0])
    ).searchParams.get("id");
    expect(id?.split(",")).toHaveLength(YOUTUBE_STATS_MAX_VIDEOS);
  });
});

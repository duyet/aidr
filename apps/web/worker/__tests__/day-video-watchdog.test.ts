import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DAY_VIDEO_POST_CHANNELS,
  type DayVideoPostChannel,
} from "../../src/lib/day-video.js";
import {
  checkDayVideo,
  DAY_VIDEO_ALERT_KEY,
  DAY_VIDEO_CHECK_HOUR_END,
  DAY_VIDEO_CHECK_HOUR_START,
  type DayVideoVerdict,
  DRY_RUN_TITLE,
  dayVideoConfirmedKey,
  isLastDayVideoCheck,
  reelMarker,
  rerunCommand,
  shouldCheckDayVideo,
} from "../day-video-watchdog.js";
import { type PriorRun, runHealthCheck } from "../health.js";
import {
  dailySummaryKey,
  formatAlertDm,
  resetOwnerDmRejections,
} from "../owner-alerts.js";
import type { Env } from "../types.js";

const DATE = "2026-10-14";
/** 10:30 in Asia/Ho_Chi_Minh on DATE: the window's second check. */
const NOW = Date.UTC(2026, 9, 14, 3, 30);
/** 13:30 local: no later run lands inside the window. */
const LAST = Date.UTC(2026, 9, 14, 6, 30);
const RUN_URL = "https://github.com/duyet/aidr/actions/runs/101";
/** The window overlaps the owner's 09:00-12:00 daily summary. A run that
 *  already sent it keeps the summary out of the DMs these tests count. */
const SUMMARY_SENT = {
  started_at: Math.floor(NOW / 1000) - 3600,
  stats: JSON.stringify({ alerts: [dailySummaryKey(DATE)] }),
};
const TOKEN = "page-token-secret";

interface Run {
  id: number;
  created_at: string;
  status?: string;
  conclusion?: string | null;
  /** `display_title`; runs before the date `run-name` are all "Daily Reel". */
  title?: string;
}

interface World {
  dayVideo: {
    youtube_id: string | null;
    short_id: string | null;
    youtube_id_vi: string | null;
  } | null;
  /** `day_video_posts` channels recorded for DATE. */
  posts: DayVideoPostChannel[] | "down";
  reels: { description: string }[] | { status: number };
  runs: Run[] | "down";
  /** Earlier days' rows, for the missing streak. */
  prior?: {
    date: string;
    dayVideo: NonNullable<World["dayVideo"]> | null;
    posts: DayVideoPostChannel[];
  }[];
  /** Prior Worker runs (`workflow_runs` rows), newest first. */
  history?: { started_at: number; stats: string }[];
}

const posted: World = {
  dayVideo: {
    youtube_id: "fYgTeIlk29s",
    short_id: "Vt8vV-f8kCA",
    youtube_id_vi: "Qw3rTyUi0pA",
  },
  posts: ["telegram-en", "telegram-vi"],
  reels: [
    {
      description: `Today\nhttps://aidr.today/date/${DATE}?utm_source=facebook`,
    },
  ],
  runs: [{ id: 101, created_at: "2026-10-14T01:40:58Z" }],
};

/** D1 with the day video row, the recorded posts and the prior runs; every
 *  other query is empty. */
function env(world: World, extra: Partial<Env> = {}): Env {
  const query = (sql: string) => ({
    all: async () => {
      if (sql.includes("FROM day_video_posts")) {
        if (world.posts === "down") throw new Error("D1_ERROR: no such table");
        const days = [
          { date: DATE, posts: world.posts },
          ...(world.prior ?? []),
        ];
        return {
          results: days.flatMap((day) =>
            day.posts.map((channel) => ({ date: day.date, channel }))
          ),
        };
      }
      if (sql.includes("FROM day_videos")) {
        const days = [
          { date: DATE, dayVideo: world.dayVideo },
          ...(world.prior ?? []),
        ];
        return {
          results: days.flatMap((day) =>
            day.dayVideo ? [{ date: day.date, ...day.dayVideo }] : []
          ),
        };
      }
      return {
        results: sql.includes("FROM workflow_runs")
          ? (world.history ?? [SUMMARY_SENT])
          : [],
      };
    },
    first: async () => ({ total: 0, failed: 0 }),
  });
  return {
    DB: {
      prepare: (sql: string) => ({
        ...query(sql),
        bind: () => query(sql),
      }),
    },
    FACEBOOK_PAGE_ID: "123456",
    FACEBOOK_PAGE_ACCESS_TOKEN: TOKEN,
    ...extra,
  } as unknown as Env;
}

const requests: { url: string; init?: RequestInit }[] = [];

function serve(world: World) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, init });
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status });
      if (url.startsWith("https://graph.facebook.com/")) {
        return "status" in world.reels
          ? json({ error: { message: "bad" } }, world.reels.status)
          : json({ data: world.reels });
      }
      if (url.includes("/actions/workflows/daily-reel.yml/runs")) {
        if (world.runs === "down") return json({}, 403);
        return json({
          workflow_runs: world.runs.map((r) => ({
            id: r.id,
            created_at: r.created_at,
            status: r.status ?? "completed",
            conclusion:
              r.conclusion === undefined
                ? (r.status ?? "completed") === "completed"
                  ? "success"
                  : null
                : r.conclusion,
            display_title: r.title ?? "Daily Reel",
            html_url: `https://github.com/duyet/aidr/actions/runs/${r.id}`,
          })),
        });
      }
      if (url.startsWith("https://api.telegram.org/"))
        return json({ ok: true });
      throw new Error(`unexpected fetch ${url}`);
    })
  );
}

function alertOf(verdict: DayVideoVerdict) {
  if (verdict.kind !== "alert")
    throw new Error(`expected an alert, got ${verdict.kind}`);
  return verdict.issue;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetOwnerDmRejections();
  requests.length = 0;
});

describe("shouldCheckDayVideo", () => {
  const ran = (hoursAgo: number, alert: string): PriorRun => ({
    startedAtMs: NOW - hoursAgo * 3600_000,
    steps: [],
    alerts: [alert],
  });

  it("checks only inside its window", () => {
    const at = (hour: number) => shouldCheckDayVideo(hour, DATE, [], NOW);
    expect(at(DAY_VIDEO_CHECK_HOUR_START - 1)).toBe(false);
    expect(at(DAY_VIDEO_CHECK_HOUR_START)).toBe(true);
    expect(at(DAY_VIDEO_CHECK_HOUR_END - 1)).toBe(true);
    expect(at(DAY_VIDEO_CHECK_HOUR_END)).toBe(false);
  });

  it("pages the owner once a day", () => {
    expect(
      shouldCheckDayVideo(11, DATE, [ran(1, DAY_VIDEO_ALERT_KEY)], NOW)
    ).toBe(false);
  });

  // Runs can thin out (13 a day when only GitHub cron drives ingest), so
  // yesterday's alert may still sit in the last 12 runs.
  it("still checks when the only alert is yesterday's", () => {
    expect(
      shouldCheckDayVideo(11, DATE, [ran(24, DAY_VIDEO_ALERT_KEY)], NOW)
    ).toBe(true);
  });

  it("stops checking once today is confirmed, not after yesterday's", () => {
    const today = ran(1, dayVideoConfirmedKey(DATE));
    const yesterday = ran(24, dayVideoConfirmedKey("2026-10-13"));
    expect(shouldCheckDayVideo(11, DATE, [today], NOW)).toBe(false);
    expect(shouldCheckDayVideo(11, DATE, [yesterday], NOW)).toBe(true);
  });
});

describe("isLastDayVideoCheck", () => {
  const local = (h: number, m: number) => Date.UTC(2026, 9, 14, h - 7, m);

  it("is the run after which no run lands in the window", () => {
    expect(isLastDayVideoCheck(local(10, 0))).toBe(false);
    expect(isLastDayVideoCheck(local(13, 29))).toBe(false);
    expect(isLastDayVideoCheck(local(13, 31))).toBe(true);
  });
});

describe("checkDayVideo", () => {
  it("confirms the day when every channel posted (2026-10-13 run)", async () => {
    serve(posted);
    expect(await checkDayVideo(env(posted), DATE, NOW)).toEqual({
      kind: "confirmed",
    });
    const graph = requests.find((r) => r.url.includes("graph.facebook.com"));
    expect(graph?.url).not.toContain(TOKEN);
    expect(new Headers(graph?.init?.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`
    );
  });

  it("names every target and the rerun when nothing posted (2026-10-11)", async () => {
    const world: World = {
      dayVideo: null,
      posts: [],
      reels: [{ description: "https://aidr.today/date/2026-10-13" }],
      runs: [],
    };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    expect(issue.key).toBe(DAY_VIDEO_ALERT_KEY);
    expect(issue.detail).toBe(
      `${DATE}: YouTube 16:9, YouTube Short, Facebook Reel, Telegram (en), YouTube (vi), Telegram (vi) missing`
    );
    expect(issue.evidence).toContain(
      "No daily-reel run today: neither the Worker's dispatch nor the GitHub cron backstop started one"
    );
    expect(issue.evidence).toContain(
      `Rerun (idempotent, skips what is posted): ${rerunCommand(DATE)}`
    );
    expect(issue.evidence).toContainEqual(
      expect.stringContaining(`editions/${DATE}/edition.json`)
    );
    expect(issue.evidence?.at(-1)).toMatch(
      new RegExp(`publish.mjs ${DATE} --lang en,visub --steps telegram --prod$`)
    );
  });

  it("flags the Vietnamese channel on its own", async () => {
    const world: World = {
      ...posted,
      dayVideo: { ...posted.dayVideo!, youtube_id_vi: null },
      posts: ["telegram-en"],
      prior: [
        {
          date: "2026-10-13",
          dayVideo: posted.dayVideo,
          posts: ["telegram-en", "telegram-vi"],
        },
      ],
    };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    expect(issue.detail).toBe(`${DATE}: YouTube (vi), Telegram (vi) missing`);
    expect(issue.evidence).toContain("YouTube (vi): not on the day page");
    expect(issue.evidence).toContain(
      "Telegram (vi): no post recorded for this date"
    );
    expect(issue.evidence?.at(-1)).toMatch(
      /--lang visub --steps telegram --prod$/
    );
  });

  // The YouTube step may continue on error, and then reports `success` after
  // a failed upload. Only the day page row proves the video is up.
  it("counts YouTube from the day page, not the upload step", async () => {
    const world: World = {
      ...posted,
      dayVideo: { ...posted.dayVideo!, youtube_id: null, short_id: null },
    };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    expect(issue.detail).toBe(`${DATE}: YouTube 16:9, YouTube Short missing`);
    expect(issue.evidence?.join("\n")).not.toContain("--steps telegram");
  });

  // A successful run proves nothing about Telegram: the step can be skipped
  // (a hand-published day) or the post can fail after continue-on-error.
  it("counts Telegram from the recorded post, not a successful run", async () => {
    const world: World = { ...posted, posts: [] };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    expect(issue.detail).toBe(`${DATE}: Telegram (en), Telegram (vi) missing`);
    expect(issue.evidence).toContain(
      `Latest daily-reel run: success ${RUN_URL}`
    );
  });

  // A post made by hand, with no workflow run at all, is still a post.
  it("confirms posts recorded without any daily-reel run", async () => {
    const world: World = { ...posted, runs: [] };
    serve(world);
    expect(await checkDayVideo(env(world), DATE, NOW)).toEqual({
      kind: "confirmed",
    });
  });

  it("does not take yesterday evening's run for today's", async () => {
    const world: World = {
      ...posted,
      dayVideo: null,
      runs: [{ id: 99, created_at: "2026-10-13T10:00:03Z" }],
    };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    expect(issue.evidence).toContain(
      "No daily-reel run today: neither the Worker's dispatch nor the GitHub cron backstop started one"
    );
  });

  it("matches a run by its date input, not the day it started", async () => {
    const world: World = {
      ...posted,
      dayVideo: null,
      runs: [
        {
          id: 102,
          created_at: "2026-10-14T12:00:00Z",
          title: "Daily Reel 2026-10-12",
        },
        {
          id: 99,
          created_at: "2026-10-13T16:30:00Z",
          title: `Daily Reel ${DATE}`,
        },
      ],
    };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    expect(issue.evidence).toContain(
      "Latest daily-reel run: success https://github.com/duyet/aidr/actions/runs/99"
    );
  });

  it("waits for a run still in progress, and reports it at the last check", async () => {
    const world: World = {
      ...posted,
      dayVideo: null,
      posts: [],
      reels: [],
      runs: [
        { id: 101, created_at: "2026-10-14T03:20:00Z", status: "in_progress" },
      ],
    };
    serve(world);
    expect(await checkDayVideo(env(world), DATE, NOW)).toEqual({
      kind: "wait",
    });
    const issue = alertOf(await checkDayVideo(env(world), DATE, LAST));
    expect(issue.evidence).toContain(
      "YouTube 16:9: a daily-reel run of this date is still running"
    );
    expect(issue.evidence).toContain(
      `Latest daily-reel run: in_progress ${RUN_URL}`
    );
  });

  it("does not wait for a dry run, which cannot post", async () => {
    const world: World = {
      ...posted,
      dayVideo: null,
      runs: [
        {
          id: 300,
          created_at: "2026-10-14T03:20:00Z",
          status: "in_progress",
          title: `Daily Reel ${DATE} ${DRY_RUN_TITLE}`,
        },
        { id: 101, created_at: "2026-10-14T01:40:58Z" },
      ],
    };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    expect(issue.detail).toBe(
      `${DATE}: YouTube 16:9, YouTube Short, YouTube (vi) missing`
    );
  });

  // The Worker has no GITHUB_ALERT_TOKEN, so the runs lookup goes out
  // without a token from shared Cloudflare IPs and can be rate limited.
  it("needs no GitHub to confirm the day", async () => {
    const world: World = { ...posted, runs: "down" };
    serve(world);
    expect(await checkDayVideo(env(world), DATE, NOW)).toEqual({
      kind: "confirmed",
    });
  });

  it("loses only the run line when GitHub is down", async () => {
    const world: World = { ...posted, posts: ["telegram-vi"], runs: "down" };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    expect(issue.detail).toBe(`${DATE}: Telegram (en) missing`);
    expect(issue.evidence).toContainEqual(
      expect.stringMatching(
        /^daily-reel runs unknown: GitHub GET .* HTTP 403 \(GITHUB_ALERT_TOKEN is not set on the Worker\)$/
      )
    );
  });

  it("reports a failed post lookup only at the last check", async () => {
    const world: World = { ...posted, posts: "down" };
    serve(world);
    expect(await checkDayVideo(env(world), DATE, NOW)).toEqual({
      kind: "wait",
    });
    const issue = alertOf(await checkDayVideo(env(world), DATE, LAST));
    expect(issue.detail).toBe(`${DATE}: Telegram (en), Telegram (vi) missing`);
    expect(issue.evidence?.[0]).toBe(
      "Telegram (en): check failed: D1_ERROR: no such table"
    );
  });

  it("reports a failed Graph lookup only at the last check", async () => {
    const world: World = { ...posted, reels: { status: 400 } };
    serve(world);
    expect(await checkDayVideo(env(world), DATE, NOW)).toEqual({
      kind: "wait",
    });
    const issue = alertOf(await checkDayVideo(env(world), DATE, LAST));
    expect(issue.detail).toBe(`${DATE}: Facebook Reel missing`);
    expect(issue.evidence).toContain(
      "Facebook Reel: check failed: Graph HTTP 400"
    );
  });

  it("counts how many days a target has stayed missing (the 2026-10-14 evening)", async () => {
    const ytDay = {
      youtube_id: "55-XynJImRc",
      short_id: "yABZuABIHNU",
      youtube_id_vi: null,
    };
    const world: World = {
      dayVideo: null,
      posts: ["telegram-en", "telegram-vi"],
      reels: [
        { description: "x https://aidr.today/date/2026-10-09?utm=1" },
        { description: "x https://aidr.today/date/2026-10-11?utm=1" },
      ],
      runs: [],
      prior: [
        { date: "2026-10-11", dayVideo: ytDay, posts: ["telegram-en"] },
        { date: "2026-10-12", dayVideo: null, posts: ["telegram-en"] },
        { date: "2026-10-13", dayVideo: null, posts: ["telegram-en"] },
      ],
    };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    expect(issue.evidence).toContain(
      "YouTube 16:9: not on the day page (missing 3 days in a row)"
    );
    expect(issue.evidence).toContain(
      "Facebook Reel: no Page Reel mentions aidr.today/date/2026-10-14 (missing 3 days in a row)"
    );
    expect(issue.evidence).toContain(
      "YouTube (vi): not on the day page (missing 7+ days in a row)"
    );
    expect(issue.evidence?.some((e) => e.startsWith("Telegram"))).toBe(false);
    expect(
      issue.evidence?.find((e) => e.startsWith("A rerun cannot fix"))
    ).toContain(
      "YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN; FACEBOOK_PAGE_ID, FACEBOOK_PAGE_ACCESS_TOKEN"
    );
    expect(
      issue.evidence?.find((e) => e.startsWith("YouTube re-auth:"))
    ).toContain("YOUTUBE_BROKER_URL");
  });

  it("keeps a first missed day as a plain rerun, with no credential line", async () => {
    const world: World = {
      ...posted,
      dayVideo: null,
      prior: [
        {
          date: "2026-10-13",
          dayVideo: { youtube_id: "a", short_id: "b", youtube_id_vi: "c" },
          posts: [],
        },
      ],
    };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    expect(issue.evidence?.join("\n")).not.toContain("days in a row");
    expect(issue.evidence?.join("\n")).not.toContain("A rerun cannot fix");
    expect(issue.evidence?.join("\n")).not.toContain("YouTube re-auth:");
  });

  it("puts the rerun command in the owner DM", async () => {
    const world: World = { ...posted, dayVideo: null };
    serve(world);
    const issue = alertOf(await checkDayVideo(env(world), DATE, NOW));
    const dm = formatAlertDm([issue], {
      runId: "run-1",
      nowMs: NOW,
      models: [],
      telegramQuietHours: {},
    });
    expect(dm).toContain(rerunCommand(DATE));
    expect(dm).toContain("YouTube Short: not on the day page");
  });
});

describe("runHealthCheck", () => {
  const owner = { TELEGRAM_BOT_TOKEN: "bot", TELEGRAM_OWNER_CHAT_ID: "42" };
  const dms = () =>
    requests
      .filter((r) => r.url.includes("api.telegram.org"))
      .map((r) => JSON.parse(String(r.init?.body)).text as string);
  const githubCalls = () =>
    requests.filter((r) => r.url.startsWith("https://api.github.com/"));

  it("DMs the owner once the morning check finds a gap", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const world: World = { ...posted, dayVideo: null };
    serve(world);
    const keys = await runHealthCheck(env(world, owner), {
      runId: "run-1",
      steps: [],
    });
    expect(keys).toEqual([DAY_VIDEO_ALERT_KEY]);
    expect(dms()).toHaveLength(1);
    expect(dms()[0]).toContain(rerunCommand(DATE));
  });

  it("DMs the owner the streak and the credentials to check", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const world: World = {
      ...posted,
      dayVideo: null,
      prior: [1, 2].map((back) => ({
        date: `2026-10-${14 - back}`,
        dayVideo: null,
        posts: ["telegram-en", "telegram-vi"] as DayVideoPostChannel[],
      })),
    };
    serve(world);
    await runHealthCheck(env(world, owner), { runId: "run-1", steps: [] });
    expect(dms()).toHaveLength(1);
    expect(dms()[0]).toContain(
      "YouTube Short: not on the day page (missing 7+ days in a row)"
    );
    expect(dms()[0]).toContain("YOUTUBE_REFRESH_TOKEN");
    expect(dms()[0]).toContain(rerunCommand(DATE));
  });

  it("does not DM the same gap again later that day", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const world: World = { ...posted, dayVideo: null };
    serve(world);
    const keys = await runHealthCheck(env(world, owner), {
      runId: "run-1",
      steps: [],
    });
    expect(dms()).toHaveLength(1);

    requests.length = 0;
    vi.setSystemTime(NOW + 30 * 60_000);
    const later: World = {
      ...world,
      history: [
        {
          started_at: Math.floor(NOW / 1000),
          stats: JSON.stringify({ alerts: keys }),
        },
        SUMMARY_SENT,
      ],
    };
    serve(later);
    expect(
      await runHealthCheck(env(later, owner), { runId: "run-2", steps: [] })
    ).toEqual([]);
    expect(dms()).toEqual([]);
  });

  it("records a confirmed day, and later checks skip the lookups", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    serve(posted);
    const keys = await runHealthCheck(env(posted, owner), {
      runId: "run-1",
      steps: [],
    });
    expect(keys).toEqual([dayVideoConfirmedKey(DATE)]);
    expect(dms()).toEqual([]);

    requests.length = 0;
    vi.setSystemTime(NOW + 30 * 60_000);
    const later: World = {
      ...posted,
      history: [
        {
          started_at: Math.floor(NOW / 1000),
          stats: JSON.stringify({ alerts: keys }),
        },
        SUMMARY_SENT,
      ],
    };
    serve(later);
    expect(
      await runHealthCheck(env(later, owner), { runId: "run-2", steps: [] })
    ).toEqual([]);
    expect(githubCalls()).toEqual([]);
  });

  it("keeps the confirmed marker out of the daily summary's warnings", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 9, 14, 3, 0), toFake: ["Date"] });
    const world: World = {
      ...posted,
      history: [
        {
          started_at: Date.UTC(2026, 9, 13, 13, 0) / 1000,
          stats: JSON.stringify({
            alerts: [dayVideoConfirmedKey("2026-10-13")],
          }),
        },
      ],
    };
    serve(world);
    await runHealthCheck(env(world, owner), { runId: "run-1", steps: [] });
    expect(dms()).toHaveLength(1);
    expect(dms()[0]).toContain("Top warnings: none");
  });

  // 08:30 local: inside the dispatch window, which without a token makes no
  // request either.
  it("stays quiet before the deadline", async () => {
    vi.useFakeTimers({
      now: Date.UTC(2026, 9, 14, 1, 30),
      toFake: ["Date"],
    });
    serve({ ...posted, dayVideo: null });
    const keys = await runHealthCheck(
      env({ ...posted, dayVideo: null }, owner),
      {
        runId: "run-1",
        steps: [],
      }
    );
    expect(keys).toEqual([]);
    expect(requests).toEqual([]);
  });
});

// Renaming either side turns the check into a nightly false alarm.
describe("daily-reel contract", () => {
  const root = new URL("../../../../", import.meta.url);
  const read = (path: string) => readFileSync(new URL(path, root), "utf8");
  const workflow = read(".github/workflows/daily-reel.yml");

  it("names each run after its date input and dry run", () => {
    const runName = workflow.match(/^run-name: (.+)$/m)?.[1];
    expect(runName).toContain("inputs.date");
    expect(runName).toContain(`inputs.dry_run && ' ${DRY_RUN_TITLE}'`);
  });

  it("takes the inputs the rerun command passes", () => {
    expect(rerunCommand(DATE)).toBe(
      `gh workflow run daily-reel.yml -R duyet/aidr -f dry_run=false -f date=${DATE}`
    );
    expect(workflow).toMatch(/^\s+dry_run:\n/m);
    expect(workflow).toMatch(/^\s+date:\n/m);
  });

  it("gives the same rerun command in ALGORITHM.md", () => {
    expect(read("apps/web/ALGORITHM.md")).toContain(rerunCommand("<date>"));
  });

  it("reads the day videos and posts from real tables", () => {
    const migrations = readdirSync(new URL("apps/web/migrations/", root))
      .map((f) => read(`apps/web/migrations/${f}`))
      .join("\n");
    expect(migrations).toMatch(/\byoutube_id_vi TEXT\b/);
    expect(migrations).toMatch(
      /CREATE TABLE IF NOT EXISTS day_video_posts \(\s+date TEXT NOT NULL,\s+channel TEXT NOT NULL,/
    );
  });

  it("records every Telegram cut on a channel the watchdog reads", async () => {
    const status = await import(
      new URL("videos/daily-news/scripts/status.mjs", root).href
    );
    const channelOf = (lang: string) => {
      const args: string[] = status.dayVideoPostedArgs(DATE, {
        lang,
        telegram: { chat_id: "-100", message_id: 7 },
      });
      return args[args.indexOf("--channel") + 1];
    };
    expect(["en", "vi", "visub"].map(channelOf)).toEqual([
      "telegram-en",
      "telegram-vi",
      "telegram-vi",
    ]);
    expect(DAY_VIDEO_POST_CHANNELS).toEqual(["telegram-en", "telegram-vi"]);
  });

  it("finds the Reel by the marker publish.mjs uses", () => {
    const publish = read("videos/daily-news/scripts/publish.mjs");
    expect(reelMarker(DATE)).toBe(`aidr.today/date/${DATE}`);
    expect(publish).toMatch(/const marker = `aidr\.today\/date\/\$\{date\}`;/);
  });
});

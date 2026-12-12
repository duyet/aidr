import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DAILY_REEL_DISPATCH_ALERT_KEY,
  DISPATCH_HOUR_END,
  DISPATCH_HOUR_START,
  dailyReelDispatchKey,
  dispatchDailyReel,
  dispatchFailedIssue,
  liveRunTitle,
  shouldDispatchDailyReel,
} from "../daily-reel-dispatch.js";
import {
  DAY_VIDEO_CHECK_HOUR_START,
  DRY_RUN_TITLE,
  rerunCommand,
} from "../day-video-watchdog.js";
import { type PriorRun, runHealthCheck } from "../health.js";
import { DIGEST_LOCAL_HOUR } from "../notify/index.js";
import type { Env } from "../types.js";

const DATE = "2026-10-14";
/** 08:30 in Asia/Ho_Chi_Minh on DATE: the first run after the digest. */
const NOW = Date.UTC(2026, 9, 14, 1, 30);
const TOKEN = ["gh", "test"].join("-");
const RUNS_PATH = "/repos/duyet/aidr/actions/workflows/daily-reel.yml/runs";
const DISPATCH_PATH =
  "/repos/duyet/aidr/actions/workflows/daily-reel.yml/dispatches";

const requests: { url: string; init?: RequestInit }[] = [];

/** GitHub with these dispatched runs; the dispatch answers `dispatchStatus`. */
function serve(titles: string[], dispatchStatus = 204) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, init });
      if (url.includes(RUNS_PATH))
        return Response.json({
          workflow_runs: titles.map((display_title, i) => ({
            display_title,
            html_url: `https://github.com/duyet/aidr/actions/runs/${i + 1}`,
          })),
        });
      if (url.endsWith(DISPATCH_PATH))
        return new Response(dispatchStatus === 204 ? null : "{}", {
          status: dispatchStatus,
        });
      throw new Error(`unexpected fetch ${url}`);
    })
  );
}

const dispatches = () => requests.filter((r) => r.url.endsWith(DISPATCH_PATH));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  requests.length = 0;
});

describe("shouldDispatchDailyReel", () => {
  const ran = (alert: string): PriorRun => ({
    startedAtMs: NOW - 1800_000,
    steps: [],
    alerts: [alert],
  });

  it("tries from the digest hour until the watchdog starts", () => {
    const at = (hour: number) => shouldDispatchDailyReel(hour, DATE, []);
    expect(at(DISPATCH_HOUR_START - 1)).toBe(false);
    expect(at(DISPATCH_HOUR_START)).toBe(true);
    expect(at(DISPATCH_HOUR_END - 1)).toBe(true);
    expect(at(DISPATCH_HOUR_END)).toBe(false);
  });

  // The video follows the morning digest, and the watchdog's first check
  // must see the run it would otherwise report as never started.
  it("follows notify's digest hour and hands over to the watchdog", () => {
    expect(DISPATCH_HOUR_START).toBe(DIGEST_LOCAL_HOUR);
    expect(DISPATCH_HOUR_END).toBe(DAY_VIDEO_CHECK_HOUR_START);
  });

  it("stops once today's run was started, not after yesterday's", () => {
    expect(
      shouldDispatchDailyReel(8, DATE, [ran(dailyReelDispatchKey(DATE))])
    ).toBe(false);
    expect(
      shouldDispatchDailyReel(8, DATE, [
        ran(dailyReelDispatchKey("2026-10-13")),
      ])
    ).toBe(true);
  });
});

describe("dispatchDailyReel", () => {
  it("does nothing without a token", async () => {
    serve([]);
    expect(await dispatchDailyReel({}, DATE, NOW)).toEqual({
      kind: "no-token",
    });
    expect(requests).toEqual([]);
  });

  it("starts a live run of the date on master", async () => {
    serve([]);
    expect(
      await dispatchDailyReel({ GITHUB_ALERT_TOKEN: TOKEN }, DATE, NOW)
    ).toEqual({ kind: "started" });
    const [post] = dispatches();
    expect(post?.init?.method).toBe("POST");
    expect(JSON.parse(String(post?.init?.body))).toEqual({
      ref: "master",
      inputs: { dry_run: "false", date: DATE },
    });
    expect(new Headers(post?.init?.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`
    );
  });

  // A second run re-voices the whole cut on a fresh runner.
  it("never starts a second live run of the date", async () => {
    serve([liveRunTitle(DATE)]);
    expect(
      await dispatchDailyReel({ GITHUB_ALERT_TOKEN: TOKEN }, DATE, NOW)
    ).toEqual({
      kind: "exists",
      url: "https://github.com/duyet/aidr/actions/runs/1",
    });
    expect(dispatches()).toEqual([]);
  });

  it("does not count a dry run or another date's run", async () => {
    serve([
      `${liveRunTitle(DATE)} ${DRY_RUN_TITLE}`,
      liveRunTitle("2026-10-13"),
    ]);
    expect(
      await dispatchDailyReel({ GITHUB_ALERT_TOKEN: TOKEN }, DATE, NOW)
    ).toEqual({ kind: "started" });
    expect(dispatches()).toHaveLength(1);
  });

  it("marks a refused token as lasting and a server error as worth a retry", async () => {
    serve([], 403);
    expect(
      await dispatchDailyReel({ GITHUB_ALERT_TOKEN: TOKEN }, DATE, NOW)
    ).toMatchObject({ kind: "failed", lasting: true });
    serve([], 502);
    expect(
      await dispatchDailyReel({ GITHUB_ALERT_TOKEN: TOKEN }, DATE, NOW)
    ).toMatchObject({ kind: "failed", lasting: false });
  });

  it("tells the owner how to fix it and how to start the run by hand", () => {
    const issue = dispatchFailedIssue(DATE, "HTTP 403");
    expect(issue.key).toBe(DAILY_REEL_DISPATCH_ALERT_KEY);
    expect(issue.evidence).toContain(`Start it by hand: ${rerunCommand(DATE)}`);
  });
});

describe("runHealthCheck", () => {
  function env(history: { started_at: number; stats: string }[]): Env {
    const query = (sql: string) => ({
      all: async () => ({
        results: sql.includes("FROM workflow_runs") ? history : [],
      }),
      first: async () => ({ total: 0, failed: 0 }),
    });
    return {
      DB: {
        prepare: (sql: string) => ({ ...query(sql), bind: () => query(sql) }),
      },
      GITHUB_ALERT_TOKEN: TOKEN,
    } as unknown as Env;
  }

  it("starts the run once after the digest and records it", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    serve([]);
    const keys = await runHealthCheck(env([]), { runId: "run-1", steps: [] });
    expect(keys).toEqual([dailyReelDispatchKey(DATE)]);
    expect(dispatches()).toHaveLength(1);

    requests.length = 0;
    vi.setSystemTime(NOW + 30 * 60_000);
    const later = env([
      {
        started_at: Math.floor(NOW / 1000),
        stats: JSON.stringify({ alerts: keys }),
      },
    ]);
    expect(await runHealthCheck(later, { runId: "run-2", steps: [] })).toEqual(
      []
    );
    expect(requests).toEqual([]);
  });
});

// The kick workflow and the Worker must agree on what a live run of the date
// is, or each starts its own and the day is voiced twice.
describe("daily-reel kick contract", () => {
  const workflow = readFileSync(
    new URL(
      "../../../../.github/workflows/daily-reel-kick.yml",
      import.meta.url
    ),
    "utf8"
  );

  it("starts no run when a dispatched live run of the date exists", () => {
    expect(workflow).toContain("-e workflow_dispatch");
    expect(workflow).toContain(
      `select(.displayTitle == \\"${liveRunTitle("$date")}\\")`
    );
  });

  it("dispatches what the Worker dispatches, only from the digest hour", () => {
    expect(workflow).toContain(
      'gh workflow run daily-reel.yml -R "$GITHUB_REPOSITORY" --ref master -f dry_run=false -f date="$date"'
    );
    expect(workflow).toContain(`[ "$hour" -lt ${DISPATCH_HOUR_START} ]`);
  });

  it("has no cron of its own in daily-reel.yml, whose skipped runs read as green", () => {
    const reel = readFileSync(
      new URL("../../../../.github/workflows/daily-reel.yml", import.meta.url),
      "utf8"
    );
    expect(reel).not.toMatch(/^\s*schedule:/m);
  });
});

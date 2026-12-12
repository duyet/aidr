import { DAILY_REEL_WORKFLOW, rerunCommand } from "./day-video-watchdog.js";
import type { HealthIssue, PriorRun } from "./health.js";
import { AIDR_REPO, github } from "./owner-alerts.js";
import type { Env } from "./types.js";

export const DAILY_REEL_DISPATCH_PREFIX = "daily-reel-dispatch:";
export const DAILY_REEL_DISPATCH_ALERT_KEY = "daily-reel-dispatch-failed";
export const DISPATCH_HOUR_START = 8;
export const DISPATCH_HOUR_END = 10;
const DISPATCH_REF = "master";
const LASTING_STATUSES = [401, 403, 404, 422];

export function dailyReelDispatchKey(date: string): string {
  return `${DAILY_REEL_DISPATCH_PREFIX}${date}`;
}

export function liveRunTitle(date: string): string {
  return `Daily Reel ${date}`;
}

export function shouldDispatchDailyReel(
  localHour: number,
  date: string,
  history: PriorRun[]
): boolean {
  if (localHour < DISPATCH_HOUR_START || localHour >= DISPATCH_HOUR_END)
    return false;
  const key = dailyReelDispatchKey(date);
  return !history.some((run) => run.alerts.includes(key));
}

type DispatchOutcome =
  | { kind: "started" }
  | { kind: "exists"; url: string }
  /** Like the GitHub issue filing, nothing to do without the token. */
  | { kind: "no-token" }
  /** `lasting`: GitHub refused the token, so later runs fail too. */
  | { kind: "failed"; why: string; lasting: boolean };

export async function dispatchDailyReel(
  env: Pick<Env, "GITHUB_ALERT_TOKEN">,
  date: string,
  nowMs: number
): Promise<DispatchOutcome> {
  const token = env.GITHUB_ALERT_TOKEN;
  if (!token) return { kind: "no-token" };
  const workflow = `/repos/${AIDR_REPO}/actions/workflows/${DAILY_REEL_WORKFLOW}`;
  try {
    const since = new Date(nowMs - 24 * 3600 * 1000).toISOString();
    const { workflow_runs } = await github<{
      workflow_runs: { display_title: string; html_url: string }[];
    }>(
      token,
      "GET",
      `${workflow}/runs?event=workflow_dispatch&created=%3E%3D${since}&per_page=30`
    );
    const live = workflow_runs.find(
      (run) => run.display_title === liveRunTitle(date)
    );
    if (live) return { kind: "exists", url: live.html_url };
    await github(token, "POST", `${workflow}/dispatches`, {
      ref: DISPATCH_REF,
      inputs: { dry_run: "false", date },
    });
    return { kind: "started" };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    const status = Number(why.match(/HTTP (\d{3})$/)?.[1]);
    return { kind: "failed", why, lasting: LASTING_STATUSES.includes(status) };
  }
}

export function dispatchFailedIssue(date: string, why: string): HealthIssue {
  return {
    key: DAILY_REEL_DISPATCH_ALERT_KEY,
    severity: "warning",
    title: "Daily video run not started",
    detail: `${date}: the Worker could not start ${DAILY_REEL_WORKFLOW}: ${why}`,
    evidence: [
      `GITHUB_ALERT_TOKEN on the Worker needs Actions: read and write on ${AIDR_REPO}`,
      `Start it by hand: ${rerunCommand(date)}`,
      "Otherwise daily-reel-kick.yml starts it, from 08:00 on a later fire",
    ],
  };
}

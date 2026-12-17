/**
 * What one review run does, decided from the environment before any model
 * call (scripts/claude-review.ts, ALGORITHM.md "Review agent"). No key means
 * the run is skipped, not failed: the agent is an add-on.
 */
import { AUDIENCE_TIMEZONE, localCalendarDate } from "../time.js";

export const REVIEW_MODEL_DEFAULT = "claude-sonnet-5-5";
export const REVIEW_EFFORT = "medium";
/** Model round trips in one run; the SDK stops with error_max_turns past it. */
export const REVIEW_MAX_TURNS = 60;
/**
 * The SDK stops with error_max_budget_usd past this estimated cost.
 * Three runs a day at this cap stay under REVIEW_MONTHLY_BUDGET_USD
 * even in a 31-day month (3 × 1.5 × 31 = 139.5).
 */
export const REVIEW_MAX_BUDGET_USD = 1.5;
/** Hard stop for the UTC month. A run does not start when this would not cover it. */
export const REVIEW_MONTHLY_BUDGET_USD = 150;

export type ReviewMode = "propose" | "apply";

/** A stored fix the runner can still write after the model stops. */
export interface PendingFix {
  id: number;
  run_id: string;
  kind: string;
  status: string;
}

/**
 * Accepted proposals from this run whose kind the run may write. The model is
 * told to call apply_fix itself; this is what is left when it does not.
 */
export function pendingContentFixes(
  actions: readonly PendingFix[],
  runId: string,
  kinds: readonly string[]
): PendingFix[] {
  const allowed = new Set(kinds);
  return actions.filter(
    (action) =>
      action.run_id === runId &&
      action.status === "proposed" &&
      allowed.has(action.kind) &&
      Number.isInteger(action.id)
  );
}

export type ReviewPlan =
  | { kind: "skip"; reason: string }
  | { kind: "error"; reason: string }
  | {
      kind: "run";
      runId: string;
      day: string;
      mode: ReviewMode;
      model: string;
      auth:
        | { ANTHROPIC_AUTH_TOKEN: string }
        | { ANTHROPIC_API_KEY: string }
        | { CLAUDE_CODE_OAUTH_TOKEN: string };
      adminToken: string;
      baseUrl: string;
    };

const DAY_MS = 24 * 3600 * 1000;
const set = (value: string | undefined) =>
  value?.trim() ? value.trim() : null;

export function planReviewRun(
  env: Record<string, string | undefined>,
  now: number
): ReviewPlan {
  const authToken = set(env.ANTHROPIC_AUTH_TOKEN);
  const apiKey = set(env.ANTHROPIC_API_KEY);
  const oauth = set(env.CLAUDE_CODE_OAUTH_TOKEN);
  if (!authToken && !apiKey && !oauth)
    return { kind: "skip", reason: "no key" };
  const adminToken = set(env.NEWS_ADMIN_TOKEN);
  if (!adminToken)
    return { kind: "error", reason: "NEWS_ADMIN_TOKEN is not set" };
  const mode = set(env.CLAUDE_AGENT_MODE) ?? "propose";
  if (mode !== "propose" && mode !== "apply") {
    return {
      kind: "error",
      reason: "CLAUDE_AGENT_MODE must be propose or apply",
    };
  }
  const day =
    set(env.CLAUDE_AGENT_DATE) ??
    localCalendarDate(now - DAY_MS, AUDIENCE_TIMEZONE);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return { kind: "error", reason: "CLAUDE_AGENT_DATE must be YYYY-MM-DD" };
  }
  const githubRun = set(env.GITHUB_RUN_ID);
  return {
    kind: "run",
    runId: githubRun ? `gh-${githubRun}` : `local-${now}`,
    day,
    mode,
    model: set(env.CLAUDE_AGENT_MODEL) ?? REVIEW_MODEL_DEFAULT,
    auth: authToken
      ? { ANTHROPIC_AUTH_TOKEN: authToken }
      : apiKey
        ? { ANTHROPIC_API_KEY: apiKey }
        : { CLAUDE_CODE_OAUTH_TOKEN: oauth as string },
    adminToken,
    baseUrl: (set(env.AIDR_BASE_URL) ?? "https://aidr.today").replace(
      /\/$/,
      ""
    ),
  };
}

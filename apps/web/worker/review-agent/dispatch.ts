/**
 * Starts the content review after a news run finishes (ALGORITHM.md
 * "Review agent"). A failed kick is logged and never thrown, so ingest
 * still closes.
 */
import { AUDIENCE_TIMEZONE, localCalendarDate } from "../time.js";

const DISPATCH_URL =
  "https://api.github.com/repos/duyet/aidr/actions/workflows/claude-review.yml/dispatches";
/** Three starts a day. The cron in claude-review.yml uses the same spacing. */
const REVIEW_GAP_MS = 8 * 60 * 60 * 1000;

interface ReviewDispatchEnv {
  DB: D1Database;
  CLAUDE_AGENT_ENABLED?: string;
  CLAUDE_AGENT_MODE?: string;
  GITHUB_REVIEW_DISPATCH_TOKEN?: string;
}

export async function dispatchEditionReview(
  env: ReviewDispatchEnv,
  finishedAtMs: number
): Promise<void> {
  try {
    await kick(env, finishedAtMs);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`content review dispatch failed: ${message}`);
  }
}

async function kick(
  env: ReviewDispatchEnv,
  finishedAtMs: number
): Promise<void> {
  const token = env.GITHUB_REVIEW_DISPATCH_TOKEN?.trim() ?? "";
  if (env.CLAUDE_AGENT_ENABLED !== "true" || token.length === 0) return;

  const day = localCalendarDate(finishedAtMs, AUDIENCE_TIMEZONE);
  const recent = await env.DB.prepare(
    `SELECT id FROM agent_runs WHERE day = ? AND started_at > ? LIMIT 1`
  )
    .bind(day, finishedAtMs - REVIEW_GAP_MS)
    .first<{ id: string }>();
  if (recent) return;

  const raw = env.CLAUDE_AGENT_MODE?.trim();
  const mode = raw === "propose" || raw === "apply" ? raw : "propose";
  const res = await fetch(DISPATCH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "aidr-review",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({
      ref: "master",
      inputs: { date: day, mode },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    console.error(`content review dispatch failed: HTTP ${res.status}`);
  }
}

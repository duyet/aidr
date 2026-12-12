import { AIDR_REPO, github } from "../owner-alerts.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";

/**
 * Starts `.github/workflows/story-thumbs.yml` as soon as a run publishes
 * stories. GitHub fires a half-hourly cron of this repo only 2 or 3 times a
 * day (the story cards one, measured 2026-11-28 to 12-10), so that cron is a
 * backstop. Needs `GITHUB_ALERT_TOKEN` with Actions: write, the scope the
 * daily reel dispatch already asks for; without it this logs a warning.
 */
export async function dispatchThumbRender(
  ctx: IngestContext,
  published: number
): Promise<void> {
  if (published === 0 || ctx.mode.dryRun) return;
  const token = ctx.env.GITHUB_ALERT_TOKEN;
  if (!token) {
    console.warn(
      "thumbnail dispatch: GITHUB_ALERT_TOKEN is not set, the cron backstop renders the thumbnails"
    );
    return;
  }
  await safeStep(ctx.step, "dispatch-thumbs", null, async () => {
    try {
      await github(
        token,
        "POST",
        `/repos/${AIDR_REPO}/actions/workflows/story-thumbs.yml/dispatches`,
        { ref: "master" }
      );
    } catch (error) {
      console.warn(`thumbnail dispatch failed: ${(error as Error).message}`);
    }
    return null;
  });
}

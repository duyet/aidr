import { AIDR_REPO, github } from "../owner-alerts.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";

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

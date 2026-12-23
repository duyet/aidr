import { AIDR_REPO, github } from "../owner-alerts.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";

/** The jobs that draw a new story's pictures off the Worker. */
const IMAGE_WORKFLOWS = [
  { step: "dispatch-thumbs", file: "story-thumbs.yml" },
  { step: "dispatch-og-cards", file: "og-cards.yml" },
] as const;

export async function dispatchImageRenders(
  ctx: IngestContext,
  published: number
): Promise<void> {
  if (published === 0 || ctx.mode.dryRun) return;
  const token = ctx.env.GITHUB_ALERT_TOKEN;
  if (!token) {
    console.warn(
      "image dispatch: GITHUB_ALERT_TOKEN is not set, the cron backstops render the thumbnails and share cards"
    );
    return;
  }
  for (const { step, file } of IMAGE_WORKFLOWS) {
    await safeStep(ctx.step, step, null, async () => {
      try {
        await github(
          token,
          "POST",
          `/repos/${AIDR_REPO}/actions/workflows/${file}/dispatches`,
          { ref: "master" }
        );
      } catch (error) {
        console.warn(`${step} failed: ${(error as Error).message}`);
      }
      return null;
    });
  }
}

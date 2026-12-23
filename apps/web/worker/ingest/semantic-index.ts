import { recordStep } from "../run-stats.js";
import {
  indexStories,
  type SemanticIndexStats,
} from "../semantic/index-stories.js";
import { safeErrorMessage, safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";

/** Step `semantic-index` (ALGORITHM.md "Semantic matching"). */
export async function indexStoryVectors(ctx: IngestContext): Promise<void> {
  const { step, env, steps } = ctx;
  if (env.SEMANTIC_INDEX !== "on") {
    recordStep(steps, "semantic-index", "skipped", "flag off");
    return;
  }
  const from = steps.length;
  const stats = await safeStep(
    step,
    "semantic-index",
    { indexed: 0, pruned: 0, reason: "step failed" },
    async (): Promise<SemanticIndexStats> => {
      try {
        return await indexStories(env, Date.now());
      } catch (error) {
        console.error("semantic-index step failed:", error);
        return {
          indexed: 0,
          pruned: 0,
          reason: `failed: ${safeErrorMessage(error)}`,
        };
      }
    },
    { steps }
  );
  const interrupted = steps
    .slice(from)
    .some((s) => s.name === "semantic-index" && s.action === "interrupted");
  if (interrupted) return;
  recordStep(
    steps,
    "semantic-index",
    stats.indexed + stats.pruned > 0 ? "indexed" : "skipped",
    [`${stats.indexed} added, ${stats.pruned} pruned`, stats.reason]
      .filter(Boolean)
      .join("; ")
  );
}

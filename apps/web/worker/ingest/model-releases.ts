import { releaseFactsOf, writeModelReleases } from "../model-releases/store.js";
import { recordStep } from "../run-stats.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";
import type { FetchedSource } from "./fetch.js";

/**
 * Upserts the model facts of every item fetched this run into
 * `model_releases`, new or already stored, so a release whose item was
 * dropped as a duplicate still gets its OpenRouter price or Hugging Face
 * license. No fetch and no model call: the facts came with the items.
 */
export async function collectModelReleases(
  ctx: IngestContext,
  fetchedBySource: readonly FetchedSource[]
): Promise<number> {
  const { step, env, steps } = ctx;
  const written = await safeStep(
    step,
    "model-releases",
    0,
    () =>
      writeModelReleases(
        env.DB,
        releaseFactsOf(fetchedBySource),
        Math.floor(Date.now() / 1000)
      ),
    { steps }
  );
  recordStep(steps, "model-releases", `${written} upserted`);
  return written;
}

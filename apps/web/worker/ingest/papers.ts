import { collectPapers, type PapersStepResult } from "../papers/store.js";
import { recordStep } from "../run-stats.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";

/** The paper catalog (ALGORITHM.md §10e "Paper catalog"): Daily Papers,
 *  trending and the arXiv listing into `papers`, off the news feed. No model
 *  call. A failed source is noted on the step line; the run goes on. */
export async function collectPaperCatalog(ctx: IngestContext): Promise<void> {
  const { step, env, steps } = ctx;
  const result = await safeStep<PapersStepResult | null>(
    step,
    "papers",
    null,
    () => collectPapers(env.DB, Date.now()),
    { steps }
  );
  recordStep(
    steps,
    "papers",
    result ? "done" : "skipped",
    result
      ? `${result.papers} papers changed, ${result.links} story links; ${result.notes.join(", ")}`
      : "papers step failed"
  );
}

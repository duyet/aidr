import { syncModelBenchmarks } from "../model-benchmarks/sync.js";
import { recordStep } from "../run-stats.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";

/**
 * The `model-benchmarks` step of the model-release ingest: pulls Epoch AI's
 * benchmark hub (daily) and, with AA_API_KEY, Artificial Analysis into D1 and
 * matches the rows to stored models (ALGORITHM.md, "Benchmarks"). Reports
 * rows written, models matched and source models left unmatched.
 */
export async function collectModelBenchmarks(
  ctx: IngestContext
): Promise<number> {
  const { step, env, steps } = ctx;
  const result = await safeStep(
    step,
    "model-benchmarks",
    null,
    () =>
      syncModelBenchmarks(env.DB, {
        nowSec: Math.floor(Date.now() / 1000),
        aaKey: env.AA_API_KEY,
      }),
    { steps }
  );
  if (!result) return 0;
  recordStep(
    steps,
    "model-benchmarks",
    `${result.written} written`,
    [
      `${result.matchedModels} models matched`,
      `${result.unmatchedModels} source models unmatched`,
      result.fetched.length
        ? `fetched ${result.fetched.join("+")}`
        : "no download due",
      ...result.failed,
    ].join(", ")
  );
  return result.written;
}

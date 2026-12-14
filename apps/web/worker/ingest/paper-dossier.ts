import { type SweepResult, sweepDossiers } from "../papers/dossier.js";
import { recordStep } from "../run-stats.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";

/** The paper dossier (ALGORITHM.md §10e "Paper dossier"): of the top 8 papers
 *  by trend score, the 3 whose sweep is due read their public sources into
 *  `paper_sources`. No model call; at most 8 subrequests a paper. Returns the
 *  subrequests it spent, which the deck step's full-text read comes out of. */
export async function collectPaperDossiers(
  ctx: IngestContext
): Promise<number> {
  const { step, env, steps } = ctx;
  const result = await safeStep<SweepResult | null>(
    step,
    "paper-dossier",
    null,
    () => sweepDossiers(env, Date.now()),
    { steps }
  );
  recordStep(
    steps,
    "paper-dossier",
    result ? "done" : "skipped",
    result
      ? [
          `${result.swept.length} of ${result.due} due papers swept (pool ${result.pool})`,
          `${result.changed} source rows changed`,
          `${result.subrequests} subrequests, ${result.firecrawl} firecrawl`,
          ...result.swept.map(
            (p) =>
              `${p.paperId} ${p.found} sources ${p.subrequests} req ${(p.ms / 1000).toFixed(1)}s`
          ),
          result.trendDayRows === undefined
            ? "trend day: not written"
            : result.trendDayRows > 0
              ? `trend day: ${result.trendDayRows} rows`
              : "trend day: already written",
          ...result.notes,
        ].join("; ")
      : "paper-dossier step failed"
  );
  return result?.subrequests ?? 0;
}

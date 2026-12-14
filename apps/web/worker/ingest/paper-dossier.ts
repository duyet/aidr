import { type SweepResult, sweepDossiers } from "../papers/dossier.js";
import {
  sweepThumbnails,
  type ThumbSweepResult,
} from "../papers/thumbnail-sweep.js";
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
              `${p.paperId} ${p.found} sources ${p.subrequests} req ${(p.ms / 1000).toFixed(1)}s thumb ${p.thumbnail ?? "none"}`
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
  const thumbSubrequests = await collectPaperThumbnails(ctx);
  return (result?.subrequests ?? 0) + thumbSubrequests;
}

/** Paper thumbnails (ALGORITHM.md §10e "Paper thumbnails"): the newest 3 papers
 *  with no picture get one. No model call; at most 3 subrequests a paper. */
async function collectPaperThumbnails(ctx: IngestContext): Promise<number> {
  const { step, env, steps } = ctx;
  const result = await safeStep<ThumbSweepResult | null>(
    step,
    "paper-thumbnails",
    null,
    () => sweepThumbnails(env, Date.now()),
    { steps }
  );
  recordStep(
    steps,
    "paper-thumbnails",
    result ? "done" : "skipped",
    result
      ? [
          `${result.found} of ${result.looked} papers got a picture`,
          ...result.swept.map(
            (p) => `${p.paperId} ${p.source ?? "none"} ${p.subrequests} req`
          ),
          ...result.notes,
        ].join("; ")
      : "paper-thumbnails step failed"
  );
  return result?.swept.reduce((sum, p) => sum + p.subrequests, 0) ?? 0;
}

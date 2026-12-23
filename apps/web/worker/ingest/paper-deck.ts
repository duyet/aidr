import {
  DECK_STEP_TIMEOUT_MS,
  type DeckStepResult,
  runPaperDecks,
} from "../papers/deck-step.js";
import { DOSSIER_RUN_SUBREQUESTS } from "../papers/dossier.js";
import { recordStep } from "../run-stats.js";
import { llmStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";

/** No step retry: a retry would spend the tokens again, and the next run picks the paper up. */
const DECK_STEP = {
  retries: { limit: 0, delay: 0 },
  timeout: `${Math.ceil(DECK_STEP_TIMEOUT_MS / 60_000)} minutes`,
} as const;

/** The step line: the allowance next to what the run spent, then one item per language. */
export function deckStepLine(r: DeckStepResult): string {
  const anyKept = r.langs.some((l) => l.ok);
  return [
    `${r.langs.filter((l) => l.ok).length} decks of ${r.langs.length} tries; ${r.due} papers due (pool ${r.pool}, ${r.today} today)`,
    `allowance: ${r.allowance.papers} paper, ${r.tokens} tokens (start gate ${r.allowance.tokens}), arXiv ${r.subrequests} of ${r.allowance.subrequests} (dossier budget), ${r.langs.reduce((n, l) => n + l.calls, 0)} model calls, ${(r.ms / 1000).toFixed(0)}s`,
    ...r.langs.map((l) => {
      // A kept language makes this a generated step. "failed" in that line
      // would page the run even though the deck was written.
      const outcome = l.ok ? "ok" : anyKept ? "not kept" : "failed";
      return `${l.paperId} ${l.lang} ${outcome} ${l.calls} calls ${l.tokens} tokens ${(l.ms / 1000).toFixed(0)}s${l.reason ? ` (${l.reason.slice(0, 120)})` : ""}`;
    }),
    ...(r.finding
      ? [
          `${r.finding.paperId} finding ${r.finding.kind ?? "not kept"} ${r.finding.calls} calls ${r.finding.tokens} tokens${r.finding.reason ? ` (${r.finding.reason.slice(0, 160)})` : ""}`,
        ]
      : []),
    ...r.notes,
  ].join("; ");
}

/** The paper deck (ALGORITHM.md §10e "Paper deck"); runs after push so a slow deck delays no delivery. Returns its tokens. */
export async function generatePaperDecks(
  ctx: IngestContext,
  dossierSubrequests: number
): Promise<number> {
  const { step, env, runId, steps } = ctx;
  const dry = ctx.mode.dryRun;
  const name = dry ? "paper-deck-preview" : "paper-deck";
  const result = await llmStep<DeckStepResult | null>(
    step,
    env,
    runId,
    name,
    null,
    async () => {
      const r = await runPaperDecks(env, Date.now(), {
        dryRun: dry,
        subrequestsLeft: DOSSIER_RUN_SUBREQUESTS - dossierSubrequests,
      });
      // The step's return value is kept for replay; decks live in D1, not there.
      return {
        ...r,
        langs: r.langs.map((l) => ({ ...l, deck: null })),
        finding: r.finding && { ...r.finding, findings: null },
      };
    },
    { config: DECK_STEP, steps }
  );
  recordStep(
    steps,
    "paper-deck",
    result === null
      ? "skipped"
      : result.langs.some((l) => l.ok) || result.finding?.kind
        ? "generated"
        : "skipped",
    result === null
      ? "paper-deck step failed"
      : dry
        ? `dry run, nothing written: ${deckStepLine(result)}`
        : deckStepLine(result)
  );
  return result?.tokens ?? 0;
}

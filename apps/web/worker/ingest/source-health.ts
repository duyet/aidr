import type { MergePlan } from "../dedupe.js";
import {
  carrySourceEmptyRuns,
  emptySourceHealth,
  parsePreviousStreaks,
  resolveSkipReason,
  type SourceRunHealth,
  type SourceStreaks,
} from "../source-health.js";
import {
  NOT_DRY_RUN_SQL,
  WORKFLOW_RUN_STARTED_AT_ORDER_SQL,
} from "../workflow-run.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext, NewRow, SourceRow } from "./context.js";
import type { FetchFailureReason } from "./fetch.js";

export function tallySourceOutcomes(
  sourceHealth: Record<string, SourceRunHealth>,
  newRows: readonly NewRow[],
  publishedRows: readonly NewRow[],
  mergePlan: MergePlan
): void {
  const publishedRowIds = new Set(publishedRows.map((row) => row.id));
  for (const row of newRows) {
    const health = sourceHealth[row.source.id];
    if (!health) continue;
    if (mergePlan.merged.has(row.id)) health.merged += 1;
    else if (publishedRowIds.has(row.id)) health.accepted += 1;
    else health.rejected += 1;
  }
}

export function resolveSkipReasons(
  sourceHealth: Record<string, SourceRunHealth>,
  fetchFailures: ReadonlyMap<string, FetchFailureReason>
): void {
  for (const [id, health] of Object.entries(sourceHealth)) {
    if (health.skipReason === "disabled") continue;
    health.skipReason = resolveSkipReason({
      failure: fetchFailures.get(id),
      fetched: health.fetched,
      newItems: health.accepted + health.rejected + health.merged,
      rejected: health.rejected,
    });
  }
}

export function previousHealthFromStreaks(
  previousStreaks: Record<string, SourceStreaks>
): Record<string, SourceRunHealth> {
  return Object.fromEntries(
    Object.entries(previousStreaks).map(([id, streaks]) => [
      id,
      { ...emptySourceHealth(), ...streaks },
    ])
  );
}

export const PREVIOUS_STREAKS_SQL = `SELECT stats FROM workflow_runs
             WHERE id != ? AND instr(stats, '"sourceHealth"') > 0
               AND instr(stats, '"sourceHealth":{}') = 0
               AND ${NOT_DRY_RUN_SQL}
             ORDER BY ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} DESC, id DESC
             LIMIT 1`;

export async function carrySourceStreaks(
  ctx: IngestContext,
  sourceHealth: Record<string, SourceRunHealth>,
  sources: readonly SourceRow[]
): Promise<void> {
  const { step, env, runId, steps } = ctx;
  const previousStreaks = await safeStep(
    step,
    "carry-source-streaks",
    {} as Record<string, SourceStreaks>,
    async () => {
      const { results } = await env.DB.prepare(PREVIOUS_STREAKS_SQL)
        .bind(runId)
        .all<{ stats: string | null }>();
      return parsePreviousStreaks(results?.[0]?.stats ?? null);
    },
    { steps }
  );
  const pushIds = new Set(
    sources
      .filter((source) => source.type === "push")
      .map((source) => source.id)
  );
  Object.assign(
    sourceHealth,
    carrySourceEmptyRuns(
      sourceHealth,
      previousHealthFromStreaks(previousStreaks),
      pushIds
    )
  );
}

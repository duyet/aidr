import { chunk } from "../chunk.js";
import { SCORE_BATCH_SIZE, scoreItems } from "../llm/score.js";
import { type RunStepInfo, recordStep } from "../run-stats.js";
import type { SourceRunHealth } from "../source-health.js";
import { jsonMap, mapEntries } from "../workflow-run.js";
import { llmStep } from "../workflow-step.js";
import { type IngestContext, LLM_STEP, type NewRow } from "./context.js";

export type ItemScore = Awaited<ReturnType<typeof scoreItems>>[number];

export function keyResultsById<R extends { i: number }>(
  rows: readonly { id: string }[],
  results: readonly R[]
): Map<string, R> {
  const map = new Map<string, R>();
  for (const result of results) {
    const row = rows[result.i];
    if (row) map.set(row.id, result);
  }
  return map;
}

export function tallyScored(
  sourceHealth: Record<string, SourceRunHealth>,
  newRows: readonly NewRow[],
  scored: ReadonlyMap<string, unknown>
): void {
  for (const row of newRows) {
    if (!scored.has(row.id)) continue;
    const health = sourceHealth[row.source.id];
    if (health) health.scored += 1;
  }
}

export function scoreStepRecord(
  newCount: number,
  scoredCount: number,
  interruption?: string
): { action: string; reason?: string } {
  if (newCount === 0) return { action: "skipped", reason: "no new items" };
  if (interruption && scoredCount === 0) {
    return { action: "interrupted", reason: interruption };
  }
  return {
    action: `scored ${scoredCount} items`,
    ...(interruption ? { reason: interruption } : {}),
  };
}

function interruptionSince(
  steps: readonly RunStepInfo[],
  name: string,
  from: number
): string | undefined {
  const mark = steps
    .slice(from)
    .find((step) => step.name === name && step.action === "interrupted");
  return mark ? (mark.reason ?? "interrupted") : undefined;
}

export async function scoreNewRows(
  ctx: IngestContext,
  newRows: readonly NewRow[]
): Promise<Map<string, ItemScore>> {
  const { step, env, runId, steps } = ctx;
  if (newRows.length === 0) {
    await llmStep(
      step,
      env,
      runId,
      "score",
      [] as [string, ItemScore][],
      async () => [],
      { config: LLM_STEP }
    );
    const record = scoreStepRecord(0, 0);
    recordStep(steps, "score", record.action, record.reason);
    return new Map();
  }

  const batches = chunk(newRows, SCORE_BATCH_SIZE);
  const scored = new Map<string, ItemScore>();
  let interruption: string | undefined;
  for (let index = 0; index < batches.length; index++) {
    const batch = batches[index] ?? [];
    const name = `score-${index}`;
    const from = steps.length;
    const entries = jsonMap(
      await llmStep(
        step,
        env,
        runId,
        `score-${index}`,
        [] as [string, ItemScore][],
        async () => {
          try {
            const results = await scoreItems(
              env,
              batch.map((row, i) => ({
                i,
                id: row.id,
                title: row.item.title,
                summary: row.item.summary,
                source: row.source.id,
              }))
            );
            return mapEntries(keyResultsById(batch, results));
          } catch (error) {
            console.error("score step failed:", error);
            return [];
          }
        },
        { config: LLM_STEP, steps }
      )
    );
    const batchInterrupted = interruptionSince(steps, name, from);
    if (batchInterrupted) {
      interruption = batchInterrupted;
      continue;
    }
    for (const [id, item] of entries) scored.set(id, item);
  }
  const record = scoreStepRecord(newRows.length, scored.size, interruption);
  recordStep(steps, "score", record.action, record.reason);
  return scored;
}

import { resetKeyMemory } from "../api-keys.js";
import { currentLlmCallRunId } from "./call-log.js";
import type { LlmTask } from "./types.js";
import { isWorkersAiModel } from "./workers-ai.js";

const NOT_FOUND_SKIP_MS = 15 * 60_000;
const RATE_LIMITED_SKIP_MS = 2 * 60_000;
const notFoundUntil = new Map<string, number>();
const rateLimitedUntil = new Map<string, number>();

function taskModelKey(task: LlmTask, model: string): string {
  return `${task} ${model}`;
}

function isSkipped(skips: Map<string, number>, key: string): boolean {
  const until = skips.get(key);
  if (until === undefined) return false;
  if (until > Date.now()) return true;
  skips.delete(key);
  return false;
}

let workersAiCappedUntil = 0;

/** The neuron cap is per account, so it takes out every Workers AI id. */
export function markWorkersAiCapped(): void {
  workersAiCappedUntil = new Date().setUTCHours(24, 0, 0, 0);
}

export function isRateLimited(model: string): boolean {
  if (isWorkersAiModel(model) && workersAiCappedUntil > Date.now()) return true;
  return isSkipped(rateLimitedUntil, model);
}

export function isUnavailable(task: LlmTask, model: string): boolean {
  return (
    isRateLimited(model) || isSkipped(notFoundUntil, taskModelKey(task, model))
  );
}

export function markUnavailable(
  task: LlmTask,
  model: string,
  status: number
): void {
  if (status === 404)
    notFoundUntil.set(
      taskModelKey(task, model),
      Date.now() + NOT_FOUND_SKIP_MS
    );
  if (status === 429)
    rateLimitedUntil.set(model, Date.now() + RATE_LIMITED_SKIP_MS);
}

export const RUN_TIMEOUT_BREAKER_THRESHOLD = 3;
const RUN_BREAKER_MAX_RUNS = 8;
const runTimeoutStreaks = new Map<string, Map<string, number>>();

function runStreaks(runId: string): Map<string, number> {
  let streaks = runTimeoutStreaks.get(runId);
  if (!streaks) {
    streaks = new Map();
    runTimeoutStreaks.set(runId, streaks);
    if (runTimeoutStreaks.size > RUN_BREAKER_MAX_RUNS) {
      const oldest = runTimeoutStreaks.keys().next().value;
      if (oldest !== undefined) runTimeoutStreaks.delete(oldest);
    }
  }
  return streaks;
}

export function isTrippedForRun(task: LlmTask, model: string): boolean {
  const runId = currentLlmCallRunId();
  if (!runId) return false;
  return (
    (runTimeoutStreaks.get(runId)?.get(taskModelKey(task, model)) ?? 0) >=
    RUN_TIMEOUT_BREAKER_THRESHOLD
  );
}

export function recordRunOutcome(
  task: LlmTask,
  model: string,
  timedOut: boolean
): void {
  const runId = currentLlmCallRunId();
  if (!runId) return;
  const streaks = runStreaks(runId);
  const key = taskModelKey(task, model);
  if (!timedOut) {
    streaks.delete(key);
    return;
  }
  const count = (streaks.get(key) ?? 0) + 1;
  streaks.set(key, count);
  if (count === RUN_TIMEOUT_BREAKER_THRESHOLD)
    console.warn(
      `anyrouter model ${model} skipped for ${task} in run ${runId} after ${count} consecutive timeouts`
    );
}

export function resetUnavailableModels(): void {
  notFoundUntil.clear();
  rateLimitedUntil.clear();
  workersAiCappedUntil = 0;
  runTimeoutStreaks.clear();
  resetKeyMemory();
}

import {
  redactLlmCallEntry,
  setLlmCallLogger,
  withLlmCallContext,
} from "./llm/call-log.js";
import type { LlmCallLogEntry } from "./llm/types.js";
import { sanitizeError } from "./telemetry-safe.js";
import type { Env } from "./types.js";

export const LLM_CALL_RETENTION_DAYS = 7;
const RETENTION_MS = LLM_CALL_RETENTION_DAYS * 24 * 60 * 60 * 1000;

const pendingLlmCallWrites = new Set<Promise<void>>();

function trackLlmCallWrite(write: Promise<void>): void {
  pendingLlmCallWrites.add(write);
  const settle = () => pendingLlmCallWrites.delete(write);
  write.then(settle, settle);
}

export async function flushLlmCallWrites(): Promise<void> {
  for (let pass = 0; pass < 5 && pendingLlmCallWrites.size > 0; pass++) {
    await Promise.allSettled([...pendingLlmCallWrites]);
  }
}

export function resetLlmCallLogState(): void {
  pendingLlmCallWrites.clear();
}

export function withRunLlmCallLogger<T>(
  env: Env,
  runId: string,
  callback: () => T
): T {
  setLlmCallLogger(createD1LlmCallLogger(env, runId));
  return withLlmCallContext(runId, callback);
}

export function createD1LlmCallLogger(
  env: Env,
  fallbackRunId?: string | null
): (entry: LlmCallLogEntry) => Promise<void> {
  return (entry) => {
    const write = (async () => {
      const safeEntry = redactLlmCallEntry(entry);
      const safeError = sanitizeError(safeEntry.error);
      const runId = entry.runId ?? fallbackRunId ?? null;
      try {
        const route =
          safeEntry.route && safeEntry.route.length > 0
            ? JSON.stringify(safeEntry.route.slice(0, 5))
            : null;
        await env.DB.prepare(
          `INSERT INTO llm_calls (
             ts, task, model, ok, tokens, duration_ms, error,
             prompt_chars, response_snippet,
             prompt_tokens, completion_tokens, cached_tokens,
             run_id, error_code, error_status, route, provider, call_id,
             cost_usd, request_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            safeEntry.ts,
            safeEntry.task,
            safeEntry.model,
            safeEntry.ok ? 1 : 0,
            safeEntry.tokens,
            safeEntry.durationMs,
            safeError?.message ?? null,
            safeEntry.promptChars,
            safeEntry.responseSnippet,
            safeEntry.promptTokens,
            safeEntry.completionTokens,
            safeEntry.cachedTokens,
            runId,
            safeError?.code ?? null,
            safeError?.status ?? null,
            route,
            safeEntry.provider ?? null,
            safeEntry.callId ?? null,
            safeEntry.costUsd ?? null,
            safeEntry.requestId ?? null
          )
          .run();
      } catch (error) {
        console.error("llm_calls insert failed:", error);
      }
    })();
    trackLlmCallWrite(write);
    return write;
  };
}

export async function pruneLlmCalls(env: Env): Promise<void> {
  try {
    await env.DB.prepare("DELETE FROM llm_calls WHERE ts < ?")
      .bind(Date.now() - RETENTION_MS)
      .run();
  } catch (error) {
    console.error("llm_calls retention delete failed:", error);
  }
}

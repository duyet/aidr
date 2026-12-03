import { AsyncLocalStorage } from "node:async_hooks";
import { canonicalLlmSnippet, sanitizeError } from "../telemetry-safe.js";
import type { LlmCallLogEntry, LlmCallLogger } from "./types.js";

export function newLlmCallId(): string {
  return crypto.randomUUID().slice(0, 8);
}

let llmCallLogger: LlmCallLogger | null = null;
const llmCallContext = new AsyncLocalStorage<string | null>();

/** Keeps concurrent workflow/admin operations attached to their own run id. */
export function withLlmCallContext<T>(runId: string, callback: () => T): T {
  return llmCallContext.run(runId, callback);
}

/** The run id the current async context is attached to, or null outside one.
 *  Read by the JEV panel review so its idempotency key is bound to the run and
 *  decision identity rather than to a fresh per-call random value. */
export function currentLlmCallRunId(): string | null {
  return llmCallContext.getStore() ?? null;
}

export function setLlmCallLogger(fn: LlmCallLogger | null): void {
  llmCallLogger = fn;
}

/** Labels sanitizeProviderError emits. callAnyrouter sanitizes once and
 *  redactLlmCallEntry sanitizes again, so a label must map to itself (a
 *  re-sanitized "anyrouter request timed out" used to become "anyrouter
 *  provider error"). */
const SANITIZED_LABEL =
  /^(?:anyrouter request failed: \d{3}|jev request failed: \d{3}|anyrouter request timed out|anyrouter budget exhausted|anyrouter chain exhausted|anyrouter invalid response|anyrouter bad output|anyrouter model not configured|anyrouter provider error)$/;

export function sanitizeProviderError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (SANITIZED_LABEL.test(message)) return message;
  const anyrouterStatus = message.match(
    /anyrouter request failed:\s*(\d{3})/i
  )?.[1];
  if (anyrouterStatus) return `anyrouter request failed: ${anyrouterStatus}`;
  const jevStatus = message.match(
    /jev(?: systemone)? request failed:\s*(\d{3})/i
  )?.[1];
  if (jevStatus) return `jev request failed: ${jevStatus}`;
  if (/timed out after \d+ms/i.test(message))
    return "anyrouter request timed out";
  if (/leftover budget too small/i.test(message))
    return "anyrouter budget exhausted";
  if (/chain exhausted/i.test(message)) return "anyrouter chain exhausted";
  const safe = sanitizeError(message);
  if (safe?.code === "bad_output") return "anyrouter bad output";
  if (safe?.code === "invalid_response") return "anyrouter invalid response";
  if (safe?.code === "not_configured") return "anyrouter model not configured";
  return "anyrouter provider error";
}

export function redactLlmCallEntry(entry: LlmCallLogEntry): LlmCallLogEntry {
  // A failed call keeps a descriptor of what failed, never the text;
  // reviewer and `sensitive` calls keep nothing.
  const keepSnippet = !entry.ok && !entry.sensitive && entry.task !== "review";
  return {
    ...entry,
    error: entry.error ? sanitizeProviderError(entry.error) : null,
    responseSnippet: keepSnippet
      ? canonicalLlmSnippet(entry.responseSnippet)
      : null,
    sensitive: undefined,
  };
}

/** Fire-and-forget: a throwing or rejecting logger must never fail or
 * change the outcome of callAnyrouter/scoreItems/translateItems/generateTldr.
 * Exported so non-chat callers (e.g. the SystemOne decision client) can log
 * to the same `llm_calls` observability table. */
export function logLlmCall(entry: LlmCallLogEntry): void {
  if (!llmCallLogger) return;
  const contextualEntry = llmCallContext.getStore()
    ? { ...entry, runId: llmCallContext.getStore() ?? entry.runId }
    : entry;
  try {
    const result = llmCallLogger(redactLlmCallEntry(contextualEntry));
    if (result && typeof (result as Promise<void>).then === "function") {
      (result as Promise<void>).catch((error) => {
        console.error(
          "llm call logger rejected:",
          sanitizeProviderError(error)
        );
      });
    }
  } catch (error) {
    console.error("llm call logger threw:", sanitizeProviderError(error));
  }
}

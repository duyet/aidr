import { AsyncLocalStorage } from "node:async_hooks";
import { canonicalLlmSnippet, sanitizeError } from "../telemetry-safe.js";
import type { LlmCallLogEntry, LlmCallLogger } from "./types.js";

export function newLlmCallId(): string {
  return crypto.randomUUID().slice(0, 8);
}

let llmCallLogger: LlmCallLogger | null = null;
const llmCallContext = new AsyncLocalStorage<string | null>();

export function withLlmCallContext<T>(runId: string, callback: () => T): T {
  return llmCallContext.run(runId, callback);
}

export function currentLlmCallRunId(): string | null {
  return llmCallContext.getStore() ?? null;
}

export function setLlmCallLogger(fn: LlmCallLogger | null): void {
  llmCallLogger = fn;
}

const SANITIZED_LABEL =
  /^(?:anyrouter request failed: \d{3}|jev request failed: \d{3}|anyrouter request timed out|anyrouter budget exhausted|anyrouter chain exhausted|anyrouter invalid response|anyrouter bad output|anyrouter model not configured|anyrouter provider error|workers ai daily neuron cap reached|workers ai out of capacity|workers ai request failed: (?:\d{4}|no code))$/;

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
  const refused = /^check refused:\s*(.+)$/i.exec(message.trim());
  if (refused) {
    const reason = refused[1].replace(/\s+/g, " ").slice(0, 160);
    return `check refused: ${reason}`;
  }
  if (safe?.code === "invalid_response") return "anyrouter invalid response";
  if (safe?.code === "not_configured") return "anyrouter model not configured";
  return "anyrouter provider error";
}

export function redactLlmCallEntry(entry: LlmCallLogEntry): LlmCallLogEntry {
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

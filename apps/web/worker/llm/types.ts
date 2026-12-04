export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

export interface LlmUsageBreakdown {
  tokens: number;
  promptTokens: number | null;
  completionTokens: number | null;
  cachedTokens: number | null;
  /** USD AnyRouter charged (`usage.cost`); null when not reported. */
  costUsd: number | null;
}

export interface AnyrouterCompletion extends LlmUsageBreakdown {
  content: string;
}

export interface AnyrouterCallResult extends AnyrouterCompletion {
  /** Actual model that served the completion (after fallback selection). */
  model: string;
}

/** Labels a call by which pipeline stage issued it, for the `llm_calls`
 * observability log. "other" covers callers outside this file (dedupe's
 * clustering, translation QA) that don't pass an explicit label. */
export type LlmTask =
  | "score"
  | "translate"
  | "summarize"
  | "tldr"
  | "cluster"
  /** The unmerge's same-story check of restore candidates (#797): the
   *  cluster prompt, run from an admin request, never from ingest. */
  | "unmerge-dup-check"
  | "review"
  | "mail"
  | "caption"
  | "other";

/** One row of the `llm_calls` observability log: one entry per model
 * attempted inside callAnyrouter's fallback loop, including failed
 * attempts before a fallback succeeded. */
export interface LlmCallLogEntry {
  ts: number;
  /** Authoritative workflow/operation identity; never inferred by readers. */
  runId?: string | null;
  task: LlmTask;
  model: string;
  ok: boolean;
  tokens: number;
  promptTokens: number | null;
  completionTokens: number | null;
  cachedTokens: number | null;
  durationMs: number;
  error: string | null;
  promptChars: number;
  /** Failure descriptor from `providerErrorSnippet` or
   * `modelOutputSnippet`, never response text. Redaction nulls it for ok,
   * `sensitive` and review rows and for anything that is not a descriptor. */
  responseSnippet: string | null;
  sensitive?: boolean;
  /** Requested id → resolved model(s), e.g. ["@preset/aidr", "x/y"]. */
  route?: string[] | null;
  /** Upstream provider that served the attempt, when reported. */
  provider?: string | null;
  /** Shared by every attempt of one callAnyrouter/callSystemOne
   *  invocation, so a fallback chain reads as one call. */
  callId?: string | null;
  /** USD AnyRouter reported for the attempt; null without usage. */
  costUsd?: number | null;
  /** AnyRouter request id, kept for failure reports. */
  requestId?: string | null;
}

export type LlmCallLogger = (entry: LlmCallLogEntry) => void | Promise<void>;

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

export interface LlmUsageBreakdown {
  tokens: number;
  promptTokens: number | null;
  completionTokens: number | null;
  cachedTokens: number | null;
  costUsd: number | null;
}

export interface AnyrouterCompletion extends LlmUsageBreakdown {
  content: string;
}

export interface AnyrouterCallResult extends AnyrouterCompletion {
  model: string;
}

export type LlmTask =
  | "score"
  | "translate"
  | "summarize"
  | "tldr"
  | "story-card"
  | "cluster"
  /** The unmerge's same-story check of restore candidates (#797): the
   *  cluster prompt, run from an admin request, never from ingest. */
  | "unmerge-dup-check"
  | "review"
  | "mail"
  | "caption"
  | "paper-deck"
  | "paper"
  | "agent"
  | "other";

export interface LlmCallLogEntry {
  ts: number;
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
  responseSnippet: string | null;
  sensitive?: boolean;
  route?: string[] | null;
  provider?: string | null;
  callId?: string | null;
  costUsd?: number | null;
  requestId?: string | null;
}

export type LlmCallLogger = (entry: LlmCallLogEntry) => void | Promise<void>;

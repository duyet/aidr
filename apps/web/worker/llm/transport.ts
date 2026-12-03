import type { Env } from "../types.js";
import { extractLastJsonObject } from "./json.js";
import type {
  AnyrouterCompletion,
  ChatMessage,
  LlmUsageBreakdown,
} from "./types.js";

// Generous ceiling: some anyrouter-routed models (e.g. reasoning models
// like stepfun-ai/step-3.7-flash) spend a large chunk of the token budget
// on hidden `message.reasoning` before ever emitting `message.content`. A
// low max_tokens starves the actual answer entirely.
export const MAX_TOKENS = 8192;
const MAX_STREAM_CONTENT_CHARS = 100_000;
export const REQUEST_TIMEOUT_MS = 120_000;

/** Anyrouter reports usage in camelCase on the streaming metadata event and in
 * snake_case on non-streaming responses. Cache hits appear as cachedTokens
 * (anyrouter_metadata) or prompt_tokens_details.cached_tokens. */
interface Usage {
  total_tokens?: number;
  totalTokens?: number;
  prompt_tokens?: number;
  promptTokens?: number;
  inputTokens?: number;
  completion_tokens?: number;
  completionTokens?: number;
  outputTokens?: number;
  cached_tokens?: number;
  cachedTokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
  cost?: unknown;
}

interface StreamEvent {
  object?: string;
  /** Upstream model id on content chunks (e.g. "x/y:free"). */
  model?: string;
  /** Upstream provider name on content chunks (e.g. "AtlasCloud"). */
  provider?: string;
  choices?: { delta?: { content?: string; reasoning?: string } }[];
  usage?: Usage;
  // The trailing metadata frame has been seen nesting usage under either key.
  metadata?: { usage?: Usage };
  /** `model` is the catalog model a preset/router resolved to. */
  anyrouter_metadata?: { usage?: Usage; model?: string; requestId?: string };
  error?: { code?: unknown; message?: unknown };
}

/** What actually served an attempt: the requested id, then each id a
 *  preset/router resolved to, plus the upstream provider. Filled while the
 *  stream is read, so a failed attempt keeps whatever was seen. */
export interface LlmRouteTrace {
  resolved: string | null;
  upstream: string | null;
  provider: string | null;
  /** AnyRouter request id (`X-Request-ID`, else stream metadata). */
  requestId?: string | null;
}

const REQUEST_ID_RE = /^req_[A-Za-z0-9]{1,64}$/;

function safeRequestId(value: unknown): string | null {
  return typeof value === "string" && REQUEST_ID_RE.test(value) ? value : null;
}

const ROUTE_HOP_RE = /^[A-Za-z0-9@][A-Za-z0-9._:/@-]{0,119}$/;

function routeHop(value: unknown): string | null {
  return typeof value === "string" && ROUTE_HOP_RE.test(value) ? value : null;
}

export function buildRoute(requested: string, trace: LlmRouteTrace): string[] {
  const route = [requested];
  for (const hop of [trace.resolved, trace.upstream]) {
    if (hop && hop !== route[route.length - 1]) route.push(hop);
  }
  return route;
}

function pickNumber(...values: unknown[]): number | null {
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

function parseUsage(usage: Usage): LlmUsageBreakdown {
  const promptTokens = pickNumber(
    usage.prompt_tokens,
    usage.promptTokens,
    usage.inputTokens
  );
  const completionTokens = pickNumber(
    usage.completion_tokens,
    usage.completionTokens,
    usage.outputTokens
  );
  const cachedTokens = pickNumber(
    usage.cached_tokens,
    usage.cachedTokens,
    usage.prompt_tokens_details?.cached_tokens
  );
  const total = pickNumber(usage.total_tokens, usage.totalTokens);
  const tokens = total ?? (promptTokens ?? 0) + (completionTokens ?? 0);
  const costUsd =
    typeof usage.cost === "number" &&
    Number.isFinite(usage.cost) &&
    usage.cost >= 0
      ? usage.cost
      : null;
  return { tokens, promptTokens, completionTokens, cachedTokens, costUsd };
}

function emptyUsage(): LlmUsageBreakdown {
  return {
    tokens: 0,
    promptTokens: null,
    completionTokens: null,
    cachedTokens: null,
    costUsd: null,
  };
}

/** Long prompts used to come back as `{"object":"chat.completion.queued",
 * "id":"req_…","choices":[],"queue_position":N}` instead of a completion, and
 * anyrouter exposes no endpoint that resolves such a request id. Streaming
 * bypasses the queue entirely, so this is only a defensive check. */
function isQueued(data: { object?: string }): boolean {
  return typeof data.object === "string" && data.object.endsWith(".queued");
}

/** The message format is what `markUnavailable` and `sanitizeError` read;
 *  the fields let the failure snippet keep allowlisted parts of the body. */
export class ProviderHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string
  ) {
    super(`anyrouter request failed: ${status} ${body}`);
  }
}

async function readBoundedErrorBody(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      body += decoder.decode(value, { stream: true });
      if (body.length > 4_096) {
        await reader.cancel().catch(() => {});
        return body.slice(0, 4_096);
      }
    }
    body += decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
  return body;
}

/** `ANYROUTER_MODEL` and its per-task overrides hold either one model id or a
 * comma-separated fallback chain. */
export function parseModels(spec: string | undefined): string[] {
  return (spec ?? "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
}

/** Claude ids reject `temperature` with a 400 (caption-eval judge on
 * claude-opus-5-5, 2026-10-14), even where the AnyRouter catalog lists the
 * parameter, so the id prefix decides rather than the catalog. */
function acceptsTemperature(model: string): boolean {
  return !model.startsWith("anthropic/");
}

/**
 * Streams a chat completion from one model. `stream: true` is not an
 * optimization here — it is the only request shape anyrouter answers inline
 * for large prompts.
 */
export async function streamCompletion(
  env: Env,
  model: string,
  messages: ChatMessage[],
  opts: {
    json?: boolean;
    timeoutMs: number;
    signal?: AbortSignal;
    maxTokens?: number;
    strictOutput?: boolean;
    maxOutputChars?: number;
    onToken?: () => void;
    trace?: LlmRouteTrace;
  }
): Promise<AnyrouterCompletion> {
  const baseUrl = env.ANYROUTER_BASE_URL || "https://anyrouter.dev/api/v1";
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.ANYROUTER_API_KEY}`,
      // Anyrouter reads both for dashboard app attribution.
      "HTTP-Referer": "https://aidr.today",
      "X-Title": "AI;DR",
      "X-AnyRouter-Title": "AI;DR",
      "X-AnyRouter-Source": "web-app",
      "X-AnyRouter-Categories": "writing-assistant",
    },
    body: JSON.stringify({
      model,
      messages,
      ...(acceptsTemperature(model) ? { temperature: 0 } : {}),
      max_tokens: opts.maxTokens ?? MAX_TOKENS,
      stream: true,
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
    }),
    signal: opts.signal ?? AbortSignal.timeout(opts.timeoutMs),
  });

  // Read before the status check so a failed attempt keeps its id too.
  if (opts.trace) {
    opts.trace.requestId = safeRequestId(res.headers.get("x-request-id"));
  }
  if (!res.ok) {
    const body = await readBoundedErrorBody(res);
    const requested = opts.maxTokens ?? MAX_TOKENS;
    const afford = /can only afford (\d+)/i.exec(body);
    const affordable = afford ? Number(afford[1]) : 0;
    if (res.status === 402 && affordable > 0 && affordable < requested) {
      return streamCompletion(env, model, messages, {
        ...opts,
        maxTokens: affordable,
      });
    }
    throw new ProviderHttpError(res.status, body);
  }
  if (!res.body) throw new Error("anyrouter response missing content");

  let content = "";
  let reasoning = "";
  let usageBreakdown = emptyUsage();
  let sawEvent = false;
  let queued = false;
  let rawBody = "";
  let buffer = "";
  let done = false;

  // Server-sent events arrive as `data: {…}` lines terminated by `data: [DONE]`,
  // and a single chunk can split a line in half, so lines are cut out of a
  // rolling buffer rather than per chunk.
  const consumeLine = (line: string): void => {
    if (!line.startsWith("data:")) return;
    const payload = line.slice("data:".length).trim();
    if (payload === "[DONE]") {
      done = true;
      return;
    }
    let event: StreamEvent;
    try {
      event = JSON.parse(payload) as StreamEvent;
    } catch {
      return; // keep-alives and other noise
    }
    sawEvent = true;
    if (event.error) {
      const code = Number(event.error.code);
      throw new ProviderHttpError(
        code >= 400 && code <= 599 ? code : 502,
        payload
      );
    }
    if (isQueued(event)) queued = true;
    if (opts.trace) {
      const resolved = routeHop(event.anyrouter_metadata?.model);
      if (resolved) opts.trace.resolved = resolved;
      const upstream = routeHop(event.model);
      if (upstream && !event.anyrouter_metadata) opts.trace.upstream = upstream;
      const provider = routeHop(event.provider);
      if (provider) opts.trace.provider = provider;
      opts.trace.requestId ??= safeRequestId(
        event.anyrouter_metadata?.requestId
      );
    }
    const delta = event.choices?.[0]?.delta;
    const outputLimit = opts.maxOutputChars ?? MAX_STREAM_CONTENT_CHARS;
    if (delta?.content || delta?.reasoning) opts.onToken?.();
    if (delta?.content) {
      if (content.length + delta.content.length > outputLimit) {
        throw new Error("anyrouter response exceeded output bound");
      }
      content += delta.content;
    }
    if (delta?.reasoning) {
      if (reasoning.length + delta.reasoning.length > outputLimit) {
        throw new Error("anyrouter response exceeded output bound");
      }
      reasoning += delta.reasoning;
    }
    const usage =
      event.usage ?? event.anyrouter_metadata?.usage ?? event.metadata?.usage;
    if (usage) {
      // A later usage event without `cost` must not erase an earlier one.
      const parsed = parseUsage(usage);
      usageBreakdown = {
        ...parsed,
        costUsd: parsed.costUsd ?? usageBreakdown.costUsd,
      };
    }
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (!done) {
      const { value, done: finished } = await reader.read();
      if (finished) break;
      const text = decoder.decode(value, { stream: true });
      const outputLimit = opts.maxOutputChars ?? MAX_STREAM_CONTENT_CHARS;
      // The bound is on model output (content/reasoning, checked per delta),
      // not on SSE framing: each event carries ~250 chars of JSON envelope,
      // so a 5K-token TL;DR streams >1MB raw. rawBody is only needed to
      // sniff a non-SSE queue receipt, so stop keeping it once events flow.
      if (!sawEvent) {
        if (rawBody.length + text.length > outputLimit) {
          throw new Error("anyrouter response exceeded output bound");
        }
        rawBody += text;
      }
      if (buffer.length + text.length > outputLimit) {
        throw new Error("anyrouter response exceeded output bound");
      }
      buffer += text;
      let newline = buffer.indexOf("\n");
      while (newline !== -1 && !done) {
        consumeLine(buffer.slice(0, newline).trim());
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
    }
    if (!done) consumeLine(buffer.trim());
  } finally {
    await reader.cancel().catch(() => {});
  }

  if (content.trim()) return { content, ...usageBreakdown };

  // Reasoning-model fallback: content came back empty, but the model may
  // have produced the JSON answer inside its `reasoning` field (e.g. right
  // before running out of budget, or because it never separated the two).
  if (reasoning && !opts.strictOutput) {
    const extracted = extractLastJsonObject(reasoning);
    if (extracted) return { content: extracted, ...usageBreakdown };
  }

  // A body with no events at all is not a stream — most likely a queue receipt
  // delivered as plain JSON rather than as an event.
  if (!sawEvent && rawBody.trim()) {
    try {
      queued = isQueued(JSON.parse(rawBody) as { object?: string });
    } catch {
      // not JSON either; fall through to the generic error
    }
  }
  if (queued) throw new Error("anyrouter queued a streaming request");

  throw new Error("anyrouter response missing content");
}

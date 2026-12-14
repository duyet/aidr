import type { ApiKey } from "../api-keys.js";
import type { Env } from "../types.js";
import { extractLastJsonObject } from "./json.js";
import type {
  AnyrouterCompletion,
  ChatMessage,
  LlmUsageBreakdown,
} from "./types.js";

export const MAX_TOKENS = 8192;
const MAX_STREAM_CONTENT_CHARS = 100_000;
export const REQUEST_TIMEOUT_MS = 120_000;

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
  model?: string;
  provider?: string;
  choices?: { delta?: { content?: string; reasoning?: string } }[];
  usage?: Usage;
  metadata?: { usage?: Usage };
  anyrouter_metadata?: { usage?: Usage; model?: string; requestId?: string };
  error?: { code?: unknown; message?: unknown };
}

export interface LlmRouteTrace {
  resolved: string | null;
  upstream: string | null;
  provider: string | null;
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

function isQueued(data: { object?: string }): boolean {
  return typeof data.object === "string" && data.object.endsWith(".queued");
}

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

export function parseModels(spec: string | undefined): string[] {
  return (spec ?? "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
}

function acceptsTemperature(model: string): boolean {
  return !model.startsWith("anthropic/");
}

export async function streamCompletion(
  env: Env,
  model: string,
  messages: ChatMessage[],
  opts: {
    /** One key of the chain; `callAnyrouter` walks the chain. */
    apiKey: ApiKey;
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
      Authorization: `Bearer ${opts.apiKey}`,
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
      return;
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

  if (reasoning && !opts.strictOutput) {
    const extracted = extractLastJsonObject(reasoning);
    if (extracted) return { content: extracted, ...usageBreakdown };
  }

  if (!sawEvent && rawBody.trim()) {
    try {
      queued = isQueued(JSON.parse(rawBody) as { object?: string });
    } catch {}
  }
  if (queued) throw new Error("anyrouter queued a streaming request");

  throw new Error("anyrouter response missing content");
}

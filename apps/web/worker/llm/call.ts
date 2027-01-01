import { parseApiKeys, withApiKeys } from "../api-keys.js";
import { modelOutputSnippet, providerErrorSnippet } from "../telemetry-safe.js";
import type { Env } from "../types.js";
import {
  isRateLimited,
  isTrippedForRun,
  isUnavailable,
  markUnavailable,
  markWorkersAiCapped,
  recordRunOutcome,
} from "./breaker.js";
import { logLlmCall, newLlmCallId, sanitizeProviderError } from "./call-log.js";
import { parseJson } from "./json.js";
import {
  FIRST_TOKEN_MAX_MS,
  MODEL_SLICE_MAX_MS,
  modelAttemptTimeoutMs,
  raceTimeout,
  workersAiReserveMs,
} from "./timeouts.js";
import {
  buildRoute,
  type LlmRouteTrace,
  MAX_TOKENS,
  ProviderHttpError,
  parseModels,
  REQUEST_TIMEOUT_MS,
  streamCompletion,
} from "./transport.js";
import type {
  AnyrouterCallResult,
  AnyrouterCompletion,
  ChatMessage,
  LlmTask,
} from "./types.js";
import {
  isWorkersAiModel,
  runWorkersAi,
  WorkersAiBusyError,
  WorkersAiCapError,
} from "./workers-ai.js";

const REFUSAL_MARK = "\n\nYour previous answer was refused: ";

export function cleanRefusal(reason: string): string {
  return reason.replace(/\s+/g, " ").trim().slice(0, 160);
}

function withRefusal(messages: ChatMessage[], reason: string): ChatMessage[] {
  const note = `${REFUSAL_MARK}${reason}\nFix only that and answer again.`;
  return messages.map((message, index) => {
    if (index !== messages.length - 1 || message.role !== "user")
      return message;
    if (message.content.includes(reason)) return message;
    const base = message.content.split(REFUSAL_MARK)[0] ?? message.content;
    return { ...message, content: base + note };
  });
}

export async function callAnyrouter(
  env: Env,
  messages: ChatMessage[],
  opts: {
    json?: boolean;
    modelSpec?: string;
    task?: LlmTask;
    timeoutMs?: number;
    maxTokens?: number;
    maxSliceMs?: number;
    firstTokenMs?: number;
    /** True accepts. False rejects with no reason. A string rejects and is
     *  the reason the next model in this chain is asked to fix. */
    accept?: (content: string) => boolean | string;
    sensitive?: boolean;
    strictOutput?: boolean;
    maxOutputChars?: number;
    validate?: (content: string) => boolean;
  } = {}
): Promise<AnyrouterCallResult> {
  const task = opts.task ?? "other";
  const configured = parseModels(opts.modelSpec || env.ANYROUTER_MODEL);
  if (configured.length === 0)
    throw new Error("anyrouter model is not configured");
  const callId = newLlmCallId();
  const live = configured.filter(
    (model) => !isUnavailable(task, model) && !isTrippedForRun(task, model)
  );
  const models =
    live.length > 0 ? live : configured.filter((m) => !isRateLimited(m));
  if (models.length === 0)
    throw new Error(
      "anyrouter chain exhausted: " +
        configured.map((model) => `${model}: rate limit cooldown`).join(" | ")
    );

  const budget = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const deadline = Date.now() + budget;
  const reserveMs = models.some(isWorkersAiModel)
    ? workersAiReserveMs(budget)
    : 0;
  const failures: string[] = [];
  let liveMessages = messages;
  const maxTokens = opts.maxTokens ?? MAX_TOKENS;
  const outputSnippet = (result: AnyrouterCompletion) =>
    modelOutputSnippet(result.content, {
      parse: parseJson,
      truncatedAtMax: (result.completionTokens ?? 0) >= maxTokens,
    });

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const onWorkersAi = isWorkersAiModel(model);
    const maxSliceMs = opts.maxSliceMs ?? MODEL_SLICE_MAX_MS;
    const timeoutMs =
      onWorkersAi || reserveMs === 0
        ? modelAttemptTimeoutMs(
            deadline - Date.now(),
            models.length - i,
            maxSliceMs
          )
        : modelAttemptTimeoutMs(
            deadline - Date.now() - reserveMs,
            models.slice(i).filter((m) => !isWorkersAiModel(m)).length,
            maxSliceMs,
            1
          );
    if (timeoutMs <= 0) {
      failures.push(`${model}: leftover budget too small`);
      continue;
    }
    const attemptStartedAt = Date.now();
    const promptChars = liveMessages.reduce(
      (sum, m) => sum + m.content.length,
      0
    );
    const abort = new AbortController();
    const trace: LlmRouteTrace = {
      resolved: null,
      upstream: null,
      provider: onWorkersAi ? "workers-ai" : null,
    };
    try {
      const result = await raceTimeout(
        async (onToken) => {
          if (onWorkersAi)
            return runWorkersAi(env, model, liveMessages, {
              signal: abort.signal,
              maxTokens: opts.maxTokens,
              maxOutputChars: opts.maxOutputChars,
            });
          // Read per hop: a malformed key fails the AnyRouter ids, not the call.
          const keys = parseApiKeys(env.ANYROUTER_API_KEY, "ANYROUTER_API_KEY");
          return withApiKeys("anyrouter", keys, (apiKey) =>
            streamCompletion(env, model, liveMessages, {
              apiKey,
              json: opts.json,
              timeoutMs,
              signal: abort.signal,
              maxTokens: opts.maxTokens,
              strictOutput: opts.strictOutput,
              maxOutputChars: opts.maxOutputChars,
              onToken,
              trace,
            })
          );
        },
        timeoutMs,
        `anyrouter model ${model}`,
        abort,
        onWorkersAi ? undefined : (opts.firstTokenMs ?? FIRST_TOKEN_MAX_MS)
      );
      const verdict = opts.accept?.(result.content);
      if (opts.accept && verdict !== true) {
        const reason =
          typeof verdict === "string" ? cleanRefusal(verdict) : null;
        const error = reason
          ? `check refused: ${reason}`
          : "anyrouter response failed accept check";
        logLlmCall({
          ts: attemptStartedAt,
          task,
          model,
          ok: false,
          tokens: result.tokens,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          cachedTokens: result.cachedTokens,
          durationMs: Date.now() - attemptStartedAt,
          error,
          promptChars,
          responseSnippet: outputSnippet(result),
          sensitive: opts.sensitive,
          route: buildRoute(model, trace),
          provider: trace.provider,
          callId,
          costUsd: result.costUsd,
          requestId: trace.requestId ?? null,
        });
        failures.push(`${model}: ${error}`);
        if (reason) liveMessages = withRefusal(messages, reason);
        continue;
      }
      recordRunOutcome(task, model, false);
      let usable = true;
      if (opts.validate) {
        try {
          usable = opts.validate(result.content);
        } catch {
          usable = false;
        }
      }
      logLlmCall({
        ts: attemptStartedAt,
        task,
        model,
        ok: usable,
        tokens: result.tokens,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        cachedTokens: result.cachedTokens,
        durationMs: Date.now() - attemptStartedAt,
        error: usable ? null : "anyrouter bad output",
        promptChars,
        responseSnippet: usable ? null : outputSnippet(result),
        sensitive: opts.sensitive,
        route: buildRoute(model, trace),
        provider: trace.provider,
        callId,
        costUsd: result.costUsd,
        requestId: trace.requestId ?? null,
      });
      if (!usable) {
        failures.push(`${model}: anyrouter bad output`);
        continue;
      }
      console.log(`llm completion served by ${model}`);
      return { ...result, model };
    } catch (error) {
      const status =
        error instanceof Error
          ? /^anyrouter request failed: (\d{3})\b/.exec(error.message)?.[1]
          : undefined;
      if (status) markUnavailable(task, model, Number(status));
      if (error instanceof WorkersAiBusyError)
        markUnavailable(task, model, 429);
      if (error instanceof WorkersAiCapError) markWorkersAiCapped();
      const msg = sanitizeProviderError(error);
      recordRunOutcome(task, model, msg === "anyrouter request timed out");
      failures.push(`${model}: ${msg}`);
      console.warn(`llm model ${model} failed: ${msg}`);
      logLlmCall({
        ts: attemptStartedAt,
        task,
        model,
        ok: false,
        tokens: 0,
        promptTokens: null,
        completionTokens: null,
        cachedTokens: null,
        durationMs: Date.now() - attemptStartedAt,
        error: msg,
        promptChars,
        responseSnippet:
          error instanceof ProviderHttpError
            ? providerErrorSnippet(error.status, error.body)
            : null,
        sensitive: opts.sensitive,
        route: buildRoute(model, trace),
        provider: trace.provider,
        callId,
        costUsd: null,
        requestId: trace.requestId ?? null,
      });
    }
  }

  throw new Error(
    "anyrouter chain exhausted: " +
      (failures.join(" | ") || "no models attempted")
  );
}

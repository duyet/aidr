import { parseApiKeys, withApiKeys } from "../api-keys.js";
import { modelOutputSnippet, providerErrorSnippet } from "../telemetry-safe.js";
import type { Env } from "../types.js";
import {
  isRateLimited,
  isTrippedForRun,
  isUnavailable,
  markUnavailable,
  recordRunOutcome,
} from "./breaker.js";
import { logLlmCall, newLlmCallId, sanitizeProviderError } from "./call-log.js";
import { parseJson } from "./json.js";
import {
  FIRST_TOKEN_MAX_MS,
  firstTokenWaitMs,
  MODEL_SLICE_MAX_MS,
  modelAttemptTimeoutMs,
  raceTimeout,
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
    accept?: (content: string) => boolean;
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
  const keys = parseApiKeys(env.ANYROUTER_API_KEY, "ANYROUTER_API_KEY");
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
  const failures: string[] = [];
  const promptChars = messages.reduce((sum, m) => sum + m.content.length, 0);
  const maxTokens = opts.maxTokens ?? MAX_TOKENS;
  const outputSnippet = (result: AnyrouterCompletion) =>
    modelOutputSnippet(result.content, {
      parse: parseJson,
      truncatedAtMax: (result.completionTokens ?? 0) >= maxTokens,
    });

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const timeoutMs = modelAttemptTimeoutMs(
      deadline - Date.now(),
      models.length - i,
      opts.maxSliceMs ?? MODEL_SLICE_MAX_MS
    );
    if (timeoutMs <= 0) {
      failures.push(`${model}: leftover budget too small`);
      continue;
    }
    const attemptStartedAt = Date.now();
    const abort = new AbortController();
    const trace: LlmRouteTrace = {
      resolved: null,
      upstream: null,
      provider: null,
    };
    try {
      const result = await raceTimeout(
        (onToken) =>
          withApiKeys("anyrouter", keys, (apiKey) =>
            streamCompletion(env, model, messages, {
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
          ),
        timeoutMs,
        `anyrouter model ${model}`,
        abort,
        firstTokenWaitMs(model, opts.firstTokenMs ?? FIRST_TOKEN_MAX_MS)
      );
      if (opts.accept && !opts.accept(result.content)) {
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
          error: "anyrouter response failed accept check",
          promptChars,
          responseSnippet: outputSnippet(result),
          sensitive: opts.sensitive,
          route: buildRoute(model, trace),
          provider: trace.provider,
          callId,
          costUsd: result.costUsd,
          requestId: trace.requestId ?? null,
        });
        failures.push(`${model}: anyrouter response failed accept check`);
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
      console.log(`anyrouter completion served by ${model}`);
      return { ...result, model };
    } catch (error) {
      const status =
        error instanceof Error
          ? /^anyrouter request failed: (\d{3})\b/.exec(error.message)?.[1]
          : undefined;
      if (status) markUnavailable(task, model, Number(status));
      const msg = sanitizeProviderError(error);
      recordRunOutcome(task, model, msg === "anyrouter request timed out");
      failures.push(`${model}: ${msg}`);
      console.warn(`anyrouter model ${model} failed: ${msg}`);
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

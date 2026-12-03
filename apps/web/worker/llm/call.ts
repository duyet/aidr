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

/**
 * Tries each model in the configured chain until one returns usable content.
 * Transport errors, non-200s, timeouts and empty/unusable completions all
 * advance to the next model; the last failure is rethrown if none succeed.
 */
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
    /** Fail an attempt that streams no token by then. Default FIRST_TOKEN_MAX_MS. */
    firstTokenMs?: number;
    /** A 200 with content that fails this check is a model failure so
     *  the next id in the chain can run (e.g. empty sanitize). */
    accept?: (content: string) => boolean;
    /** Suppress response snippets for prompts that can contain article data. */
    sensitive?: boolean;
    strictOutput?: boolean;
    maxOutputChars?: number;
    /** Post-call usability check. A false or throwing check logs the
     *  attempt as failed with error_code `bad_output` and moves to the next
     *  id, so a model that answers in prose cannot end the chain. When every
     *  id fails, the chain throws as on any other exhaustion. */
    validate?: (content: string) => boolean;
  } = {}
): Promise<AnyrouterCallResult> {
  const task = opts.task ?? "other";
  const configured = parseModels(opts.modelSpec || env.ANYROUTER_MODEL);
  if (configured.length === 0)
    throw new Error("anyrouter model is not configured");
  // Skipped ids (404/429, or the per-run timeout breaker) take no budget
  // slice. If every id is skipped, the 404 and timeout skips fail open so a
  // dashboard fix lands at once. A 429 skip never does: the quota stays
  // spent until its window resets, and failing open re-sent every item's
  // full chain (run 23b4ed50, 225 429s in 88 s).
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

  // One budget for the whole chain, so a long chain cannot outlive the
  // workflow step that a single call was sized to fit inside. Each attempt
  // is sized by modelAttemptTimeoutMs: leftover budget after a fast fail
  // goes to the next id (not locked to budget/n), and a hang is capped so
  // two fallbacks still run. raceTimeout aborts the fetch so a stalled
  // SSE body cannot leak subrequests into the next attempt.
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
          streamCompletion(env, model, messages, {
            json: opts.json,
            timeoutMs,
            signal: abort.signal,
            maxTokens: opts.maxTokens,
            strictOutput: opts.strictOutput,
            maxOutputChars: opts.maxOutputChars,
            onToken,
            trace,
          }),
        timeoutMs,
        `anyrouter model ${model}`,
        abort,
        opts.firstTokenMs ?? FIRST_TOKEN_MAX_MS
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
      // The chain moves on to the next model; only exhaustion is a failure.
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

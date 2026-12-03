/** Hang-cap for translate (3-item JSON). Score/TL;DR use a longer slice. */
export const MODEL_SLICE_MAX_MS = 25_000;
/** 15-item score / 16-bullet TL;DR JSON cannot finish in 25s; every
 *  model then logs 0 tokens and the chain looks 100% dead. */
export const SCORE_SLICE_MAX_MS = 70_000;
/** The ~26K-char bilingual TL;DR takes Laguna S 2.1 102-119s to finish
 *  (probe 2026-10-01), so a 90s cap killed it every time. Stays inside the
 *  first attempt's window (TLDR_TIMEOUT_MS - TLDR_RETRY_RESERVE_MS). */
export const TLDR_SLICE_MAX_MS = 135_000;
/** Translate used the 25s leftover cap; anyrouter/auto often needs longer
 *  to finish a 3-item JSON batch when it is the only hop. */
export const TRANSLATE_SLICE_MAX_MS = 60_000;
/** gemini-3-flash often answers in 4–7s, but on 2026-10-04 16 of 98
 *  translate calls died at the 20s first-token cap with zero tokens.
 *  The attempt slice is still the hang cap; this only stops the early abort. */
export const TRANSLATE_FIRST_TOKEN_MS = 35_000;
/** TL;DR hangs on luna died at the 20s first-token cap (#679); with one id
 *  there is no fallback slice to protect, so wait as long as translate. */
export const TLDR_FIRST_TOKEN_MS = 35_000;
const FALLBACK_FLOOR_MS = 20_000;

/**
 * Per-attempt budget: keep an even slice for up to two fallbacks, give the
 * rest (capped) to the current id. Fast failures therefore leave later
 * models far more than `budget / n`; a hang still cannot eat the deadline.
 */
export function modelAttemptTimeoutMs(
  remainingMs: number,
  remainingModels: number,
  maxSliceMs = MODEL_SLICE_MAX_MS
): number {
  if (remainingMs <= 0 || remainingModels <= 0) return 0;
  const even = remainingMs / remainingModels;
  const fallbacksToKeep = Math.min(remainingModels - 1, 2);
  const reserved = fallbacksToKeep * Math.min(FALLBACK_FLOOR_MS, even);
  return Math.max(1, Math.min(maxSliceMs, remainingMs - reserved));
}

/** A model that has not streamed a single token by now is treated as hung,
 *  so the rest of the chain keeps a real slice. Streaming models that work
 *  on AnyRouter reach a first token in 10-20s (probe 2026-10-01). */
export const FIRST_TOKEN_MAX_MS = 20_000;

/**
 * AbortSignal.timeout on fetch is not enough: a stalled SSE body read can
 * ignore the signal. Racing a timer guarantees the chain advances. Abort
 * the in-flight fetch so a hung stream does not leak subrequests into
 * the next attempt.
 *
 * `start` gets an `onToken` callback; when `firstTokenMs` is set and no
 * token arrives in time, the attempt fails early with a timeout.
 *
 * Once a timer fires, the attempt always fails with the timeout error.
 * abort() rejects the fetch synchronously, so without this the AbortError
 * would win the race and be logged as a provider error (run ddb11132).
 */
export function raceTimeout<T>(
  start: (onToken: () => void) => Promise<T>,
  ms: number,
  label: string,
  abort?: AbortController,
  firstTokenMs?: number
): Promise<T> {
  let timedOut: Error | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstTokenTimer: ReturnType<typeof setTimeout> | undefined;
  let rejectTimeout: (error: Error) => void = () => {};
  const timeout = new Promise<never>((_, reject) => {
    rejectTimeout = reject;
  });
  const fire = (error: Error) => {
    if (timedOut) return;
    timedOut = error;
    rejectTimeout(error);
    abort?.abort();
  };
  timer = setTimeout(
    () => fire(new Error(`${label} timed out after ${Math.round(ms)}ms`)),
    ms
  );
  if (firstTokenMs !== undefined && firstTokenMs < ms) {
    firstTokenTimer = setTimeout(
      () =>
        fire(
          new Error(
            `${label} timed out after ${Math.round(firstTokenMs)}ms waiting for a first token`
          )
        ),
      firstTokenMs
    );
  }
  const onToken = () => {
    if (firstTokenTimer !== undefined) clearTimeout(firstTokenTimer);
    firstTokenTimer = undefined;
  };
  const attempt = start(onToken).catch((error: unknown) => {
    throw timedOut ?? error;
  });
  return Promise.race([attempt, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
    if (firstTokenTimer !== undefined) clearTimeout(firstTokenTimer);
  });
}

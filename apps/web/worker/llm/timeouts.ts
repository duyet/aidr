export const MODEL_SLICE_MAX_MS = 25_000;
export const SCORE_SLICE_MAX_MS = 70_000;
export const TLDR_SLICE_MAX_MS = 135_000;
export const TRANSLATE_SLICE_MAX_MS = 60_000;
export const TRANSLATE_FIRST_TOKEN_MS = 35_000;
export const TLDR_FIRST_TOKEN_MS = 35_000;
const FALLBACK_FLOOR_MS = 20_000;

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

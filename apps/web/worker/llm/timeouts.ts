export const MODEL_SLICE_MAX_MS = 25_000;
export const SCORE_SLICE_MAX_MS = 70_000;
export const TLDR_SLICE_MAX_MS = 135_000;
export const TRANSLATE_SLICE_MAX_MS = 60_000;
export const TRANSLATE_FIRST_TOKEN_MS = 35_000;
export const TLDR_FIRST_TOKEN_MS = 35_000;
const FALLBACK_FLOOR_MS = 20_000;

const WORKERS_AI_RESERVE_MAX_MS = 90_000;

/** The part of a call's budget that AnyRouter hops cannot spend when the chain
 *  ends on Workers AI, so hung AnyRouter ids still leave it time to answer.
 *  Half, because Gemma needs 47s for a full TL;DR (2027-01-01) and that call
 *  has 170s: its slice is the reserve less 20s for GLM. */
export function workersAiReserveMs(budgetMs: number): number {
  return Math.min(WORKERS_AI_RESERVE_MAX_MS, budgetMs / 2);
}

/** `maxFallbacks`: how many later ids keep a slice. 1 when Workers AI has its
 *  own reserve behind them. */
export function modelAttemptTimeoutMs(
  remainingMs: number,
  remainingModels: number,
  maxSliceMs = MODEL_SLICE_MAX_MS,
  maxFallbacks = 2
): number {
  if (remainingMs <= 0 || remainingModels <= 0) return 0;
  const even = remainingMs / remainingModels;
  const fallbacksToKeep = Math.min(remainingModels - 1, maxFallbacks);
  const reserved = fallbacksToKeep * Math.min(FALLBACK_FLOOR_MS, even);
  return Math.max(1, Math.min(maxSliceMs, remainingMs - reserved));
}

export const FIRST_TOKEN_MAX_MS = 20_000;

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

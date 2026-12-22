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
 * Models that send no stream chunk until they have finished reasoning, so a
 * first-token cap cuts them off mid-thought. SubQ Savant 1.4 (2026-12-22, prod
 * llm_calls after the deploy): 3 of 8 card-summary batches answered in 11-26s,
 * the other 5 and all 4 translate calls hit the 35s first-token cap with no
 * token, while SubQ itself logged no error. These get only the attempt's slice.
 */
const HOLDS_FIRST_TOKEN = new Set(["subquadratic/subq-savant-1.4"]);

export function firstTokenWaitMs(
  model: string,
  firstTokenMs: number
): number | undefined {
  return HOLDS_FIRST_TOKEN.has(model) ? undefined : firstTokenMs;
}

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

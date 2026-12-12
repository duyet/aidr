import { AsyncLocalStorage } from "node:async_hooks";

export const SERVER_TIMING_HEADER = "server-timing";

type Marks = { startedAt: number; lastAt: number; stages: string[] };

const marks = new AsyncLocalStorage<Marks>();

let isolateFirstRequestAt: number | undefined;
let isolateRequests = 0;

export function withRequestTiming<T>(fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  isolateFirstRequestAt ??= now;
  isolateRequests += 1;
  return marks.run({ startedAt: now, lastAt: now, stages: [] }, fn);
}

/**
 * Run `fn` with no request's mark list, for work that outlives the response
 * (a `waitUntil` render) and must not write marks into it.
 */
export function withoutRequestTiming<T>(fn: () => T): T {
  return marks.exit(fn);
}

export function markStage(name: string): void {
  const store = marks.getStore();
  if (!store) return;
  const now = Date.now();
  store.stages.push(`${name};dur=${now - store.lastAt}`);
  store.lastAt = now;
}

export function markStageIfWaited(name: string): void {
  const store = marks.getStore();
  if (!store || Date.now() === store.lastAt) return;
  markStage(name);
}

export function withServerTiming(response: Response): Response {
  const store = marks.getStore();
  if (!store) return response;
  const now = Date.now();
  const stages = [
    ...store.stages,
    `total;dur=${now - store.startedAt}`,
    `iso;desc=${isolateRequests};dur=${now - (isolateFirstRequestAt ?? now)}`,
  ];
  const out = new Response(response.body, response);
  out.headers.append(SERVER_TIMING_HEADER, stages.join(", "));
  return out;
}

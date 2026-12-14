/**
 * Key chains. A secret that holds an API key may hold a comma-separated list
 * ("k1,k2,k3"). A call tries the keys in order and moves on only when the key
 * itself is the problem, the same way the *_MODEL chains move across models.
 *
 * Moves to the next key: 401/403 (bad or revoked), 402 (no credit) and 429
 * (key rate limit). Everything else is not about the key and passes through
 * untouched: 5xx and network errors keep the caller's own retry or model chain
 * behaviour, and a 400 would fail the same way on any key.
 *
 * A key that was refused is remembered in this isolate, so later calls try the
 * other keys first. The memory is a preference, never a gate: when every key
 * is remembered as bad they are all tried again in order, so one key with no
 * comma behaves exactly as a plain secret always did.
 *
 * A key is never logged, not even a prefix. Logs say "key#2".
 */

export type ApiKey = string & { readonly __brand: "ApiKey" };

export type KeyFailure = "auth" | "credit" | "rate";

const AUTH_SKIP_MS = 15 * 60_000;
const RATE_SKIP_MS = 2 * 60_000;

/** One key: no comma and no whitespace. */
export function apiKey(raw: string): ApiKey {
  if (!raw || /[,\s]/.test(raw)) {
    throw new Error("api key is empty or contains a comma or whitespace");
  }
  return raw as ApiKey;
}

/**
 * The keys in a secret: split on commas, trim, drop empties, drop duplicates
 * (the first position wins). A key with whitespace inside is refused; the
 * error names the secret and the position, never the value.
 */
export function parseApiKeys(
  spec: string | readonly string[] | null | undefined,
  name = "api key"
): ApiKey[] {
  const parts = Array.isArray(spec)
    ? (spec as readonly string[]).map((s) => s.trim())
    : typeof spec === "string"
      ? spec.split(",").map((s) => s.trim())
      : [];
  const keys: ApiKey[] = [];
  parts.forEach((part, i) => {
    if (!part) return;
    try {
      const key = apiKey(part);
      if (!keys.includes(key)) keys.push(key);
    } catch {
      throw new Error(`${name}: entry ${i + 1} is not a valid key`);
    }
  });
  return keys;
}

export function keyFailureOf(status: number): KeyFailure | null {
  if (status === 401 || status === 403) return "auth";
  if (status === 402) return "credit";
  if (status === 429) return "rate";
  return null;
}

const refusedUntil = new Map<string, number>();

function memoryKey(scope: string, key: ApiKey): string {
  return `${scope}\n${key}`;
}

function isRefused(scope: string, key: ApiKey): boolean {
  const id = memoryKey(scope, key);
  const until = refusedUntil.get(id);
  if (until === undefined) return false;
  if (until > Date.now()) return true;
  refusedUntil.delete(id);
  return false;
}

export function resetKeyMemory(): void {
  refusedUntil.clear();
}

/** An error from a request that carries an HTTP status. */
function statusOfError(error: unknown): number | null {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : null;
}

/**
 * Run `attempt` with each key until one is not refused. An attempt reports a
 * refusal by throwing an error with a numeric `status`; any other throw, or a
 * status that is not about the key, ends the chain at once and is rethrown.
 * When every key is refused, the last refusal is thrown.
 */
export async function withApiKeys<T>(
  scope: string,
  keys: readonly ApiKey[],
  attempt: (key: ApiKey, index: number) => Promise<T>
): Promise<T> {
  if (keys.length === 0) {
    // No key configured: one attempt without one, as a plain empty secret
    // always did, so the provider's own 401 is the error.
    return attempt("" as ApiKey, 0);
  }
  const live = keys.filter((k) => !isRefused(scope, k));
  const order = live.length > 0 ? live : keys;
  let lastRefusal: unknown;
  for (let n = 0; n < order.length; n++) {
    const key = order[n];
    const index = keys.indexOf(key) + 1;
    try {
      const result = await attempt(key, index);
      refusedUntil.delete(memoryKey(scope, key));
      return result;
    } catch (error) {
      const status = statusOfError(error);
      const failure = status === null ? null : keyFailureOf(status);
      if (failure === null) throw error;
      refusedUntil.set(
        memoryKey(scope, key),
        Date.now() + (failure === "rate" ? RATE_SKIP_MS : AUTH_SKIP_MS)
      );
      lastRefusal = error;
      if (n + 1 < order.length) {
        console.warn(
          `${scope} key#${index} refused (${status}), trying key#${keys.indexOf(order[n + 1]) + 1}`
        );
      } else if (keys.length > 1) {
        console.warn(`${scope} key#${index} refused (${status}), no keys left`);
      }
    }
  }
  throw lastRefusal;
}

class RefusedResponse extends Error {
  constructor(readonly response: Response) {
    super(`key refused: ${response.status}`);
  }
  get status(): number {
    return this.response.status;
  }
}

/**
 * `fetch` over a key chain. Resolves with the first response whose status is
 * not about the key, or with the last refusal when every key was refused, so a
 * caller keeps its existing `!res.ok` handling. Network errors reject as
 * before.
 */
export async function fetchWithApiKeys(
  scope: string,
  keys: readonly ApiKey[],
  send: (key: ApiKey) => Promise<Response>
): Promise<Response> {
  const refused: Response[] = [];
  try {
    return await withApiKeys(scope, keys, async (key) => {
      const res = await send(key);
      if (keyFailureOf(res.status) === null) return res;
      refused.push(res);
      throw new RefusedResponse(res);
    });
  } catch (error) {
    if (!(error instanceof RefusedResponse)) throw error;
    for (const earlier of refused) {
      if (earlier !== error.response) {
        await earlier.body?.cancel().catch(() => {});
      }
    }
    return error.response;
  }
}

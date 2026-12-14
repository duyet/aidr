import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiKey,
  fetchWithApiKeys,
  keyFailureOf,
  parseApiKeys,
  resetKeyMemory,
  withApiKeys,
} from "../api-keys.js";
import { resetUnavailableModels } from "../llm/breaker.js";
import { callAnyrouter } from "../llm/call.js";
import type { Env } from "../types.js";

const K1 = "sk-first-AAAA1111";
const K2 = "sk-second-BBBB2222";
const K3 = "sk-third-CCCC3333";

class Refused extends Error {
  constructor(readonly status: number) {
    super(`refused ${status}`);
  }
}

beforeEach(() => {
  resetKeyMemory();
  resetUnavailableModels();
});
afterEach(() => vi.restoreAllMocks());

describe("parseApiKeys", () => {
  it("trims, drops empties and keeps the first of a duplicate", () => {
    expect(parseApiKeys(` ${K1} ,, ${K2},${K1},\n${K3}\n`)).toEqual([
      K1,
      K2,
      K3,
    ]);
  });
  it("reads one key with no comma as a one-key chain", () => {
    expect(parseApiKeys(K1)).toEqual([K1]);
  });
  it("reads nothing from unset, empty and blank secrets", () => {
    expect(parseApiKeys(undefined)).toEqual([]);
    expect(parseApiKeys("")).toEqual([]);
    expect(parseApiKeys(" , ,")).toEqual([]);
  });
  it("refuses a key with whitespace inside and never echoes the value", () => {
    const run = () => parseApiKeys(`${K1},sk-bad key`, "TEST_KEY");
    expect(run).toThrow("TEST_KEY: entry 2 is not a valid key");
    expect(run).not.toThrow(/sk-bad/);
  });
  it("refuses a pre-split key that holds a comma", () => {
    expect(() => parseApiKeys(["a,b"])).toThrow();
    expect(() => apiKey("a,b")).toThrow();
    expect(() => apiKey("")).toThrow();
  });
});

describe("keyFailureOf", () => {
  it("is about the key for 401, 403, 402 and 429 only", () => {
    expect([401, 403, 402, 429].map(keyFailureOf)).toEqual([
      "auth",
      "auth",
      "credit",
      "rate",
    ]);
    for (const status of [200, 400, 404, 408, 500, 502, 503])
      expect(keyFailureOf(status)).toBeNull();
  });
});

describe("withApiKeys", () => {
  it.each([401, 402, 403, 429])(
    "moves to the next key on %i",
    async (status) => {
      const seen: string[] = [];
      const result = await withApiKeys(
        "t",
        parseApiKeys(`${K1},${K2}`),
        async (key) => {
          seen.push(key);
          if (key === K1) throw new Refused(status);
          return "ok";
        }
      );
      expect(result).toBe("ok");
      expect(seen).toEqual([K1, K2]);
    }
  );

  it.each([400, 404, 500, 503])("stops at once on %i", async (status) => {
    const seen: string[] = [];
    await expect(
      withApiKeys("t", parseApiKeys(`${K1},${K2}`), async (key) => {
        seen.push(key);
        throw new Refused(status);
      })
    ).rejects.toMatchObject({ status });
    expect(seen).toEqual([K1]);
  });

  it("does not burn keys on a network error", async () => {
    const seen: string[] = [];
    await expect(
      withApiKeys("t", parseApiKeys(`${K1},${K2}`), async (key) => {
        seen.push(key);
        throw new TypeError("fetch failed");
      })
    ).rejects.toThrow("fetch failed");
    expect(seen).toEqual([K1]);
  });

  it("throws the last refusal when every key is refused", async () => {
    await expect(
      withApiKeys("t", parseApiKeys(`${K1},${K2}`), async (key) => {
        throw new Refused(key === K1 ? 401 : 429);
      })
    ).rejects.toMatchObject({ status: 429 });
  });

  it("remembers a refused key and tries the others first next time", async () => {
    const keys = parseApiKeys(`${K1},${K2}`);
    const seen: string[] = [];
    const attempt = async (key: string) => {
      seen.push(key);
      if (key === K1) throw new Refused(401);
      return "ok";
    };
    await withApiKeys("t", keys, attempt);
    seen.length = 0;
    await withApiKeys("t", keys, attempt);
    expect(seen).toEqual([K2]);
  });

  it("keeps the memory per scope", async () => {
    const keys = parseApiKeys(`${K1},${K2}`);
    await withApiKeys("a", keys, async (key) => {
      if (key === K1) throw new Refused(429);
      return 1;
    });
    const seen: string[] = [];
    await withApiKeys("b", keys, async (key) => {
      seen.push(key);
      return 1;
    });
    expect(seen).toEqual([K1]);
  });

  it("expires the memory of a rate limit", async () => {
    vi.useFakeTimers();
    try {
      const keys = parseApiKeys(`${K1},${K2}`);
      await withApiKeys("t", keys, async (key) => {
        if (key === K1) throw new Refused(429);
        return 1;
      });
      vi.advanceTimersByTime(2 * 60_000 + 1);
      const seen: string[] = [];
      await withApiKeys("t", keys, async (key) => {
        seen.push(key);
        return 1;
      });
      expect(seen).toEqual([K1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("behaves as before with one key: a refusal is not remembered into a skip", async () => {
    const keys = parseApiKeys(K1);
    const calls: number[] = [];
    const attempt = async () => {
      calls.push(1);
      if (calls.length === 1) throw new Refused(429);
      return "ok";
    };
    await expect(withApiKeys("t", keys, attempt)).rejects.toMatchObject({
      status: 429,
    });
    await expect(withApiKeys("t", keys, attempt)).resolves.toBe("ok");
    expect(calls).toHaveLength(2);
  });

  it("tries every key again when all are remembered as refused", async () => {
    const keys = parseApiKeys(`${K1},${K2}`);
    await expect(
      withApiKeys("t", keys, async () => {
        throw new Refused(401);
      })
    ).rejects.toBeInstanceOf(Refused);
    const seen: string[] = [];
    await expect(
      withApiKeys("t", keys, async (key) => {
        seen.push(key);
        return "ok";
      })
    ).resolves.toBe("ok");
    expect(seen).toEqual([K1]);
  });

  it("makes one attempt with no key, so the provider's 401 is the error", async () => {
    const seen: string[] = [];
    await withApiKeys("t", [], async (key) => {
      seen.push(key);
      return 1;
    });
    expect(seen).toEqual([""]);
  });
});

describe("fetchWithApiKeys", () => {
  const res = (status: number) => new Response("x", { status });

  it("returns the first response that is not about the key", async () => {
    const seen: string[] = [];
    const out = await fetchWithApiKeys(
      "t",
      parseApiKeys(`${K1},${K2}`),
      async (key) => {
        seen.push(key);
        return key === K1 ? res(402) : res(200);
      }
    );
    expect(out.status).toBe(200);
    expect(seen).toEqual([K1, K2]);
  });

  it("hands back the last refusal when every key is refused", async () => {
    const out = await fetchWithApiKeys(
      "t",
      parseApiKeys(`${K1},${K2}`),
      async (key) => res(key === K1 ? 401 : 429)
    );
    expect(out.status).toBe(429);
  });

  it("returns 400 and 503 as they are, with one request", async () => {
    for (const status of [400, 503]) {
      const send = vi.fn(async () => res(status));
      const out = await fetchWithApiKeys(
        "t",
        parseApiKeys(`${K1},${K2}`),
        send
      );
      expect(out.status).toBe(status);
      expect(send).toHaveBeenCalledTimes(1);
    }
  });
});

describe("callAnyrouter over a key chain", () => {
  const sse = () =>
    new Response(
      `data: ${JSON.stringify({ choices: [{ delta: { content: "hello" } }] })}\n\ndata: [DONE]\n\n`,
      { status: 200 }
    );
  const env = (keys: string, model = "m/a,m/b"): Env =>
    ({
      DB: {} as D1Database,
      ANYROUTER_BASE_URL: "https://anyrouter.test/api/v1",
      ANYROUTER_MODEL: model,
      ANYROUTER_API_KEY: keys,
    }) as unknown as Env;
  const messages = [{ role: "user" as const, content: "hi" }];

  function stub(handler: (key: string, model: string) => Response) {
    const calls: { key: string; model: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const key = String(
          (init.headers as Record<string, string>).Authorization
        ).replace("Bearer ", "");
        const model = JSON.parse(String(init.body)).model as string;
        calls.push({ key, model });
        return handler(key, model);
      })
    );
    return calls;
  }

  afterEach(() => vi.unstubAllGlobals());

  it.each([401, 402, 403, 429])(
    "serves the same model from the second key after a %i",
    async (status) => {
      const calls = stub((key) =>
        key === K1 ? new Response("nope", { status }) : sse()
      );
      const out = await callAnyrouter(env(`${K1},${K2}`), messages);
      expect(out.model).toBe("m/a");
      expect(calls).toEqual([
        { key: K1, model: "m/a" },
        { key: K2, model: "m/a" },
      ]);
    }
  );

  it("is model-major: a 5xx moves to the next model on the same key", async () => {
    const calls = stub((_key, model) =>
      model === "m/a" ? new Response("boom", { status: 503 }) : sse()
    );
    const out = await callAnyrouter(env(`${K1},${K2}`), messages);
    expect(out.model).toBe("m/b");
    expect(calls).toEqual([
      { key: K1, model: "m/a" },
      { key: K1, model: "m/b" },
    ]);
  });

  it("does not try another key for a 400", async () => {
    const calls = stub(() => new Response("bad request", { status: 400 }));
    await expect(
      callAnyrouter(env(`${K1},${K2}`, "m/a"), messages)
    ).rejects.toThrow("anyrouter chain exhausted");
    expect(calls).toEqual([{ key: K1, model: "m/a" }]);
  });

  it("skips a refused key on later calls", async () => {
    const calls = stub((key) =>
      key === K1 ? new Response("nope", { status: 401 }) : sse()
    );
    await callAnyrouter(env(`${K1},${K2}`, "m/a"), messages);
    calls.length = 0;
    await callAnyrouter(env(`${K1},${K2}`, "m/a"), messages);
    expect(calls).toEqual([{ key: K2, model: "m/a" }]);
  });

  it("leaves one key as it was: one request, the failure surfaces", async () => {
    const calls = stub(() => new Response("nope", { status: 401 }));
    await expect(callAnyrouter(env(K1, "m/a"), messages)).rejects.toThrow(
      "anyrouter request failed: 401"
    );
    expect(calls).toEqual([{ key: K1, model: "m/a" }]);
  });

  it("never writes a key to a log line", async () => {
    stub((key) =>
      key === K3 ? sse() : new Response(`bad ${key}`, { status: 401 })
    );
    const logs = [
      vi.spyOn(console, "log").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "error").mockImplementation(() => {}),
    ];
    await callAnyrouter(env(`${K1},${K2},${K3}`, "m/a"), messages);
    const text = logs.flatMap((l) => l.mock.calls.flat()).join("\n");
    expect(text).toContain("key#1");
    expect(text).toContain("key#2");
    for (const key of [K1, K2, K3]) {
      expect(text).not.toContain(key);
      expect(text).not.toContain(key.slice(0, 8));
    }
  });
});

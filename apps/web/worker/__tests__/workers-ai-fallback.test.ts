import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetUnavailableModels } from "../llm/breaker.js";
import { callAnyrouter } from "../llm/call.js";
import { setLlmCallLogger } from "../llm/call-log.js";
import {
  modelAttemptTimeoutMs,
  TLDR_SLICE_MAX_MS,
  workersAiReserveMs,
} from "../llm/timeouts.js";
import { TLDR_TIMEOUT_MS, tldrAttemptTimeoutMs } from "../llm/tldr.js";
import { parseModels } from "../llm/transport.js";
import type { LlmCallLogEntry } from "../llm/types.js";
import { capChain } from "../llm/workers-ai.js";
import { sanitizeError } from "../telemetry-safe.js";
import type { Env } from "../types.js";

const GEMMA = "@cf/google/gemma-4-26b-a4b-it";
const GLM = "@cf/zai-org/glm-4.7-flash";
const CHAINS = [
  "ANYROUTER_MODEL",
  "ANYROUTER_TRANSLATE_MODEL",
  "ANYROUTER_ENGLISH_TRANSLATE_MODEL",
  "ANYROUTER_TLDR_MODEL",
  "ANYROUTER_PAPER_DECK_MODEL",
] as const;
const toml = readFileSync(
  new URL("../../wrangler.toml", import.meta.url),
  "utf8"
);
const chainOf = (name: string): string =>
  new RegExp(`^${name}\\s*=\\s*"([^"]+)"`, "m").exec(toml)?.[1] ?? "";

const messages = [{ role: "user" as const, content: "Write JSON" }];
const answer = (content: string) => ({
  choices: [{ message: { content } }],
  usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
});
const aiError = (message: string) =>
  Object.assign(new Error(message), { name: "AiError" });

const rows: LlmCallLogEntry[] = [];
const run = vi.fn();

function envWith(over: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    ANYROUTER_BASE_URL: "https://anyrouter.dev/api/v1",
    ANYROUTER_MODEL: chainOf("ANYROUTER_MODEL"),
    ANYROUTER_API_KEY: "test-key",
    AI: { run } as unknown as Ai,
    ...over,
  } as Env;
}

function abortingHang(_url: string, init: { signal?: AbortSignal }) {
  return new Promise<never>((_, reject) => {
    init.signal?.addEventListener("abort", () =>
      reject(new DOMException("aborted", "AbortError"))
    );
  });
}

beforeEach(() => {
  resetUnavailableModels();
  rows.length = 0;
  run.mockReset();
  run.mockResolvedValue(answer('{"ok":true}'));
  setLlmCallLogger((entry) => {
    rows.push(entry);
  });
});

afterEach(() => {
  setLlmCallLogger(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Workers AI behind every AnyRouter id", () => {
  const outages: [string, Partial<Env>, () => unknown][] = [
    ["AnyRouter is down", {}, async () => new Response("x", { status: 503 })],
    [
      "the key is refused",
      {},
      async () => new Response("bad key", { status: 401 }),
    ],
    [
      "the network fails",
      {},
      async () => {
        throw new TypeError("fetch failed");
      },
    ],
    [
      "the key is malformed",
      { ANYROUTER_API_KEY: "two words" },
      async () => new Response("unused"),
    ],
  ];

  for (const name of CHAINS)
    for (const [why, over, fetchImpl] of outages)
      it(`${name} reaches @cf when ${why}`, async () => {
        vi.stubGlobal("fetch", vi.fn(fetchImpl));
        const result = await callAnyrouter(envWith(over), messages, {
          modelSpec: chainOf(name),
          task: "tldr",
          json: true,
        });
        expect(result.model).toBe(GEMMA);
        const ids = parseModels(chainOf(name));
        expect(rows.map((r) => [r.model, r.ok])).toEqual([
          ...ids
            .filter((id) => !id.startsWith("@cf/"))
            .map((id) => [id, false]),
          [GEMMA, true],
        ]);
        expect(rows.at(-1)).toMatchObject({
          provider: "workers-ai",
          tokens: 15,
        });
      });

  it("calls @cf while every AnyRouter id is in its 429 cooldown", async () => {
    const fetchMock = vi.fn(async () => new Response("quota", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    await callAnyrouter(envWith(), messages);
    const sent = fetchMock.mock.calls.length;

    const result = await callAnyrouter(envWith(), messages);
    expect(result.model).toBe(GEMMA);
    expect(fetchMock.mock.calls.length).toBe(sent);
  });

  it("keeps time for @cf when every AnyRouter id hangs, inside the budget", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(abortingHang));
    for (const name of CHAINS) {
      resetUnavailableModels();
      const started = Date.now();
      const pending = callAnyrouter(envWith(), messages, {
        modelSpec: chainOf(name),
        timeoutMs: 45_000,
        maxSliceMs: 60_000,
      });
      await vi.advanceTimersByTimeAsync(45_000);
      expect((await pending).model, name).toBe(GEMMA);
      const cfStart = rows.findLast((r) => r.model === GEMMA)?.ts ?? 0;
      expect(cfStart - started, name).toBeLessThanOrEqual(22_500);
    }
  });

  it("holds @cf to the same accept check, and tells GLM what Gemma got wrong", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("x", { status: 503 }))
    );
    run
      .mockResolvedValueOnce(answer("bad"))
      .mockResolvedValueOnce(answer("good"));
    const result = await callAnyrouter(envWith(), messages, {
      accept: (content) => content === "good" || "vi: title missing",
    });
    expect(result.model).toBe(GLM);
    expect(run.mock.calls[1]?.[1].messages[0].content).toContain(
      "vi: title missing"
    );
  });

  it("turns thinking off and does not ask for JSON mode", async () => {
    await callAnyrouter(envWith(), messages, { modelSpec: GEMMA, json: true });
    const input = run.mock.calls[0]?.[1];
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(input).not.toHaveProperty("response_format");
  });

  it("does not touch @cf while AnyRouter answers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            'data: {"choices":[{"delta":{"content":"{}"}}]}\n\ndata: [DONE]\n'
          )
      )
    );
    await callAnyrouter(envWith(), messages);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("Workers AI limits", () => {
  const spec = `${GEMMA},${GLM}`;

  it("logs the daily neuron cap and skips both ids until 00:00 UTC", async () => {
    vi.useFakeTimers({ now: Date.UTC(2027, 0, 1, 15) });
    run.mockRejectedValue(
      aiError(
        "3036: You have used up your daily free allocation of 10,000 neurons."
      )
    );
    const call = () => callAnyrouter(envWith(), messages, { modelSpec: spec });
    await expect(call()).rejects.toThrow(/neuron cap/);
    expect(rows[0]?.error).toBe("workers ai daily neuron cap reached");
    expect(sanitizeError(rows[0]?.error)).toEqual({
      code: "daily_cap",
      message: "Workers AI daily neuron cap reached",
      status: null,
    });

    const sent = run.mock.calls.length;
    await expect(call()).rejects.toThrow(/chain exhausted/);
    expect(run.mock.calls.length).toBe(sent);

    vi.setSystemTime(Date.UTC(2027, 0, 2, 0, 0, 1));
    run.mockResolvedValue(answer("{}"));
    expect((await call()).model).toBe(GEMMA);
  });

  it("skips only the busy id, for 2 minutes, when it is out of capacity", async () => {
    run.mockRejectedValueOnce(
      aiError("3040: Capacity temporarily exceeded, please try again.")
    );
    const call = () => callAnyrouter(envWith(), messages, { modelSpec: spec });
    expect((await call()).model).toBe(GLM);
    expect((await call()).model).toBe(GLM);
    expect(rows[0]?.error).toBe("workers ai out of capacity");
  });
});

describe("chain helpers", () => {
  it("caps the AnyRouter ids and keeps every @cf id", () => {
    expect(capChain(["a/1", "b/2", "c/3", GEMMA, GLM], 2)).toEqual([
      "a/1",
      "b/2",
      GEMMA,
      GLM,
    ]);
  });

  it("gives AnyRouter's Gemma its normal time in a translate batch", () => {
    // google/gemma-latest answered translate at p97 in 16.4s (7 days to 2027-01-01).
    const budget = 70_000 - workersAiReserveMs(70_000);
    expect(modelAttemptTimeoutMs(budget, 3, 60_000, 1)).toBeGreaterThan(20_000);
  });

  it("gives Workers AI enough time for a full TL;DR after AnyRouter hangs", () => {
    const attempt = tldrAttemptTimeoutMs(TLDR_TIMEOUT_MS, 2);
    const reserve = workersAiReserveMs(attempt);
    // Gemma wrote a 16-bullet bilingual TL;DR in 47s (2027-01-01).
    expect(
      modelAttemptTimeoutMs(reserve, 2, TLDR_SLICE_MAX_MS)
    ).toBeGreaterThan(55_000);
    // gpt-6-luna's p97 on tldr was 39.9s over the same 7 days.
    expect(
      modelAttemptTimeoutMs(attempt - reserve, 3, TLDR_SLICE_MAX_MS, 1)
    ).toBeGreaterThan(55_000);
  });
});

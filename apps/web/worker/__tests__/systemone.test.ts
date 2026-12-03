import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  RUN_TIMEOUT_BREAKER_THRESHOLD,
  resetUnavailableModels,
} from "../llm/breaker.js";
import {
  redactLlmCallEntry,
  setLlmCallLogger,
  withLlmCallContext,
} from "../llm/call-log.js";
import {
  BUILDER_CATEGORIES,
  CATEGORY_DEFINITIONS,
  CATEGORY_RULE,
  CORE_CATEGORIES,
} from "../llm/categories.js";
import type { LlmCallLogEntry } from "../llm/types.js";
import {
  callSystemOne,
  isSystemOneConfigured,
  JEV_IMPORTANCE_LEVELS,
  JEV_SCORE_LEVELS,
  jevModelId,
  jevScoreQuestions,
  noulProb,
  scoreJudgmentFromJev,
  scoreNorm,
  submissionRelevanceFromJev,
  suggestionVerdictFromJev,
} from "../systemone.js";
import { sanitizeError } from "../telemetry-safe.js";
import type { Env } from "../types.js";

/** The questions scoreItems sends, built from the live taxonomy. */
function productionQuestions() {
  return jevScoreQuestions(
    CORE_CATEGORIES,
    BUILDER_CATEGORIES,
    CATEGORY_DEFINITIONS,
    CATEGORY_RULE
  );
}

function envWith(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as Env["DB"],
    NEWS_INGEST: {} as Env["NEWS_INGEST"],
    ANYROUTER_BASE_URL: "https://anyrouter.dev/api/v1",
    ANYROUTER_MODEL: "anyrouter/auto",
    ANYROUTER_API_KEY: "sk-ar-test",
    NEWS_ADMIN_TOKEN: "t",
    ...overrides,
  } as Env;
}

describe("jevModelId", () => {
  it("defaults to typesafe/jev", () => {
    expect(jevModelId(envWith({ ANYROUTER_JEV_MODEL: undefined }))).toBe(
      "typesafe/jev"
    );
  });

  it("takes the first id of a chain", () => {
    expect(
      jevModelId(
        envWith({
          ANYROUTER_JEV_MODEL: "typesafe/jev-preview,typesafe/jev-latest",
        })
      )
    ).toBe("typesafe/jev-preview");
  });
});

describe("isSystemOneConfigured", () => {
  it("is false without an AnyRouter key", () => {
    expect(isSystemOneConfigured(envWith({ ANYROUTER_API_KEY: "" }))).toBe(
      false
    );
  });

  it("is true with a key (TypeSafe BYOK lives dashboard-side)", () => {
    expect(isSystemOneConfigured(envWith())).toBe(true);
  });
});

describe("callSystemOne", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts state+questions to /systemone and returns answers", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        model: "jev-1.13.0",
        answers: { is_ai_tech: { type: "noul", noul: 0.9 } },
        usage: { input_tokens: 100, output_tokens: 0, cost: 0 },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await callSystemOne(
      envWith(),
      { title: "New model released" },
      { is_ai_tech: { type: "noul", instructions: "AI news?" } }
    );
    expect(result?.answers.is_ai_tech?.noul).toBe(0.9);
    expect(result?.inputTokens).toBe(100);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://anyrouter.dev/api/v1/systemone");
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body.model).toBe("typesafe/jev");
    expect(body.state).toEqual({ title: "New model released" });
  });

  it("returns null on non-2xx so callers fall back to chat", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("upstream fail", { status: 422 }))
    );
    const result = await callSystemOne(envWith(), "state", {
      q: { type: "noul", instructions: "x" },
    });
    expect(result).toBeNull();
  });

  it("returns null when unconfigured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await callSystemOne(
      envWith({ ANYROUTER_API_KEY: "" }),
      "state",
      { q: { type: "noul", instructions: "x" } }
    );
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("answer mapping", () => {
  it("maps submission relevance from ai_tech discounted by spam", () => {
    const out = submissionRelevanceFromJev({
      is_ai_tech: { type: "noul", noul: 0.9 },
      is_spam: { type: "noul", noul: 0.1 },
    });
    expect(out?.relevance).toBeCloseTo(0.81);
    expect(out?.note).toMatch(/jev ai_tech=0\.90 spam=0\.10/);
  });

  it("returns null when either noul is missing", () => {
    expect(
      submissionRelevanceFromJev({
        is_ai_tech: { type: "noul", noul: 0.9 },
      })
    ).toBeNull();
  });

  it("normalizes score answers by criteria index", () => {
    expect(
      scoreNorm({ quality: { type: "score", score: "excellent" } }, "quality", [
        "reject",
        "weak",
        "good",
        "excellent",
      ])
    ).toBe(1);
    expect(
      scoreNorm({ quality: { type: "score", score: "reject" } }, "quality", [
        "reject",
        "weak",
        "good",
        "excellent",
      ])
    ).toBe(0);
  });

  it("maps suggestion verdicts with a 0.6 improvement gate", () => {
    const good = suggestionVerdictFromJev({
      is_improvement: { type: "noul", noul: 0.9 },
      quality: { type: "score", score: "good" },
    });
    expect(good?.valid).toBe(true);
    expect(good?.rating).toBeCloseTo((0.9 + 2 / 3) / 2);

    const bad = suggestionVerdictFromJev({
      is_improvement: { type: "noul", noul: 0.2 },
      quality: { type: "score", score: "reject" },
    });
    expect(bad?.valid).toBe(false);
  });

  it("noulProb clamps and rejects garbage", () => {
    expect(noulProb({ q: { type: "noul", noul: 2 } }, "q")).toBe(1);
    expect(noulProb({}, "q")).toBeNull();
  });

  it("uses exactly ten Jev score levels capped at 9", () => {
    expect(JEV_SCORE_LEVELS).toEqual([
      "0",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
    ]);
    const questions = productionQuestions();
    expect(Array.isArray(questions.importance.criteria)).toBe(true);
    expect(questions.importance.criteria).toEqual([...JEV_IMPORTANCE_LEVELS]);
    expect(questions.importance.criteria).toHaveLength(10);
    expect(Array.isArray(questions.quality.criteria)).toBe(true);
    expect(questions.quality.criteria).toEqual([...JEV_SCORE_LEVELS]);
    expect(questions.quality.criteria).toHaveLength(10);
    expect(questions.quality.instructions).toContain("8-9 is primary");
  });

  it("sends choice criteria as object maps, not arrays", () => {
    const questions = productionQuestions();
    for (const id of ["category", "builder", "entity", "theme"] as const) {
      const question = questions[id];
      expect(question.type).toBe("choice");
      const criteria = question.criteria;
      expect(Array.isArray(criteria)).toBe(false);
      expect(criteria).toBeTypeOf("object");
      const entries = Object.entries(criteria as Record<string, unknown>);
      expect(entries.length).toBeGreaterThan(0);
      for (const [, value] of entries) {
        expect(value === null || typeof value === "string").toBe(true);
      }
    }
    expect(Object.keys(questions.category.criteria as object)).toEqual([
      ...CORE_CATEGORIES,
    ]);
    expect(Object.keys(questions.builder!.criteria as object)).toEqual([
      "none",
      ...BUILDER_CATEGORIES,
    ]);
    expect(Object.keys(questions.entity.criteria as object)).toEqual([
      "none",
      "openai",
      "anthropic",
      "google",
      "meta",
      "xai",
      "microsoft",
      "amazon",
      "nvidia",
      "deepseek",
    ]);
    expect(Object.keys(questions.theme.criteria as object)).toEqual([
      "none",
      "llm",
      "agent",
      "open-source",
      "inference",
      "reasoning",
      "safety",
      "regulation",
      "funding",
      "coding",
    ]);
  });

  it("keeps every Jev criteria entry within TypeSafe's ten-item limit", () => {
    const questions = productionQuestions();
    expect(CORE_CATEGORIES).toHaveLength(10);
    expect(JEV_SCORE_LEVELS).toHaveLength(10);

    for (const question of Object.values(questions)) {
      const criteria = question.criteria;
      if (!criteria) continue;
      const size = Array.isArray(criteria)
        ? criteria.length
        : Object.keys(criteria).length;
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThanOrEqual(10);
    }
  });

  it("maps a score judgment onto relevance, score levels, category, and tags", () => {
    const judgment = scoreJudgmentFromJev(
      {
        is_ai_tech: { type: "noul", noul: 0.82 },
        importance: { type: "score", score: "9" },
        quality: { type: "score", score: "9" },
        category: { type: "choice", choice: "Models" },
        entity: { type: "choice", choice: "openai" },
        theme: { type: "choice", choice: "none" },
      },
      ["Models", "Research"]
    );
    expect(judgment).toEqual({
      relevance: 0.82,
      importance: 9,
      quality: 9,
      category: "Models",
      tags: ["openai"],
    });
  });

  it("lets a builder pick override the core category and add its theme tag", () => {
    const answers = {
      is_ai_tech: { type: "noul", noul: 0.9 },
      importance: { type: "score", score: "6" },
      quality: { type: "score", score: "7" },
      category: { type: "choice", choice: "Releases" },
      entity: { type: "choice", choice: "none" },
      theme: { type: "choice", choice: "agent" },
    } as const;
    expect(
      scoreJudgmentFromJev(
        { ...answers, builder: { type: "choice", choice: "Frameworks" } },
        CORE_CATEGORIES,
        BUILDER_CATEGORIES
      )
    ).toMatchObject({ category: "Frameworks", tags: ["agent", "framework"] });
    expect(
      scoreJudgmentFromJev(
        { ...answers, builder: { type: "choice", choice: "none" } },
        CORE_CATEGORIES,
        BUILDER_CATEGORIES
      )
    ).toMatchObject({ category: "Releases", tags: ["agent"] });
    // "open-source" is both a theme and the Open Source tag: one chip, not two.
    expect(
      scoreJudgmentFromJev(
        {
          ...answers,
          theme: { type: "choice", choice: "open-source" },
          builder: { type: "choice", choice: "Open Source" },
        },
        CORE_CATEGORIES,
        BUILDER_CATEGORIES
      )
    ).toMatchObject({ category: "Open Source", tags: ["open-source"] });
  });

  it("rejects a Jev score above the supported maximum", () => {
    expect(
      scoreJudgmentFromJev(
        {
          is_ai_tech: { type: "noul", noul: 0.9 },
          importance: { type: "score", score: "11" },
          quality: { type: "score", score: "9" },
          category: { type: "choice", choice: "Models" },
        },
        ["Models"]
      )
    ).toBeNull();
  });

  it("returns null when a ranking input is missing so chat can score the item", () => {
    expect(
      scoreJudgmentFromJev(
        {
          is_ai_tech: { type: "noul", noul: 0.9 },
          importance: { type: "score", score: "7" },
        },
        ["Models"]
      )
    ).toBeNull();
  });
});

describe("callSystemOne observability", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    setLlmCallLogger(null);
  });

  it("logs a review entry on success", async () => {
    const entries: LlmCallLogEntry[] = [];
    setLlmCallLogger((entry) => {
      entries.push(entry);
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          model: "jev-1.13.0",
          answers: { is_ai_tech: { type: "noul", noul: 0.9 } },
          usage: { input_tokens: 100, output_tokens: 0, cost: 0 },
        })
      )
    );
    const result = await callSystemOne(envWith(), "state", {
      is_ai_tech: { type: "noul", instructions: "AI news?" },
    });
    expect(result?.inputTokens).toBe(100);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      task: "review",
      model: "typesafe/jev",
      ok: true,
      tokens: 100,
      error: null,
    });
    setLlmCallLogger(null);
  });

  it("logs a failed review entry on non-2xx", async () => {
    const entries: LlmCallLogEntry[] = [];
    setLlmCallLogger((entry) => {
      entries.push(entry);
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("upstream fail", { status: 422 }))
    );
    const result = await callSystemOne(envWith(), "state", {
      q: { type: "noul", instructions: "x" },
    });
    expect(result).toBeNull();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ task: "review", ok: false });
    expect(entries[0]?.error).toMatch(/422/);
    setLlmCallLogger(null);
  });

  it("logs an aborted fetch as a timeout, not a provider error", async () => {
    // Prod llm_calls held 121 Jev/decision rows at exactly 15000/30000ms
    // logged as "Provider request failed": timeouts hidden as outages.
    const entries: LlmCallLogEntry[] = [];
    setLlmCallLogger((entry) => {
      entries.push(entry);
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("The operation was aborted.", "TimeoutError");
      })
    );
    const result = await callSystemOne(
      envWith(),
      "state",
      { q: { type: "noul", instructions: "x" } },
      "score",
      "anyrouter/decision",
      15_000
    );
    expect(result).toBeNull();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ task: "score", ok: false });
    expect(sanitizeError(entries[0]?.error)?.code).toBe("timeout");
    expect(redactLlmCallEntry(entries[0]!).error).toBe(
      "anyrouter request timed out"
    );
    setLlmCallLogger(null);
  });

  describe("per-run timeout breaker", () => {
    const q = { q: { type: "noul" as const, instructions: "x" } };
    const hung = () =>
      vi.fn(async () => {
        throw new DOMException("The operation was aborted.", "TimeoutError");
      });
    const okBody = () =>
      Response.json({
        model: "jev-1.13.0",
        answers: { q: { type: "noul", noul: 0.5 } },
        usage: { input_tokens: 1, output_tokens: 0, cost: 0 },
      });

    beforeEach(() => resetUnavailableModels());

    it("stops calling Jev for the run after N consecutive timeouts", async () => {
      const fetchMock = hung();
      vi.stubGlobal("fetch", fetchMock);
      await withLlmCallContext("run-b7", async () => {
        for (let i = 0; i < RUN_TIMEOUT_BREAKER_THRESHOLD + 3; i++)
          expect(await callSystemOne(envWith(), "s", q, "score")).toBeNull();
      });
      expect(fetchMock).toHaveBeenCalledTimes(RUN_TIMEOUT_BREAKER_THRESHOLD);
    });

    it("keeps calling Jev when a success breaks the streak", async () => {
      let n = 0;
      const fetchMock = vi.fn(async () => {
        n++;
        if (n === RUN_TIMEOUT_BREAKER_THRESHOLD) return okBody();
        throw new DOMException("aborted", "TimeoutError");
      });
      vi.stubGlobal("fetch", fetchMock);
      await withLlmCallContext("run-b7-reset", async () => {
        for (let i = 0; i < RUN_TIMEOUT_BREAKER_THRESHOLD + 2; i++)
          await callSystemOne(envWith(), "s", q, "score");
      });
      expect(fetchMock).toHaveBeenCalledTimes(
        RUN_TIMEOUT_BREAKER_THRESHOLD + 2
      );
    });

    it("does not trip on non-timeout failures", async () => {
      const fetchMock = vi.fn(async () => new Response("x", { status: 500 }));
      vi.stubGlobal("fetch", fetchMock);
      await withLlmCallContext("run-b7-500", async () => {
        for (let i = 0; i < RUN_TIMEOUT_BREAKER_THRESHOLD + 2; i++)
          await callSystemOne(envWith(), "s", q, "score");
      });
      expect(fetchMock).toHaveBeenCalledTimes(
        RUN_TIMEOUT_BREAKER_THRESHOLD + 2
      );
    });

    it("never trips outside a run", async () => {
      const fetchMock = hung();
      vi.stubGlobal("fetch", fetchMock);
      for (let i = 0; i < RUN_TIMEOUT_BREAKER_THRESHOLD + 2; i++)
        await callSystemOne(envWith(), "s", q, "score");
      expect(fetchMock).toHaveBeenCalledTimes(
        RUN_TIMEOUT_BREAKER_THRESHOLD + 2
      );
    });

    it("keeps the review task separate from score", async () => {
      const fetchMock = hung();
      vi.stubGlobal("fetch", fetchMock);
      await withLlmCallContext("run-b7-task", async () => {
        for (let i = 0; i < RUN_TIMEOUT_BREAKER_THRESHOLD; i++)
          await callSystemOne(envWith(), "s", q, "score");
        await callSystemOne(envWith(), "s", q, "review");
      });
      expect(fetchMock).toHaveBeenCalledTimes(
        RUN_TIMEOUT_BREAKER_THRESHOLD + 1
      );
    });
  });

  it("logs nothing when unconfigured", async () => {
    const entries: LlmCallLogEntry[] = [];
    setLlmCallLogger((entry) => {
      entries.push(entry);
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await callSystemOne(
      envWith({ ANYROUTER_API_KEY: "" }),
      "state",
      { q: { type: "noul", instructions: "x" } }
    );
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(entries).toHaveLength(0);
    setLlmCallLogger(null);
  });
});

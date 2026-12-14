import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  auc,
  bestThreshold,
  clusterGoldPairs,
  confusion,
  evalPairs,
  hardNegatives,
  jaccard,
  PAIR_QUESTIONS,
  percentile,
  type Sample,
  spearman,
  splitHalf,
} from "../../scripts/drex-eval.js";
import { setLlmCallLogger } from "../llm/call-log.js";
import { BUILDER_CATEGORIES, CORE_CATEGORIES } from "../llm/categories.js";
import type { LlmCallLogEntry } from "../llm/types.js";
import {
  callSystemOne,
  noulProb,
  parseSystemOneAnswers,
  scoreJudgmentFromJev,
} from "../systemone.js";
import type { Env } from "../types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const recorded = JSON.parse(
  readFileSync(path.join(here, "fixtures/drex-max-v2-score.json"), "utf8")
) as {
  model: string;
  answers: Record<string, unknown>;
  usage: { input_tokens: number; output_tokens: number; cost: number };
};

const env = {
  DB: {},
  NEWS_INGEST: {},
  ANYROUTER_BASE_URL: "https://anyrouter.dev/api/v1",
  ANYROUTER_MODEL: "x",
  ANYROUTER_API_KEY: "sk-ar-test",
  NEWS_ADMIN_TOKEN: "t",
} as unknown as Env;

describe("Drex Max v2 answers (recorded from /api/v1/decisions)", () => {
  it("parses every question of the production score request", () => {
    const answers = parseSystemOneAnswers(recorded.answers);
    expect(Object.keys(answers ?? {}).sort()).toEqual(
      [
        "audience",
        "builder",
        "category",
        "content_kind",
        "entity",
        "importance",
        "is_ai_tech",
        "modality",
        "quality",
        "theme",
      ].sort()
    );
  });

  it("decodes index-keyed probabilities and a float score the way production reads Jev", () => {
    const answers = parseSystemOneAnswers(recorded.answers);
    // Drex keys probabilities "0".."9" by level index, and its score is the
    // expected index as a float, not a legend label.
    expect(recorded.answers.importance).toMatchObject({
      score: expect.any(Number),
      legend: expect.arrayContaining(["1", "10"]),
    });
    const judgment = scoreJudgmentFromJev(
      answers ?? {},
      CORE_CATEGORIES,
      BUILDER_CATEGORIES
    );
    expect(judgment?.relevance).toBeCloseTo(0.892, 2);
    // importance is the probability-weighted level on the 1-10 scale
    expect(judgment?.importance).toBeGreaterThan(5);
    expect(judgment?.importance).toBeLessThan(6);
    // quality: argmax of probabilities at index 5 (0.313)
    expect(judgment?.quality).toBe(5);
    expect(judgment?.category).toBe("Industry");
    expect(judgment?.facets?.audience).toMatchObject({ value: "business" });
  });

  it("drops entries of the wrong shape instead of casting them", () => {
    const answers = parseSystemOneAnswers({
      ok: { type: "noul", noul: 0.4 },
      noType: { noul: 0.4 },
      badType: { type: "essay", noul: 0.4 },
      notObject: 3,
      nan: { type: "noul", noul: "0.4" },
      badProbs: { type: "choice", choice: "a", probabilities: { a: "x" } },
    });
    expect(Object.keys(answers ?? {}).sort()).toEqual([
      "badProbs",
      "nan",
      "ok",
    ]);
    expect(noulProb(answers ?? {}, "ok")).toBe(0.4);
    expect(noulProb(answers ?? {}, "nan")).toBeNull();
    expect(answers?.badProbs?.probabilities).toBeUndefined();
  });

  it("returns null when nothing usable is left", () => {
    expect(parseSystemOneAnswers(null)).toBeNull();
    expect(parseSystemOneAnswers([])).toBeNull();
    expect(parseSystemOneAnswers({ q: "yes" })).toBeNull();
  });
});

describe("callSystemOne with a pinned decision model", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    setLlmCallLogger(null);
  });

  it("returns and logs AnyRouter's usage.cost", async () => {
    const entries: LlmCallLogEntry[] = [];
    setLlmCallLogger((entry) => {
      entries.push(entry);
    });
    const fetchMock = vi.fn(async () =>
      Response.json({
        ...recorded,
        anyrouter_metadata: {
          requestId: "req_test",
          upstream: { provider: "nace-ai" },
        },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await callSystemOne(
      env,
      { title: "t" },
      { is_ai_tech: { type: "noul", instructions: "AI news?" } },
      "score",
      "nace-ai/drex-max-v2"
    );
    expect(result?.costUsd).toBe(recorded.usage.cost);
    expect(result?.inputTokens).toBe(recorded.usage.input_tokens);
    expect(result?.upstreamModel).toBe("drex-max-v2");
    expect(entries[0]).toMatchObject({
      model: "nace-ai/drex-max-v2",
      ok: true,
      costUsd: recorded.usage.cost,
    });
    const body = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
        .body as string
    ) as { model: string };
    expect(body.model).toBe("nace-ai/drex-max-v2");
    setLlmCallLogger(null);
  });

  it("is a miss, not a throw, when the answers are unusable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ model: "drex-max-v2", answers: "no" }))
    );
    expect(
      await callSystemOne(
        env,
        "s",
        { q: { type: "noul", instructions: "x" } },
        "score",
        "nace-ai/drex-max-v2"
      )
    ).toBeNull();
  });
});

describe("drex-eval statistics", () => {
  it("spearman is 1 for a monotone map and -1 for a reversal, ties averaged", () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1);
    expect(spearman([1, 1, 2, 2], [1, 2, 3, 4])).toBeGreaterThan(0.8);
  });

  it("auc is 0.5 for ties and 1 for a clean separation", () => {
    expect(auc([0.9, 0.8, 0.2, 0.1], [true, true, false, false])).toBe(1);
    expect(auc([0.5, 0.5], [true, false])).toBe(0.5);
  });

  it("confusion counts at a threshold and bestThreshold finds the gap", () => {
    const scores = [0.95, 0.9, 0.7, 0.3, 0.2, 0.1];
    const positive = [true, true, true, false, false, false];
    expect(confusion(scores, positive, 0.5)).toEqual({
      tp: 3,
      fp: 0,
      fn: 0,
      tn: 3,
    });
    const t = bestThreshold(scores, positive);
    expect(t).toBeGreaterThan(0.3);
    expect(t).toBeLessThanOrEqual(0.7);
  });

  it("splitHalf is a disjoint cover keyed on the id", () => {
    const rows = ["0a", "1b", "2c", "3d", "4e", "5f"].map((id) => ({ id }));
    const [even, odd] = splitHalf(rows);
    expect(even.length + odd.length).toBe(rows.length);
    expect(new Set([...even, ...odd]).size).toBe(rows.length);
  });

  it("percentile reads the sorted sample", () => {
    expect(percentile([5, 1, 3, 2, 4], 0.5)).toBe(3);
    expect(Number.isNaN(percentile([], 0.5))).toBe(true);
  });
});

describe("drex-eval pairs", () => {
  const story = (id: string, title: string, day = "d1") => ({
    id,
    title,
    summary: "",
    source_id: "s",
    day,
  });

  it("jaccard ignores stop words and case", () => {
    expect(
      jaccard("OpenAI ships GPT-6", "openai SHIPS gpt-6 today")
    ).toBeGreaterThan(0.5);
    expect(jaccard("a the of", "new says")).toBe(0);
  });

  it("hard negatives are the closest unmerged pairs of one day, one pair per story", () => {
    const stories = [
      story("a", "OpenAI launches GPT-6 reasoning model"),
      story("b", "OpenAI launches GPT-6 reasoning model today"),
      story("c", "Nvidia earnings beat estimates on datacenter demand"),
      story("d", "Nvidia earnings beat estimates datacenter"),
      story("e", "Nvidia earnings beat estimates"),
      story("f", "OpenAI launches GPT-6", "d2"),
    ];
    const out = hardNegatives(
      stories,
      (x, y) => [x, y].sort().join() === "a,b",
      5
    );
    const ids = out.map(([x, y]) => [x.id, y.id].sort().join());
    expect(ids).not.toContain("a,b");
    expect(ids).toContain("c,d");
    expect(new Set(out.flatMap(([x, y]) => [x.id, y.id])).size).toBe(
      out.length * 2
    );
    expect(ids.some((p) => p.includes("f"))).toBe(false);
  });

  it("the pair question is one noul with no leaking of the label", () => {
    expect(Object.keys(PAIR_QUESTIONS)).toEqual(["same_event"]);
    expect(PAIR_QUESTIONS.same_event.type).toBe("noul");
  });

  it("cluster gold gives positives from its groups and negatives that are not in one", () => {
    const pairs = clusterGoldPairs();
    const same = pairs.filter((p) => p.label === "same");
    const distinct = pairs.filter((p) => p.label === "distinct");
    expect(same.length).toBeGreaterThan(0);
    expect(distinct.length).toBeGreaterThan(0);
    const key = (p: { a: { id: string }; b: { id: string } }) =>
      [p.a.id, p.b.id].sort().join("|");
    const sameKeys = new Set(same.map(key));
    expect(distinct.every((p) => !sameKeys.has(key(p)))).toBe(true);
  });

  it("evalPairs takes N of each production class and every gold pair", () => {
    const mk = (origin: "merged" | "hard-negative", n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: origin + i,
        origin,
        label: origin === "merged" ? ("same" as const) : ("distinct" as const),
        a: story("a" + i, "x"),
        b: story("b" + i, "y"),
      }));
    const sample = {
      pairs: [...mk("merged", 5), ...mk("hard-negative", 5)],
    } as unknown as Sample;
    const out = evalPairs(sample, 2);
    expect(out.filter((p) => p.origin === "merged")).toHaveLength(2);
    expect(out.filter((p) => p.origin === "hard-negative")).toHaveLength(2);
    expect(out.length).toBe(4 + clusterGoldPairs().length);
  });
});

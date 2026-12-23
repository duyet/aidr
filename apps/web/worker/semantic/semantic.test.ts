import type { WorkflowStep } from "cloudflare:workers";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatPairs } from "../../scripts/review/semantic";
import { getFeed } from "../../src/lib/feed-queries";
import { getStory } from "../../src/lib/story-queries";
import type { IngestContext, NewRow } from "../ingest/context.js";
import { planMerges } from "../ingest/merge.js";
import { LIVE_FULL_RUN } from "../ingest/mode.js";
import { ensureSimilar, similarPairs } from "../related/similar.js";
import type { Env } from "../types.js";
import {
  EMBEDDING_MODEL,
  EMBEDDING_TEXT_MAX_BYTES,
  FREE_NEURONS_PER_DAY,
  NEURONS_PER_MILLION_TOKENS,
  semanticConfig,
} from "./config.js";
import {
  judgePair,
  numbersDisagree,
  pairsToStore,
  type SemanticPair,
  settle,
} from "./dedupe.js";
import { embedTexts, queryText, storyText } from "./embed.js";
import { indexStories } from "./index-stories.js";
import { normalizeQuery, semanticSearchIds } from "./search.js";
import { fakeAi, fakeVectorize, migratedD1, unit } from "./test-db.js";
import { pruneSemantic, reserveUsage } from "./usage.js";

const NOW = Date.now();
const NOW_SEC = Math.floor(NOW / 1000);

const env = (over: Record<string, unknown>) => over as unknown as Env;

function publish(
  sqlite: DatabaseSync,
  id: string,
  title: string,
  ageSec = 3600,
  status = "published"
) {
  sqlite
    .prepare(
      `INSERT INTO items (id, source_id, url, title, published_at, fetched_at, status, source_lang)
       VALUES (?, 'hn', ?, ?, ?, ?, ?, 'en')`
    )
    .run(
      id,
      `https://example.com/${id}`,
      title,
      NOW_SEC - ageSec,
      NOW_SEC,
      status
    );
}

function vectorRow(
  sqlite: DatabaseSync,
  id: string,
  ageSec = 3600,
  embeddedAgo = 3600
) {
  sqlite
    .prepare(
      "INSERT INTO story_vectors (item_id, published_at, model, embedded_at) VALUES (?, ?, ?, ?)"
    )
    .run(id, NOW_SEC - ageSec, EMBEDDING_MODEL, NOW_SEC - embeddedAgo);
}

const used = (sqlite: DatabaseSync, kind: string) =>
  (
    sqlite
      .prepare("SELECT SUM(used) AS n FROM semantic_usage WHERE kind = ?")
      .get(kind) as { n: number | null }
  ).n ?? 0;

const count = (sqlite: DatabaseSync, table: string) =>
  (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number })
    .n;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("semantic caps", () => {
  it("stays far inside the free neurons and included dimensions, whatever the vars say", () => {
    const config = semanticConfig(
      env({
        SEMANTIC_DAILY_TEXTS: "999999999",
        SEMANTIC_DAILY_QUERIES: "999999999",
      })
    );
    const neurons =
      (config.dailyTexts *
        EMBEDDING_TEXT_MAX_BYTES *
        NEURONS_PER_MILLION_TOKENS) /
      1_000_000;
    expect(neurons).toBeLessThan(FREE_NEURONS_PER_DAY / 2);
    expect(config.maxVectors * 768).toBeLessThanOrEqual(10_000_000);
    expect(
      (config.maxVectors + config.dailyQueries * 31) * 768
    ).toBeLessThanOrEqual(50_000_000);
  });

  it("is off for an unset or unknown var", () => {
    expect(semanticConfig(env({ SEMANTIC_DEDUPE: "yes" }))).toMatchObject({
      index: false,
      dedupe: "off",
      related: "off",
      search: false,
      dailyTexts: 3000,
    });
  });

  it("reserves all of the units or none, per day and kind", async () => {
    const { sqlite, db } = migratedD1();
    expect(await reserveUsage(db, "texts", 6, 10, NOW)).toBe(true);
    expect(await reserveUsage(db, "texts", 5, 10, NOW)).toBe(false);
    expect(await reserveUsage(db, "texts", 4, 10, NOW)).toBe(true);
    expect(await reserveUsage(db, "texts", 1, 10, NOW)).toBe(false);
    expect(await reserveUsage(db, "queries", 11, 10, NOW)).toBe(false);
    expect(used(sqlite, "texts")).toBe(10);
    expect(await reserveUsage(db, "texts", 10, 10, NOW + 86_400_000)).toBe(
      true
    );
  });
});

describe("embedding", () => {
  it("cuts a text on a character boundary at the byte limit", () => {
    const text = storyText("Tiêu đề", "ệ".repeat(2000));
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(
      EMBEDDING_TEXT_MAX_BYTES
    );
    expect(text).not.toContain("\uFFFD");
    expect(queryText(" a  b ")).toBe("task: search result | query: a b");
  });

  it("returns unit vectors in input order and refuses a wrong shape", async () => {
    const run = async () => ({
      data: [
        { index: 1, embedding: unit(1).map((v) => v * 3) },
        { index: 0, embedding: unit(0) },
      ],
    });
    const out = await embedTexts(env({ AI: { run } }), ["a", "b"], 100);
    expect(out[0][0]).toBe(1);
    expect(out[1][1]).toBe(1);
    const bad = { run: async () => ({ data: [{ embedding: [1, 2] }] }) };
    await expect(embedTexts(env({ AI: bad }), ["a"], 100)).rejects.toThrow(
      "dimensions"
    );
  });
});

const item = (title: string) => ({
  title,
  sourceId: "hn",
  url: "https://example.com/x",
});
const T = { duplicateMin: 0.92, differentMax: 0.6 };

describe("pair verdicts", () => {
  it("asks the model when a guard doubts a high score", () => {
    const a = item("Mistral releases Codestral 3 for developers");
    expect(judgePair(0.95, a, item("Codestral 3 is out from Mistral"), T)).toBe(
      "duplicate"
    );
    expect(
      judgePair(0.95, a, item("Mistral releases Codestral 4 for developers"), T)
    ).toBe("guarded");
    expect(
      judgePair(0.95, a, item("Codestral 3 from Mistral reviewed"), T)
    ).toBe("guarded");
    expect(judgePair(0.95, a, item("Weather is nice today 3"), T)).toBe(
      "guarded"
    );
    expect(judgePair(0.7, a, a, T)).toBe("ambiguous");
    expect(judgePair(0.5, a, a, T)).toBe("different");
  });

  it("compares the numbers in two headlines", () => {
    expect(numbersDisagree("v0.2.1 out", "v0.2.2 out")).toBe(true);
    expect(numbersDisagree("v0.2.1 out", "Now out: 0.2.1")).toBe(false);
    expect(numbersDisagree("no number", "GPT-5")).toBe(true);
    expect(numbersDisagree("none", "none either")).toBe(false);
  });

  it("sends an unclear item to the model with every new item it touches", () => {
    const items = [0, 1, 2, 3].map((i) => ({
      ...item(`t${i}`),
      i,
      id: `id${i}`,
    }));
    const pairs: SemanticPair[] = [
      { i: 0, other: { i: 1 }, score: 0.95, verdict: "duplicate" },
      { i: 1, other: { id: "old" }, score: 0.7, verdict: "ambiguous" },
      { i: 2, other: { id: "a" }, score: 0.93, verdict: "duplicate" },
      { i: 2, other: { id: "b" }, score: 0.96, verdict: "duplicate" },
      { i: 3, other: { id: "old" }, score: 0.2, verdict: "different" },
    ];
    const out = settle(items, pairs, new Set());
    expect([...out.needsModel].sort()).toEqual([0, 1]);
    expect(out.clusters).toEqual([
      { new: [0, 1], existing: [] },
      { new: [2], existing: ["b"] },
    ]);
    expect(settle(items, pairs, new Set([3])).needsModel.has(3)).toBe(true);
  });
});

it("keeps the closest pairs of both new items", () => {
  const items = [0, 1, 2, 3, 4].map((i) => ({
    i,
    id: `n${i}`,
    title: `t${i}`,
    sourceId: "hn",
    url: "",
  }));
  const pairs: SemanticPair[] = [1, 2, 3, 4].map((other) => ({
    i: 0,
    other: { i: other },
    score: 1 - other / 10,
    verdict: "ambiguous",
  }));
  const plan = {
    mode: "shadow" as const,
    complete: true,
    reason: "",
    pairs,
    clusters: [],
    needsModel: new Set<number>(),
  };
  expect(pairsToStore(plan, items, []).map((p) => p.otherId)).toEqual([
    "n1",
    "n2",
    "n3",
    "n4",
  ]);
});

it("drops expired rows whatever the flags say", async () => {
  const { sqlite, db } = migratedD1();
  const day = (ago: number) =>
    new Date(NOW - ago * 86_400_000).toISOString().slice(0, 10);
  for (const ago of [0, 91]) {
    sqlite
      .prepare("INSERT INTO semantic_usage VALUES (?, 'agent', 1)")
      .run(day(ago));
  }
  for (const [id, ago] of [
    ["new", 60],
    ["old", 7 * 3600],
  ] as const) {
    sqlite
      .prepare("INSERT INTO semantic_searches VALUES (?, '[]', ?)")
      .run(id, NOW_SEC - ago);
  }
  for (const [id, ago] of [
    ["new", 60],
    ["old", 31 * 86_400],
  ] as const) {
    sqlite
      .prepare(
        "INSERT INTO semantic_pairs VALUES (?, 'o', 'existing', 0.5, 'different', 0, NULL, 'shadow', 1, 'r', ?)"
      )
      .run(id, NOW_SEC - ago);
  }
  await pruneSemantic(db, NOW);
  for (const table of ["semantic_usage", "semantic_searches", "semantic_pairs"])
    expect(count(sqlite, table)).toBe(1);
});

describe("planMerges with embeddings", () => {
  const OLD = "Mistral releases Codestral 3 for developers";
  const SAME = "Codestral 3 is out: Mistral opens its coding assistant";
  const OTHER = "Nvidia opens a data center in Hanoi";
  const vectorFor = (text: string) =>
    text.includes("Codestral") ? unit(0) : unit(5);

  function setup(mode: string, over: Record<string, unknown> = {}) {
    const { sqlite, db } = migratedD1();
    publish(sqlite, "old", OLD, 6 * 3600);
    vectorRow(sqlite, "old", 6 * 3600);
    const { ai, calls } = fakeAi(vectorFor);
    const prompts: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        prompts.push(String(init?.body));
        const body = `data: ${JSON.stringify({
          choices: [{ delta: { content: '{"clusters":[]}' } }],
        })}\n\ndata: [DONE]\n\n`;
        return new Response(body, {
          headers: { "content-type": "text/event-stream" },
        });
      })
    );
    const vectorize = {
      query: async (vector: number[]) => ({
        matches: [{ id: "old", score: vector[0] === 1 ? 0.97 : 0.1 }],
      }),
    };
    const steps: { name: string; action: string; reason?: string }[] = [];
    const ctx = {
      step: {
        do: async (_n: string, ...rest: unknown[]) =>
          (rest.at(-1) as () => Promise<unknown>)(),
      } as unknown as WorkflowStep,
      env: env({
        DB: db,
        ANYROUTER_BASE_URL: "https://anyrouter.dev/api/v1",
        ANYROUTER_MODEL: "test/cluster",
        ANYROUTER_API_KEY: "test-key",
        AI: ai,
        STORY_VECTORS: vectorize,
        SEMANTIC_DEDUPE: mode,
        ...over,
      }),
      runId: "r1",
      steps,
      mode: LIVE_FULL_RUN,
    } as unknown as IngestContext;
    const run = (titles: string[]) =>
      planMerges(
        ctx,
        titles.map(
          (title, i) =>
            ({
              id: `new${i}`,
              source: { id: "hn", type: "rss", config: "{}", enabled: 1 },
              item: {
                url: `https://example.org/${i}`,
                title,
                publishedAt: NOW_SEC - 600,
              },
            }) satisfies NewRow
        ),
        new Map(),
        new Map(),
        NOW
      );
    return { sqlite, run, prompts, calls, steps };
  }

  it("computes nothing while off", async () => {
    const t = setup("off");
    const { plan } = await t.run([SAME, OTHER]);
    expect(plan.merged.size).toBe(0);
    expect(t.calls).toHaveLength(0);
    expect(t.prompts).toHaveLength(1);
    expect(t.steps).toHaveLength(0);
    expect(count(t.sqlite, "semantic_pairs")).toBe(0);
    expect(count(t.sqlite, "semantic_usage")).toBe(0);
  });

  it("shadow records the verdicts and changes neither the merge nor the prompt", async () => {
    const t = setup("shadow");
    const { plan } = await t.run([SAME, OTHER]);
    expect(plan.merged.size).toBe(0);
    expect(t.prompts).toHaveLength(1);
    expect(t.prompts[0]).toContain("Nvidia opens");
    expect(t.steps[0]).toMatchObject({
      name: "semantic-dedupe",
      action: "shadow",
    });
    expect(
      t.sqlite
        .prepare(
          "SELECT verdict, merged, llm_model, complete FROM semantic_pairs WHERE item_id = 'new0' AND other_id = 'old'"
        )
        .get()
    ).toMatchObject({
      verdict: "duplicate",
      merged: 0,
      llm_model: "test/cluster",
      complete: 1,
    });
  });

  it("on merges a duplicate and settles a clear story without a model call", async () => {
    const t = setup("on");
    const { plan } = await t.run([SAME, OTHER]);
    expect(plan.merged.get("new0")?.duplicateOf).toBe("old");
    expect(plan.merged.has("new1")).toBe(false);
    expect(t.prompts).toHaveLength(0);
    expect(used(t.sqlite, "texts")).toBe(2);
    expect(used(t.sqlite, "queries")).toBe(2);
  });

  it("on asks the model when the vector search returned a full close page", async () => {
    const t = setup("on", {
      STORY_VECTORS: {
        query: async (vector: number[]) => ({
          matches: Array.from({ length: 10 }, (_, i) => ({
            id: i === 0 ? "old" : "new0",
            score: vector[0] === 1 ? 0.97 : 0.1,
          })),
        }),
      },
    });
    await t.run([SAME, OTHER]);
    expect(t.prompts).toHaveLength(1);
    expect(t.prompts[0]).toContain("Codestral 3 is out");
    expect(t.prompts[0]).not.toContain("Nvidia opens");
  });

  it("on still sends a guarded pair to the model, and only that item", async () => {
    const t = setup("on");
    const { plan } = await t.run([
      "Mistral Codestral 4 is out for coding assistants",
      OTHER,
    ]);
    expect(plan.merged.size).toBe(0);
    expect(t.prompts).toHaveLength(1);
    expect(t.prompts[0]).toContain("Codestral 4");
    expect(t.prompts[0]).not.toContain("Nvidia opens");
  });

  it.each([
    ["the text cap", { SEMANTIC_DAILY_TEXTS: "1" }],
    ["the query cap", { SEMANTIC_DAILY_QUERIES: "1" }],
    ["no index binding", { STORY_VECTORS: undefined }],
    ["no AI binding", { AI: undefined }],
    [
      "a failed query",
      {
        STORY_VECTORS: {
          query: async () => {
            throw new Error("down");
          },
        },
      },
    ],
  ])("on falls back to the model for every item with %s", async (_n, over) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const t = setup("on", over);
    const { plan } = await t.run([SAME, OTHER]);
    expect(plan.merged.size).toBe(0);
    expect(t.prompts).toHaveLength(1);
    expect(t.prompts[0]).toContain("Codestral 3 is out");
    expect(t.prompts[0]).toContain("Nvidia opens");
    expect(t.steps[0].action).toBe("skipped");
  });

  it("compares a story that is not searchable yet in memory", async () => {
    const t = setup("on", { STORY_VECTORS: undefined });
    t.sqlite.prepare("UPDATE story_vectors SET embedded_at = ?").run(NOW_SEC);
    const { plan } = await t.run([SAME]);
    expect(plan.merged.get("new0")?.duplicateOf).toBe("old");
    expect(used(t.sqlite, "texts")).toBe(2);
  });
});

describe("indexStories", () => {
  const on = (db: D1Database, over: Record<string, unknown> = {}) => {
    const { ai, calls } = fakeAi(() => unit(0));
    const v = fakeVectorize();
    return {
      calls,
      ...v,
      env: env({
        DB: db,
        AI: ai,
        STORY_VECTORS: v.index,
        SEMANTIC_INDEX: "on",
        ...over,
      }),
    };
  };

  it("does nothing while off or unbound", async () => {
    const { sqlite, db } = migratedD1();
    publish(sqlite, "a", "A");
    const off = on(db, { SEMANTIC_INDEX: "off" });
    expect((await indexStories(off.env, NOW)).reason).toBe("flag off");
    const unbound = on(db, { STORY_VECTORS: undefined });
    expect((await indexStories(unbound.env, NOW)).reason).toContain("missing");
    expect(off.calls).toHaveLength(0);
    expect(unbound.calls).toHaveLength(0);
  });

  it("adds missing stories once and drops ones that left the window", async () => {
    const { sqlite, db } = migratedD1();
    publish(sqlite, "a", "A");
    publish(sqlite, "older", "B", 30 * 86_400);
    publish(sqlite, "ancient", "C", 61 * 86_400);
    publish(sqlite, "hidden", "D", 3600, "merged");
    vectorRow(sqlite, "ancient", 61 * 86_400);
    vectorRow(sqlite, "hidden");
    const t = on(db);
    t.stored.set("ancient", {}).set("hidden", {});
    expect(await indexStories(t.env, NOW)).toMatchObject({
      indexed: 2,
      pruned: 2,
    });
    expect([...t.stored.keys()].sort()).toEqual(["a", "older"]);
    expect(count(sqlite, "story_vectors")).toBe(2);
    expect(await indexStories(t.env, NOW)).toMatchObject({
      indexed: 0,
      pruned: 0,
      reason: "index up to date",
    });
    expect(used(sqlite, "texts")).toBe(2);
  });

  it("lets backfill use half of the day's texts, new stories all of them", async () => {
    const { sqlite, db } = migratedD1();
    for (const n of [1, 2, 3]) publish(sqlite, `f${n}`, `F${n}`);
    for (const n of [1, 2]) publish(sqlite, `o${n}`, `O${n}`, 10 * 86_400);
    const t = on(db, { SEMANTIC_DAILY_TEXTS: "4" });
    const stats = await indexStories(t.env, NOW);
    expect(stats).toMatchObject({
      indexed: 3,
      reason: "daily text cap reached",
    });
    expect([...t.stored.keys()].sort()).toEqual(["f1", "f2", "f3"]);
  });
});

describe("related by meaning", () => {
  const DAY = 86_400;

  it("keeps the same-day and near-duplicate guards", () => {
    const story = { id: "s", title: "Alpha beta gamma", published_at: NOW_SEC };
    const at = (id: string, days: number, score: number, title = id) => ({
      id,
      title,
      score,
      published_at: NOW_SEC - days * DAY,
    });
    expect(
      similarPairs(
        story,
        [
          at("today", 0, 0.8),
          at("copy", 3, 0.8, "Alpha beta gamma"),
          at("low", 3, 0.5),
          at("missed-merge", 3, 0.95),
          at("good", 3, 0.8),
          at("s", 3, 0.8),
        ],
        { min: 0.7, below: 0.92 }
      )
    ).toEqual([{ id: "good", score: 0.8 }]);
  });

  it("stores both directions once and serves them only when asked", async () => {
    const { sqlite, db } = migratedD1();
    const fresh = "a".repeat(64);
    const old = "b".repeat(64);
    publish(sqlite, fresh, "Robots learn to fold laundry");
    publish(sqlite, old, "A new method for household manipulation", 20 * DAY);
    vectorRow(sqlite, fresh);
    vectorRow(sqlite, old, 20 * DAY);
    const v = fakeVectorize([
      { id: fresh, score: 1 },
      { id: old, score: 0.81 },
    ]);
    const e = env({
      DB: db,
      STORY_VECTORS: v.index,
      SEMANTIC_RELATED: "shadow",
    });
    expect(await ensureSimilar(e, NOW)).toMatchObject({ checked: 1, rows: 2 });
    expect((await ensureSimilar(e, NOW)).reason).toBe("nothing to match");
    expect(v.queries).toHaveLength(1);

    const plain = await getStory(db, old, { related: true });
    expect(plain?.related).toEqual([]);
    const served = await getStory(db, old, { related: true, similar: true });
    expect(served?.related).toMatchObject([
      { id: fresh, reason: "similar", org: null },
    ]);
  });
});

describe("search by meaning", () => {
  function setup(over: Record<string, unknown> = {}) {
    const { sqlite, db } = migratedD1();
    publish(sqlite, "robot", "Robots learn to fold laundry", 20 * 86_400);
    publish(sqlite, "word", "Household budget app", 86_400);
    const { ai, calls } = fakeAi(() => unit(0));
    const v = fakeVectorize([
      { id: "robot", score: 0.8 },
      { id: "far", score: 0.2 },
    ]);
    return {
      sqlite,
      db,
      calls,
      ...v,
      env: env({
        DB: db,
        AI: ai,
        STORY_VECTORS: v.index,
        SEMANTIC_SEARCH: "on",
        ...over,
      }),
    };
  }

  it("adds its stories to the word matches", async () => {
    const t = setup();
    const ids = await semanticSearchIds(t.env, "household", "1.1.1.1", NOW);
    expect(ids).toEqual(["robot"]);
    const titles = async (semanticIds?: string[], days?: number) =>
      (await getFeed(t.db, { q: "household", semanticIds, days })).days
        .flatMap((d) => d.items)
        .map((i) => i.id);
    expect(await titles()).toEqual(["word"]);
    expect(await titles(ids)).toEqual(["word", "robot"]);
    expect(await titles(ids, 3)).toEqual(["word"]);
  });

  it("answers a repeated search from D1 and stores no words", async () => {
    const t = setup();
    await semanticSearchIds(t.env, "Household  Robots", "1.1.1.1", NOW);
    await semanticSearchIds(t.env, "#household robots", "2.2.2.2", NOW);
    expect(t.calls).toHaveLength(1);
    expect(used(t.sqlite, "search")).toBe(1);
    expect(
      JSON.stringify(t.sqlite.prepare("SELECT * FROM semantic_searches").all())
    ).not.toContain("household");
    await semanticSearchIds(
      t.env,
      "household robots",
      "1.1.1.1",
      NOW + 7 * 3_600_000
    );
    expect(t.calls).toHaveLength(2);
  });

  it.each([
    ["the flag is off", { SEMANTIC_SEARCH: "off" }],
    ["the index is unbound", { STORY_VECTORS: undefined }],
    ["the day's searches are used up", { SEMANTIC_DAILY_SEARCHES: "0" }],
    ["the day's texts are used up", { SEMANTIC_DAILY_TEXTS: "0" }],
    [
      "the caller is over the limit",
      { SEARCH_LIMITER: { limit: async () => ({ success: false }) } },
    ],
  ])("pays for nothing when %s", async (_n, over) => {
    const t = setup(over);
    expect(await semanticSearchIds(t.env, "household", null, NOW)).toEqual([]);
    expect(t.calls).toHaveLength(0);
    expect(t.queries).toHaveLength(0);
  });

  it("returns nothing on a failure, without logging the search", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = setup({
      AI: {
        run: async () => {
          throw new Error("bad input: secret words");
        },
      },
    });
    expect(await semanticSearchIds(t.env, "secret words", null, NOW)).toEqual(
      []
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
  });

  it("ignores a search too short or too long to embed", () => {
    expect(normalizeQuery(" #AI ")).toBeNull();
    expect(normalizeQuery("x".repeat(201))).toBeNull();
    expect(normalizeQuery("  #Gemini   4 ")).toBe("gemini 4");
  });
});

it("the review script lists new merges and lost merges", () => {
  const row = (score: number | null, merged: number, verdict: string) => ({
    item_id: `${score}`,
    other_id: "o",
    other_kind: "existing",
    title: `T${score}`,
    other_title: "O",
    score,
    verdict,
    merged,
  });
  const text = formatPairs(
    [
      row(0.97, 0, "duplicate"),
      row(0.96, 0, "guarded"),
      row(0.4, 1, "different"),
      row(null, 1, "missed"),
    ],
    { duplicate: 0.92, different: 0.6 }
  );
  expect(text).toContain("(new false merges?): 1");
  expect(text).toContain("(merges that would be lost?): 1");
  expect(text).toContain("not returned by the vector search: 1");
  expect(text).toContain("3 items; 1 have no pair at or above 0.6");
  const both = formatPairs(
    [{ ...row(0.4, 0, "different"), other_kind: "new" }],
    { duplicate: 0.92, different: 0.6 }
  );
  expect(both).toContain("2 items; 2 have no pair at or above 0.6");
});

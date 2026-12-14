import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HF_MODEL_EXPAND,
  hfBenchmarks,
  hfReleaseFacts,
  MODEL_BENCHMARK_LIMIT,
  type ModelReleaseFacts,
  modelFamily,
  openRouterReleaseFacts,
} from "../model-releases/facts.js";
import { releaseFactsOf, writeModelReleases } from "../model-releases/store.js";
import { hfModelsAdapter } from "../sources/hfmodels.js";
import { openRouterAdapter } from "../sources/openrouter.js";

const HF_QWEN4 = {
  id: "Qwen/Qwen4-35B-A3B",
  cardData: { license: "apache-2.0", pipeline_tag: "image-text-to-text" },
  likes: 8202,
  trendingScore: 4279,
  private: false,
  safetensors: { parameters: { BF16: 56823261808 }, total: 56823261843 },
  tags: ["transformers", "safetensors", "license:apache-2.0"],
  pipeline_tag: "image-text-to-text",
  createdAt: "2026-12-03T02:45:46.000Z",
};
const OR_QWEN4 = {
  id: "qwen/qwen4-35b-a3b",
  name: "Qwen: Qwen4 35B A3B",
  created: 1796350868,
  context_length: 1048576,
  pricing: { prompt: "0.000000024", completion: "0.000000144" },
  hugging_face_id: "Qwen/Qwen4-35B-A3B",
  architecture: { modality: "text+image+video->text" },
};
const OR_BANANA = {
  id: "google/gemini-nano-banana-3",
  name: "Google: Nano Banana 3",
  created: 1796749366,
  context_length: 131072,
  pricing: { prompt: "0.0000015", completion: "0.0000075" },
  hugging_face_id: null,
  architecture: { modality: "text+image->text+image" },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("model release facts", () => {
  it("reads only what Hugging Face states", () => {
    expect(hfReleaseFacts(HF_QWEN4, HF_QWEN4.tags)).toEqual({
      key: "hf:qwen/qwen4-35b-a3b",
      name: "Qwen4-35B-A3B",
      org: "Qwen",
      releasedAt: Math.floor(Date.parse(HF_QWEN4.createdAt) / 1000),
      weightsUrl: "https://huggingface.co/Qwen/Qwen4-35B-A3B",
      apiUrl: null,
      license: "apache-2.0",
      params: 56823261843,
      contextTokens: null,
      priceInPerM: null,
      priceOutPerM: null,
      task: "image-text-to-text",
      paperIds: [],
      benchmarks: [],
      sourceUrl: null,
      openWeights: null,
      baseModel: null,
      notable: false,
    });
  });

  it("reads the results a card states in model-index and nothing else", () => {
    const card = {
      "model-index": [
        {
          name: "Fern-3-8B",
          results: [
            {
              task: { type: "text-generation" },
              dataset: { name: "SWE-bench Verified", type: "swe-bench" },
              metrics: [
                { type: "resolved", name: "Resolved", value: 71.2 },
                { type: "resolved", name: "Resolved", value: 99 },
                { type: "cost", value: "0.42" },
                { type: "notes", value: "see paper" },
              ],
            },
            { dataset: { type: "mmlu" }, metrics: [{ type: "acc", value: 0 }] },
            { dataset: {}, metrics: [{ type: "acc", value: 1 }] },
          ],
        },
      ],
    };
    expect(hfBenchmarks(card)).toEqual([
      { dataset: "SWE-bench Verified", metric: "Resolved", value: 71.2 },
      { dataset: "SWE-bench Verified", metric: "cost", value: 0.42 },
      { dataset: "mmlu", metric: "acc", value: 0 },
    ]);
    expect(hfBenchmarks({})).toEqual([]);
    expect(hfBenchmarks({ "model-index": "none" })).toEqual([]);
    expect(
      hfReleaseFacts({ ...HF_QWEN4, cardData: card }, HF_QWEN4.tags)?.benchmarks
    ).toHaveLength(3);
    expect(openRouterReleaseFacts(OR_QWEN4)?.benchmarks).toEqual([]);
  });

  it("keeps a card with hundreds of results to a screenful", () => {
    const metrics = Array.from({ length: 40 }, (_, i) => ({
      type: `m${i}`,
      value: i,
    }));
    expect(
      hfBenchmarks({
        "model-index": [{ results: [{ dataset: { name: "MTEB" }, metrics }] }],
      })
    ).toHaveLength(MODEL_BENCHMARK_LIMIT);
  });

  it("leaves a spec null when the source does not give it", () => {
    const bare = hfReleaseFacts(
      { id: "lab/model", createdAt: "2026-12-01T00:00:00Z" },
      []
    );
    expect(bare).toMatchObject({ license: null, params: null, task: null });
    expect(
      hfReleaseFacts({ id: "no-org", createdAt: "2026-12-01" }, [])
    ).toBeNull();
    expect(hfReleaseFacts({ id: "lab/model" }, [])).toBeNull();
  });

  it("leaves out a fine-tune that keeps another organization's model name", () => {
    const at = { createdAt: "2026-12-04T00:00:00Z" };
    expect(
      hfReleaseFacts({ id: "jesdga/Qwen4-35B-A3B-Basalt", ...at }, [
        "base_model:finetune:Qwen/Qwen4-35B-A3B",
      ])
    ).toBeNull();
    expect(
      hfReleaseFacts({ id: "LumineResearch/Lumine2", ...at }, [
        "base_model:finetune:Qwen/Qwen3.5-9B",
      ])
    ).not.toBeNull();
    expect(
      hfReleaseFacts({ id: "Qwen/Qwen4-8B-Instruct", ...at }, [
        "base_model:finetune:Qwen/Qwen4-8B",
      ])
    ).not.toBeNull();
  });

  it("keys an open OpenRouter model to its Hugging Face repo, so both sources are one model", () => {
    const or = openRouterReleaseFacts(OR_QWEN4);
    const hf = hfReleaseFacts(HF_QWEN4, HF_QWEN4.tags);
    expect(or?.key).toBe(hf?.key);
    expect(or).toMatchObject({
      name: "Qwen4-35B-A3B",
      org: "Qwen",
      weightsUrl: "https://huggingface.co/Qwen/Qwen4-35B-A3B",
      apiUrl: "https://openrouter.ai/qwen/qwen4-35b-a3b",
      contextTokens: 1048576,
      priceInPerM: 0.024,
      priceOutPerM: 0.144,
    });
  });

  it("keys an API-only model to its OpenRouter id and drops the provider prefix", () => {
    expect(openRouterReleaseFacts(OR_BANANA)).toMatchObject({
      key: "openrouter:google/gemini-nano-banana-3",
      name: "Nano Banana 3",
      org: "Google",
      weightsUrl: null,
      priceInPerM: 1.5,
      priceOutPerM: 7.5,
    });
    expect(openRouterReleaseFacts({ ...OR_BANANA, id: "a/b:free" })).toBeNull();
  });

  it("skips an OpenRouter alias, which redirects to a family's newest model", async () => {
    const alias = {
      ...OR_BANANA,
      id: "~google/gemini-flash-latest",
      name: "Google: Gemini Flash Latest",
    };
    expect(openRouterReleaseFacts(alias)).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ data: [alias] })))
    );
    expect(await openRouterAdapter.fetchItems({}, 0)).toEqual([]);
  });

  it.each([
    ["Qwen4-35B-A3B", "Qwen4"],
    ["Qwen4 35B A3B", "Qwen4"],
    ["gemma-4-27b-it", "gemma-4"],
    ["Llama-3.1-8B-Instruct", "Llama-3.1"],
    ["Mixtral-8x22B-v0.1", "Mixtral"],
    ["Nano Banana 3", "Nano Banana 3"],
    ["DeepSeek-V4-Flash", "DeepSeek-V4-Flash"],
    ["7B-model", "7B-model"],
  ])("puts %s in the %s family", (name, family) => {
    expect(modelFamily(name)).toBe(family);
  });
});

describe("model-listing adapters", () => {
  it("asks Hugging Face for every field the adapters read", () => {
    for (const field of [
      "createdAt",
      "tags",
      "pipeline_tag",
      "library_name",
      "private",
      "likes",
      "downloads",
      "trendingScore",
      "safetensors",
      "cardData",
    ]) {
      expect(HF_MODEL_EXPAND).toContain(`&expand[]=${field}`);
    }
  });

  it("attaches the facts to the items it emits", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify([HF_QWEN4])))
    );
    const [hfItem] = await hfModelsAdapter.fetchItems({ author: "Qwen" }, 0);
    expect(hfItem.modelRelease?.key).toBe("hf:qwen/qwen4-35b-a3b");

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ data: [OR_BANANA, OR_QWEN4] }))
      )
    );
    const orItems = await openRouterAdapter.fetchItems({}, 0);
    expect(orItems.map((item) => item.modelRelease?.key)).toEqual([
      "openrouter:google/gemini-nano-banana-3",
      "hf:qwen/qwen4-35b-a3b",
    ]);
    expect(
      releaseFactsOf([
        { items: [hfItem, ...orItems, { ...hfItem, modelRelease: undefined }] },
      ])
    ).toHaveLength(3);
  });
});

function database() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(
    readFileSync(
      new URL("../../migrations/0090_model_releases.sql", import.meta.url),
      "utf8"
    )
  );
  raw.exec(
    readFileSync(
      new URL(
        "../../migrations/0099_model_release_benchmarks.sql",
        import.meta.url
      ),
      "utf8"
    )
  );
  raw.exec(
    readFileSync(
      new URL(
        "../../migrations/0101_model_release_history.sql",
        import.meta.url
      ),
      "utf8"
    )
  );
  const db = {
    prepare: (sql: string) => ({
      bind: (...args: never[]) => ({ sql, args }),
    }),
    batch: async (stmts: { sql: string; args: never[] }[]) =>
      stmts.map((s) => ({
        meta: { changes: Number(raw.prepare(s.sql).run(...s.args).changes) },
      })),
  } as unknown as D1Database;
  const rows = () =>
    raw.prepare("SELECT * FROM model_releases ORDER BY key").all() as Record<
      string,
      unknown
    >[];
  return { db, rows };
}

describe("writeModelReleases", () => {
  const hf = hfReleaseFacts(HF_QWEN4, HF_QWEN4.tags) as ModelReleaseFacts;
  const or = openRouterReleaseFacts(OR_QWEN4) as ModelReleaseFacts;

  it("merges the Hugging Face repo and its OpenRouter listing into one row", async () => {
    const { db, rows } = database();
    await writeModelReleases(db, [or], 100);
    await writeModelReleases(db, [hf], 200);
    expect(rows()).toEqual([
      {
        key: "hf:qwen/qwen4-35b-a3b",
        name: "Qwen4-35B-A3B",
        family: "Qwen4",
        org: "Qwen",
        released_at: hf.releasedAt,
        weights_url: "https://huggingface.co/Qwen/Qwen4-35B-A3B",
        api_url: "https://openrouter.ai/qwen/qwen4-35b-a3b",
        license: "apache-2.0",
        params: 56823261843,
        context_tokens: 1048576,
        price_in_per_m: 0.024,
        price_out_per_m: 0.144,
        task: "text+image+video->text",
        benchmarks: null,
        first_seen_at: 100,
        updated_at: 200,
        source_url: null,
        open_weights: null,
        base_model: null,
        notable: 0,
        flagship: 0,
      },
    ]);
  });

  it("converges on replay and takes a changed price", async () => {
    const { db, rows } = database();
    await writeModelReleases(db, [hf, or], 100);
    const once = rows();
    await writeModelReleases(db, [hf, or], 100);
    expect(rows()).toEqual(once);
    await writeModelReleases(db, [{ ...or, priceInPerM: 0.03 }], 300);
    expect(rows()[0]).toMatchObject({
      price_in_per_m: 0.03,
      license: "apache-2.0",
      first_seen_at: 100,
    });
  });

  it("does not rewrite a row whose facts have not changed", async () => {
    const { db, rows } = database();
    await writeModelReleases(db, [hf, or], 100);
    const batch = vi.spyOn(db, "batch");
    await writeModelReleases(db, [hf, or], 200);
    const results = (await batch.mock.results[0].value) as {
      meta: { changes: number };
    }[];
    expect(results.map((r) => r.meta.changes)).toEqual([0, 0]);
    expect(rows()[0]).toMatchObject({ first_seen_at: 100, updated_at: 100 });
    await writeModelReleases(db, [{ ...or, priceInPerM: 0.03 }], 300);
    expect(rows()[0]).toMatchObject({ price_in_per_m: 0.03, updated_at: 300 });
  });

  it("stores a card's results and keeps them when a later listing has none", async () => {
    const { db, rows } = database();
    const results = [
      { dataset: "SWE-bench Verified", metric: "Resolved", value: 71.2 },
    ];
    await writeModelReleases(db, [{ ...hf, benchmarks: results }], 100);
    await writeModelReleases(db, [or], 200);
    expect(JSON.parse(rows()[0].benchmarks as string)).toEqual(results);
  });
});

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HF_MODEL_EXPAND,
  hfBenchmarks,
  hfReleaseFacts,
  type ModelReleaseFacts,
  modelFamily,
  openRouterReleaseFacts,
  statedDescription,
  statedReasoning,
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
      description: null,
      reasoning: null,
    });
  });

  it("reads the results a card states for registry benchmarks and nothing else", () => {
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
            {
              dataset: { name: "MTEB" },
              metrics: [{ type: "acc", value: 50 }],
            },
            { dataset: {}, metrics: [{ type: "acc", value: 1 }] },
          ],
        },
      ],
    };
    expect(hfBenchmarks(card)).toEqual([
      { benchmark: "swe_bench_verified", value: 71.2 },
      { benchmark: "mmlu", value: 0 },
    ]);
    expect(hfBenchmarks({})).toEqual([]);
    expect(hfBenchmarks({ "model-index": "none" })).toEqual([]);
    expect(
      hfReleaseFacts({ ...HF_QWEN4, cardData: card }, HF_QWEN4.tags)?.benchmarks
    ).toHaveLength(2);
    expect(openRouterReleaseFacts(OR_QWEN4)?.benchmarks).toEqual([]);
  });

  it("leaves out a card number it cannot read as a percentage", () => {
    const only = (value: number) =>
      hfBenchmarks({
        "model-index": [
          {
            results: [
              { dataset: { name: "GPQA Diamond" }, metrics: [{ value }] },
            ],
          },
        ],
      });
    expect(only(0.71)).toEqual([]);
    expect(only(140)).toEqual([]);
    expect(only(71)).toEqual([{ benchmark: "gpqa_diamond", value: 71 }]);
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

  it("keeps a listing description and a reasoning level, and invents neither", () => {
    const description =
      "Step 5 Preview is StepFun's flagship model for agentic work, built to go on well past the point where a listing blurb would rather stop.";
    const facts = openRouterReleaseFacts({
      ...OR_BANANA,
      name: "OpenAI: GPT-6.3 Astra (High, Default Fallback)",
      description: `${description} And then some more that should be cut.`,
    });
    expect(facts?.reasoning).toBe("high");
    expect(facts?.description?.startsWith("Step 5 Preview")).toBe(true);
    expect(facts?.description?.length).toBeLessThanOrEqual(240);
    expect(statedReasoning("Qwen3-Max")).toBeNull();
    expect(statedReasoning("MiniCPM5-1B (Reasoning)")).toBeNull();
    expect(statedReasoning("GPT-6.3 Astra (x-high)")).toBe("xhigh");
    expect(statedDescription("too short")).toBeNull();
    expect(statedDescription("   spaced   listing   text  ")).toBe(
      "spaced listing text"
    );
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
    ["GPT-6.3 Astra (High)", "GPT-6.3 Astra"],
    ["GPT-6.3 Astra (Low)", "GPT-6.3 Astra"],
    ["GPT-6.3 Astra (Max)", "GPT-6.3 Astra"],
    ["GPT-6.3 Astra (Medium)", "GPT-6.3 Astra"],
    ["GPT-6.3 Astra (Persistent)", "GPT-6.3 Astra"],
    ["GPT-6.3 Astra (Xhigh)", "GPT-6.3 Astra"],
    ["Qwen4-35B", "Qwen4"],
    ["Qwen4-72B", "Qwen4"],
    ["Qwen3-Max", "Qwen3-Max"],
    ["GPT-6.3 Astra (Pro)", "GPT-6.3 Astra (Pro)"],
    ["MiniCPM5-1B (Reasoning)", "MiniCPM5"],
    ["GPT-6.1 Terra (Non-reasoning)", "GPT-6.1 Terra"],
    ["Claude Opus 5.5 (High, Default Fallback)", "Claude Opus 5.5"],
    ["Claude Fable 5 (Max, Opus 4.8 Fallback)", "Claude Fable 5"],
    ["Claude Sonnet 4.6 (Non-reasoning, Low)", "Claude Sonnet 4.6"],
    ["Gemini 2.5 Flash Preview (Sep '25) (Non-reasoning)", "Gemini 2.5 Flash"],
    ["Beam 2.0 (Pre-RL Checkpoint)", "Beam 2.0 (Pre-RL Checkpoint)"],
    ["Nemotron (Q4_K_M) (64K Context)", "Nemotron (Q4_K_M) (64K Context)"],
    ["GPT-6 Sol (Daybreak Blue, max)", "GPT-6 Sol (Daybreak Blue, max)"],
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
  raw.exec(
    readFileSync(
      new URL("../../migrations/0105_model_benchmarks.sql", import.meta.url),
      "utf8"
    )
  );
  raw.exec(
    readFileSync(
      new URL("../../migrations/0116_model_profile.sql", import.meta.url),
      "utf8"
    )
  );
  const db = {
    prepare: (sql: string) => ({
      bind: (...args: never[]) => ({ sql, args }),
    }),
    batch: async (stmts: { sql: string; args: never[] }[]) => {
      for (const s of stmts) raw.prepare(s.sql).run(...s.args);
      return [];
    },
  } as unknown as D1Database;
  const rows = () =>
    raw.prepare("SELECT * FROM model_releases ORDER BY key").all() as Record<
      string,
      unknown
    >[];
  return { db, rows, raw };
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
        benchmarks: null,
        license: "apache-2.0",
        params: 56823261843,
        context_tokens: 1048576,
        price_in_per_m: 0.024,
        price_out_per_m: 0.144,
        task: "text+image+video->text",
        first_seen_at: 100,
        updated_at: 200,
        source_url: null,
        open_weights: null,
        base_model: null,
        notable: 0,
        flagship: 0,
        description: null,
        reasoning: null,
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

  it("stores a card's results and keeps them when a later listing has none", async () => {
    const { db, raw } = database();
    const results = [{ benchmark: "swe_bench_verified", value: 71.2 }];
    await writeModelReleases(db, [{ ...hf, benchmarks: results }], 100);
    await writeModelReleases(db, [or], 200);
    expect(
      raw
        .prepare(
          "SELECT release_id, benchmark, source, value FROM model_benchmarks"
        )
        .all()
    ).toEqual([
      {
        release_id: "hf:qwen/qwen4-35b-a3b",
        benchmark: "swe_bench_verified",
        source: "card",
        value: 71.2,
      },
    ]);
  });
});

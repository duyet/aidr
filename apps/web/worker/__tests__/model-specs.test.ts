import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  CATALOG_RECHECK_SEC,
  catalogMatcher,
  fetchHfContext,
  HF_CONFIGS_PER_RUN,
  HF_RECHECK_SEC,
  resolveModelSpecs,
} from "../model-releases/model-specs.js";
import {
  anyRouterSpecs,
  hfConfigContext,
  openRouterSpecs,
} from "../model-releases/specs.js";

const migration = (name: string) =>
  readFileSync(new URL(`../../migrations/${name}`, import.meta.url), "utf8");

const or = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Lab: ${id.split("/")[1]}`,
  created: 1_700_000_000,
  context_length: 131_072,
  pricing: { prompt: "0.000001", completion: "0.000004" },
  ...extra,
});

const backends = (...windows: number[]) =>
  windows.map((max_length) => ({ context: { max_length } }));

const ar = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  context_length: 200_000,
  pricing: {
    prompt: "5.5",
    input_per_1m: 5.5,
    output_per_1m: 27.5,
    billing: "credits",
  },
  per_upstream: backends(200_000, 200_000, 1_000_000),
  ...extra,
});

/** Serves each catalog and Hugging Face config from a table; anything else is a 404. */
function fetcher(
  routes: Record<string, { status?: number; body?: unknown } | Error>
) {
  const calls: string[] = [];
  const fn = (async (url: string) => {
    calls.push(url);
    const route = routes[url];
    if (route instanceof Error) throw route;
    if (!route) return new Response("no", { status: 404 });
    return new Response(JSON.stringify(route.body ?? {}), {
      status: route.status ?? 200,
    });
  }) as never;
  return { fn, calls };
}

const OR_URL = "https://openrouter.ai/api/v1/models";
const AR_URL = "https://anyrouter.dev/api/v1/models";
const cfg = (repo: string) =>
  `https://huggingface.co/${repo}/resolve/main/config.json`;

function d1() {
  const raw = new DatabaseSync(":memory:");
  for (const name of [
    "0090_model_releases.sql",
    "0099_model_release_benchmarks.sql",
    "0101_model_release_history.sql",
    "0102_model_anyrouter.sql",
    "0103_model_announcement.sql",
    "0107_model_specs_source.sql",
  ])
    raw.exec(migration(name));
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...next: unknown[]) => statement(sql, next),
    all: async () => ({ results: raw.prepare(sql).all(...(args as never[])) }),
    run: async () => raw.prepare(sql).run(...(args as never[])),
  });
  const writes: string[] = [];
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (list: { run: () => Promise<unknown> }[]) => {
      for (const s of list) {
        await s.run();
        writes.push("write");
      }
      return [];
    },
  } as unknown as D1Database;
  const model = (
    key: string,
    org: string,
    name: string,
    more: {
      weights?: string;
      api?: string;
      released?: number;
      context?: number;
      price?: [number, number];
      anyrouter?: string;
      checkedAt?: number;
    } = {}
  ) =>
    raw
      .prepare(
        `INSERT INTO model_releases (key, name, family, org, released_at, weights_url, api_url, source_url,
           context_tokens, price_in_per_m, price_out_per_m, anyrouter_id, config_checked_at, first_seen_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'https://lab.test/post', ?, ?, ?, ?, ?, 0, 0)`
      )
      .run(
        key,
        name,
        name,
        org,
        more.released ?? 1,
        more.weights ?? null,
        more.api ?? null,
        more.context ?? null,
        more.price?.[0] ?? null,
        more.price?.[1] ?? null,
        more.anyrouter ?? null,
        more.checkedAt ?? null
      );
  const row = (key: string) =>
    raw
      .prepare(
        "SELECT context_tokens, context_source, price_in_per_m, price_out_per_m, config_checked_at FROM model_releases WHERE key = ?"
      )
      .get(key);
  return { db, model, row, writes };
}

describe("openRouterSpecs", () => {
  it("reads the window and the per-million price, and drops a free or negative price", () => {
    expect(openRouterSpecs(or("a/b"))).toEqual({
      contextTokens: 131_072,
      priceInPerM: 1,
      priceOutPerM: 4,
    });
    const free = openRouterSpecs(
      or("a/b", { pricing: { prompt: "0", completion: "0" } })
    );
    expect(free.contextTokens).toBe(131_072);
    expect(free.priceInPerM).toBeNull();
    const router = openRouterSpecs(
      or("a/b", { pricing: { prompt: "-1", completion: "-1" } })
    );
    expect(router.priceInPerM).toBeNull();
  });
});

describe("anyRouterSpecs", () => {
  it("reads no price: not what AnyRouter charges, and not its list price either", () => {
    const priced = anyRouterSpecs(
      ar("a/b", {
        pricing: {
          input_per_1m: 5.5,
          output_per_1m: 27.5,
          list_pricing: { input_per_1m: 2, output_per_1m: 10 },
        },
      })
    );
    expect([priced.priceInPerM, priced.priceOutPerM]).toEqual([null, null]);
  });

  it("takes the window only when most backends state it", () => {
    expect(anyRouterSpecs(ar("a/b")).contextTokens).toBe(200_000);
    // GPT-4o: one backend states 1,048,576, the lab 128,000.
    const inflated = ar("a/b", {
      context_length: 1_048_576,
      per_upstream: backends(128_000, 128_000, 1_048_576),
    });
    expect(anyRouterSpecs(inflated).contextTokens).toBeNull();
    expect(
      anyRouterSpecs(ar("a/b", { per_upstream: [] })).contextTokens
    ).toBeNull();
  });
});

describe("hfConfigContext", () => {
  it("reads max_position_embeddings, the text model of a multimodal config, and a longer rope-scaled length", () => {
    expect(hfConfigContext({ max_position_embeddings: 32_768 })).toBe(32_768);
    expect(
      hfConfigContext({ text_config: { max_position_embeddings: 262_144 } })
    ).toBe(262_144);
    expect(
      hfConfigContext({
        max_position_embeddings: 32_768,
        rope_scaling: { original_max_position_embeddings: 32_768, factor: 4 },
      })
    ).toBe(131_072);
  });

  it("never lowers a window a Llama 3 config already states scaled", () => {
    expect(
      hfConfigContext({
        max_position_embeddings: 131_072,
        rope_scaling: { original_max_position_embeddings: 8192, factor: 8 },
      })
    ).toBe(131_072);
  });

  it("gives null for a config with no window, or no config", () => {
    expect(hfConfigContext({ model_type: "diffusion" })).toBeNull();
    expect(hfConfigContext(null)).toBeNull();
    expect(hfConfigContext({ max_position_embeddings: "many" })).toBeNull();
  });
});

describe("catalogMatcher", () => {
  const match = catalogMatcher([
    or("cohere/command-a"),
    or("mistralai/mistral-large-4"),
    or("deepseek/deepseek-v4-pro"),
    or("qwen/qwen4-35b-a3b", { hugging_face_id: "Qwen/Qwen4-35B-A3B" }),
    or("twin/model-1"),
    or("twin/model1"),
  ]);
  const row = (
    key: string,
    org: string,
    name: string,
    apiUrl: string | null = null
  ) => ({
    key,
    org,
    name,
    api_url: apiUrl,
    anyrouter_id: null,
  });

  it("matches a Hugging Face repo by hugging_face_id, a squashed Epoch key by its id, and a lab alias by identity", () => {
    expect(
      match(row("hf:qwen/qwen4-35b-a3b", "Qwen", "Qwen4-35B-A3B"))?.id
    ).toBe("qwen/qwen4-35b-a3b");
    expect(
      match(row("epoch:deepseek/deepseekv4pro", "DeepSeek", "DeepSeek-V4-Pro"))
        ?.id
    ).toBe("deepseek/deepseek-v4-pro");
    expect(
      match(row("epoch:mistral/mistrallarge4", "Mistral AI", "Mistral Large 4"))
        ?.id
    ).toBe("mistralai/mistral-large-4");
  });

  it("matches nothing loosely, or when two entries spell the same, or when the plus sign differs", () => {
    expect(
      match(row("epoch:deepseek/deepseekv4", "DeepSeek", "DeepSeek-V4"))
    ).toBeUndefined();
    expect(match(row("epoch:twin/model_1", "Twin", "Model 1"))).toBeUndefined();
    expect(match(row("epoch:cohere/commanda", "Cohere", "Command A"))?.id).toBe(
      "cohere/command-a"
    );
    expect(
      match(row("epoch:cohere/commanda", "Cohere", "Command A+"))
    ).toBeUndefined();
  });
});

describe("fetchHfContext", () => {
  it("reads a window, treats a gated or window-less config as final, and a rate limit or outage as retryable", async () => {
    const f = fetcher({
      [cfg("a/ok")]: { body: { max_position_embeddings: 4096 } },
      [cfg("a/none")]: { body: { model_type: "unet" } },
      [cfg("a/gated")]: { status: 401 },
      [cfg("a/busy")]: { status: 429 },
      [cfg("a/down")]: new Error("offline"),
    });
    expect(await fetchHfContext("a/ok", f.fn)).toEqual({
      checked: true,
      contextTokens: 4096,
    });
    expect(await fetchHfContext("a/none", f.fn)).toEqual({
      checked: true,
      contextTokens: null,
    });
    expect(await fetchHfContext("a/gated", f.fn)).toEqual({
      checked: true,
      contextTokens: null,
    });
    expect((await fetchHfContext("a/busy", f.fn)).checked).toBe(false);
    expect((await fetchHfContext("a/down", f.fn)).checked).toBe(false);
  });
});

describe("resolveModelSpecs", () => {
  const NOW = 2_000_000_000;

  it("fills from OpenRouter first, then AnyRouter, then the repo config, and records each source", async () => {
    const { db, model, row } = d1();
    model("epoch:openai/gpt6", "OpenAI", "GPT-6");
    model("epoch:anthropic/claudeopus4", "Anthropic", "Claude Opus 4");
    model("hf:acme/tiny-8b", "acme", "Tiny-8B", {
      weights: "https://huggingface.co/acme/tiny-8b",
    });
    model("epoch:acme/unlisted", "Acme", "Unlisted");
    const f = fetcher({
      [OR_URL]: {
        body: { data: [or("openai/gpt-6", { context_length: 400_000 })] },
      },
      [AR_URL]: {
        body: {
          data: [
            ar("openai/gpt-6", {
              context_length: 1_000_000,
              per_upstream: backends(1_000_000),
            }),
            ar("anthropic/claude-opus-4", {
              pricing: {
                list_pricing: { input_per_1m: 15, output_per_1m: 75 },
              },
            }),
          ],
        },
      },
      [cfg("acme/tiny-8b")]: { body: { max_position_embeddings: 8192 } },
    });

    const result = await resolveModelSpecs(db, NOW, f.fn);

    expect(row("epoch:openai/gpt6")).toMatchObject({
      context_tokens: 400_000,
      context_source: "openrouter",
      price_in_per_m: 1,
    });
    expect(row("epoch:anthropic/claudeopus4")).toMatchObject({
      context_tokens: 200_000,
      context_source: "anyrouter",
      price_in_per_m: null,
    });
    expect(row("hf:acme/tiny-8b")).toMatchObject({
      context_tokens: 8192,
      context_source: "hf-config",
      config_checked_at: NOW,
      price_in_per_m: null,
    });
    expect(row("epoch:acme/unlisted")).toMatchObject({
      context_tokens: null,
      context_source: null,
      price_in_per_m: null,
    });
    expect(result).toMatchObject({
      missing: 4,
      openrouter: { matched: 1, unmatched: 3, context: 1, price: 1 },
      anyrouter: { matched: 1, unmatched: 2, context: 1, price: 0 },
      configChecked: 1,
      configFilled: 1,
    });
  });

  it("keeps a stored value, and a rerun writes nothing and asks for no repo twice", async () => {
    const { db, model, row, writes } = d1();
    model("epoch:openai/gpt6", "OpenAI", "GPT-6", {
      context: 111,
      price: [7, 9],
    });
    model("hf:acme/gated", "acme", "Gated", {
      weights: "https://huggingface.co/acme/gated",
    });
    const f = fetcher({
      [OR_URL]: { body: { data: [or("openai/gpt-6")] } },
      [AR_URL]: { body: { data: [ar("x/y")] } },
      [cfg("acme/gated")]: { status: 401 },
    });
    await resolveModelSpecs(db, NOW, f.fn);
    expect(row("epoch:openai/gpt6")).toMatchObject({
      context_tokens: 111,
      context_source: null,
      price_in_per_m: 7,
      price_out_per_m: 9,
    });
    expect(row("hf:acme/gated")).toMatchObject({
      context_tokens: null,
      config_checked_at: NOW,
    });

    const writesBefore = writes.length;
    const callsBefore = f.calls.filter((u) => u.includes("huggingface")).length;
    await resolveModelSpecs(db, NOW + 1800, f.fn);
    expect(writes.length).toBe(writesBefore);
    expect(f.calls.filter((u) => u.includes("huggingface")).length).toBe(
      callsBefore
    );

    await resolveModelSpecs(db, NOW + HF_RECHECK_SEC + 1, f.fn);
    expect(f.calls.filter((u) => u.includes("huggingface")).length).toBe(
      callsBefore + 1
    );
  });

  it("asks the catalogs at most once a day for models they do not name", async () => {
    const { db, model } = d1();
    model("epoch:old/history", "Old", "History");
    const f = fetcher({
      [OR_URL]: { body: { data: [or("openai/gpt-6")] } },
      [AR_URL]: { body: { data: [ar("x/y")] } },
    });
    const catalogCalls = () =>
      f.calls.filter((u) => u === OR_URL || u === AR_URL).length;
    await resolveModelSpecs(db, NOW, f.fn);
    expect(catalogCalls()).toBe(2);
    await resolveModelSpecs(db, NOW + 1800, f.fn);
    expect(catalogCalls()).toBe(2);
    model("hf:new/release", "New", "Release");
    await resolveModelSpecs(db, NOW + 3600, f.fn);
    expect(catalogCalls()).toBe(4);
    await resolveModelSpecs(db, NOW + CATALOG_RECHECK_SEC + 1, f.fn);
    expect(catalogCalls()).toBe(6);
  });

  it("makes no request when every stored model has a window and a price", async () => {
    const { db, model } = d1();
    model("epoch:a/b", "A", "B", { context: 1, price: [1, 2] });
    const f = fetcher({});
    expect(await resolveModelSpecs(db, NOW, f.fn)).toMatchObject({
      missing: 0,
    });
    expect(f.calls).toEqual([]);
  });

  it("reads at most HF_CONFIGS_PER_RUN configs, newest first, and stops on a rate limit", async () => {
    const { db, model } = d1();
    const routes: Record<string, { status?: number; body?: unknown }> = {
      [OR_URL]: { body: { data: [or("x/y")] } },
      [AR_URL]: { body: { data: [ar("x/y")] } },
    };
    for (let i = 0; i < HF_CONFIGS_PER_RUN + 3; i++) {
      model(`hf:lab/m${i}`, "lab", `m${i}`, {
        weights: `https://huggingface.co/lab/m${i}`,
        released: 100 + i,
      });
      routes[cfg(`lab/m${i}`)] = { body: { max_position_embeddings: 4096 } };
    }
    routes[cfg(`lab/m${HF_CONFIGS_PER_RUN + 2 - 1}`)] = { status: 429 };
    const f = fetcher(routes);
    const result = await resolveModelSpecs(db, NOW, f.fn);
    const asked = f.calls.filter((u) => u.includes("huggingface"));
    expect(asked[0]).toBe(cfg(`lab/m${HF_CONFIGS_PER_RUN + 2}`));
    expect(asked).toHaveLength(2);
    expect(result.configChecked).toBe(1);
  });

  it("still reads configs when a catalog is down, and warns instead of failing", async () => {
    const { db, model, row } = d1();
    model("hf:acme/tiny", "acme", "Tiny", {
      weights: "https://huggingface.co/acme/tiny",
    });
    const f = fetcher({
      [OR_URL]: { status: 503 },
      [AR_URL]: new Error("offline"),
      [cfg("acme/tiny")]: { body: { max_position_embeddings: 2048 } },
    });
    await resolveModelSpecs(db, NOW, f.fn);
    expect(row("hf:acme/tiny")).toMatchObject({
      context_tokens: 2048,
      context_source: "hf-config",
    });
  });
});

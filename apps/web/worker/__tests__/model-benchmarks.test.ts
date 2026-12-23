/**
 * Benchmark scores from several sources: Epoch AI's hub read from a zip cut
 * from the real download, name matching, the idempotent sync into D1, the
 * compare table, the leaderboard and the score-versus-cost chart.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  getLeaderboard,
  getModelComparison,
  getPareto,
  loadScores,
} from "../../src/lib/model-benchmarks.js";
import {
  aaListings,
  aaSourceRows,
  fetchAaCatalog,
  fetchAaRows,
} from "../model-benchmarks/aa.js";
import {
  alignScores,
  attractiveRegion,
  blendedPrice,
  paretoFrontier,
  rankEntries,
} from "../model-benchmarks/chart.js";
import { legacyBenchmarks } from "../model-benchmarks/legacy.js";
import { modelMatcher } from "../model-benchmarks/match.js";
import {
  BENCHMARKS,
  type BenchmarkScore,
  benchmarkDef,
  benchmarkOfCardDataset,
  EPOCH_FILES,
  EPOCH_ZIP_URL,
} from "../model-benchmarks/registry.js";
import {
  epochSourceRows,
  unzipEpoch,
} from "../model-benchmarks/source-rows.js";
import { REFRESH_SEC, syncModelBenchmarks } from "../model-benchmarks/sync.js";
import { hfBenchmarks, hfReleaseFacts } from "../model-releases/facts.js";
import { writeModelReleases } from "../model-releases/store.js";

const zip = () =>
  new Uint8Array(
    readFileSync(
      new URL("./fixtures/epoch-benchmarks-mini.zip", import.meta.url)
    )
  );

const migration = (name: string) =>
  readFileSync(new URL(`../../migrations/${name}`, import.meta.url), "utf8");

/** D1's surface over an in-memory SQLite with every migration these tables touch. */
function d1() {
  const raw = new DatabaseSync(":memory:");
  for (const name of [
    "0090_model_releases.sql",
    "0099_model_release_benchmarks.sql",
    "0100_hf_org_avatars.sql",
    "0101_model_release_history.sql",
    "0102_model_anyrouter.sql",
    "0103_model_announcement.sql",
    "0105_model_benchmarks.sql",
    "0116_model_profile.sql",
  ])
    raw.exec(migration(name));
  raw.exec(
    "CREATE TABLE paper_models (paper_id TEXT, model_key TEXT, PRIMARY KEY (paper_id, model_key))"
  );
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...next: unknown[]) => statement(sql, next),
    all: async () => ({ results: raw.prepare(sql).all(...(args as never[])) }),
    run: async () => raw.prepare(sql).run(...(args as never[])),
  });
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (list: { run: () => Promise<unknown> }[]) => {
      for (const s of list) await s.run();
      return [];
    },
  } as unknown as D1Database;
  return { raw, db };
}

function addModel(
  raw: DatabaseSync,
  key: string,
  org: string,
  name: string,
  prices: [number, number] | null = null
) {
  raw
    .prepare(
      "INSERT INTO model_releases (key, name, family, org, released_at, source_url, first_seen_at, updated_at, price_in_per_m, price_out_per_m) VALUES (?, ?, ?, ?, 1, 'https://x.test', 1, 1, ?, ?)"
    )
    .run(key, name, name, org, prices?.[0] ?? null, prices?.[1] ?? null);
}

const NOW = 1_800_000_000;

/** A fetcher that serves the fixture zip and counts the requests. */
function zipFetcher(status = 200) {
  const calls: string[] = [];
  const fetcher = (async (url: string | URL | Request) => {
    calls.push(String(url));
    return new Response(status === 200 ? zip() : "nope", { status });
  }) as typeof fetch;
  return { fetcher, calls };
}

describe("registry", () => {
  it("has one row per benchmark, each with a way to find a score", () => {
    const ids = BENCHMARKS.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const b of BENCHMARKS)
      expect(b.epoch || b.aa || b.card.length, b.id).toBeTruthy();
  });

  it("maps card dataset names by letters and digits", () => {
    expect(benchmarkOfCardDataset("GPQA  Diamond")?.id).toBe("gpqa_diamond");
    expect(benchmarkOfCardDataset("swe-bench verified")?.id).toBe(
      "swe_bench_verified"
    );
    expect(benchmarkOfCardDataset("TruthfulQA")).toBeNull();
  });
});

describe("Epoch hub zip", () => {
  const files = unzipEpoch(zip());
  const { rows, read } = epochSourceRows(files);
  const row = (benchmark: string, model: string) =>
    rows.find((r) => r.benchmark === benchmark && r.sourceModel === model);

  it("inflates only the files the registry names", () => {
    expect([...files.keys()].every((f) => EPOCH_FILES.has(f))).toBe(true);
    expect(files.has("gsm8k_external.csv")).toBe(false);
    expect(read).toEqual(
      expect.arrayContaining([
        "gpqa_diamond",
        "terminal_bench",
        "arc_agi_2",
        "eci",
      ])
    );
  });

  it("keeps the best score across a model's settings, as a percentage, with the day it was run", () => {
    // gpt-5.5 has _none, _low, _unknown ... rows; the best is the highest.
    const gpt = row("gpqa_diamond", "GPT-5.5");
    expect(gpt?.sourceOrg).toBe("OpenAI");
    expect(gpt?.value).toBeCloseTo(90.6566, 3);
    expect(gpt?.variant).toBe("gpt-5.5_low");
    expect(gpt?.asOf).toMatch(/^2026-\d\d-\d\d$/);
    expect(
      rows.every((r) => r.benchmark !== "gpqa_diamond" || r.value <= 100)
    ).toBe(true);
  });

  it("names a model by Epoch's model group, so settings of one model are one row", () => {
    expect(
      rows.filter(
        (r) =>
          r.benchmark === "gpqa_diamond" && r.sourceModel === "Claude Opus 4.8"
      )
    ).toHaveLength(1);
    expect(row("gpqa_diamond", "Claude Opus 4.8")?.value).toBeCloseTo(
      91.0353,
      3
    );
  });

  it("takes the best agent of Terminal-Bench, and keeps a unit that is not a percentage", () => {
    expect(row("terminal_bench", "GPT-5.5")?.value).toBeCloseTo(84.7191, 3);
    const metr = rows.find((r) => r.benchmark === "metr_time_horizon");
    expect(metr?.value).toBeGreaterThan(100);
    const aider = rows.find((r) => r.benchmark === "aider_polyglot");
    expect(aider?.value).toBeCloseTo(41.8, 1);
  });

  it("keeps the cost of the row it scored best, preferring a known cost on a tie", () => {
    const arc = row("arc_agi_2", "GPT-5.5");
    expect(arc?.value).toBeCloseTo(85, 5);
    expect(arc?.cost).toBe(1.87);
  });

  it("reads a file that names the model directly (ECI)", () => {
    expect(row("eci", "Claude Opus 4.8")?.sourceOrg).toBe("Anthropic");
  });

  it("drops a score outside its unit and falls back to the version name without a setting", () => {
    const head =
      "Model version,Best score (across scorers),Release date,Organization,Started at";
    const out = epochSourceRows(
      new Map([
        [
          "gpqa_diamond.csv",
          [
            head,
            "mystery-model_high,0.5,2026-01-01,Acme,2026-02-02T10:00:00.000Z",
            "broken_high,1.5,2026-01-01,Acme,2026-02-02T10:00:00.000Z",
            ",0.9,2026-01-01,Acme,2026-02-02T10:00:00.000Z",
            "nodate_high,0.4,,Acme,",
          ].join("\n"),
        ],
      ])
    );
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({
      sourceModel: "mystery-model",
      sourceOrg: "Acme",
      value: 50,
      asOf: "2026-02-02",
    });
  });

  it("is deterministic: the same zip reads the same rows", () => {
    expect(epochSourceRows(unzipEpoch(zip())).rows).toEqual(rows);
  });
});

describe("modelMatcher", () => {
  const match = modelMatcher([
    {
      key: "epoch:anthropic/claudeopus48",
      org: "Anthropic",
      name: "Claude Opus 4.8",
    },
    { key: "hf:zai-org/glm-5.2", org: "zai-org", name: "GLM-5.2" },
    { key: "epoch:openai/gpt55", org: "OpenAI", name: "GPT-5.5" },
    { key: "epoch:openai/gpt55dup", org: "OpenAI", name: "GPT 5.5" },
  ]);

  it("matches the lab and the name with only letters and digits", () => {
    expect(match("Anthropic", "Claude Opus 4.8")).toEqual([
      "epoch:anthropic/claudeopus48",
    ]);
    expect(match("Z.ai (Zhipu AI)", "GLM-5.2")).toEqual(["hf:zai-org/glm-5.2"]);
  });

  it("gives every stored row of a model stored twice, and nothing for a near name", () => {
    expect(match("OpenAI", "GPT-5.5")).toHaveLength(2);
    expect(match("OpenAI", "GPT-5.5 Instant")).toEqual([]);
    expect(match("Anthropic", "GPT-5.5")).toEqual([]);
  });
});

describe("syncModelBenchmarks", () => {
  function seed() {
    const t = d1();
    addModel(
      t.raw,
      "epoch:anthropic/claudeopus48",
      "Anthropic",
      "Claude Opus 4.8"
    );
    addModel(t.raw, "epoch:openai/gpt55", "OpenAI", "GPT-5.5");
    addModel(t.raw, "hf:zai-org/glm-5.2", "zai-org", "GLM-5.2");
    addModel(t.raw, "epoch:other/unlisted", "Other", "Unlisted 1");
    return t;
  }
  const snapshot = (raw: DatabaseSync) => ({
    source: raw
      .prepare("SELECT * FROM benchmark_source_rows ORDER BY 1,2,3,4")
      .all(),
    scores: raw.prepare("SELECT * FROM model_benchmarks ORDER BY 1,2,3").all(),
  });

  it("backfills every stored model from the zip on the first run", async () => {
    const { raw, db } = seed();
    const { fetcher, calls } = zipFetcher();
    const result = await syncModelBenchmarks(db, { nowSec: NOW, fetcher });
    expect(calls).toEqual([EPOCH_ZIP_URL]);
    expect(result.fetched).toEqual(["epoch"]);
    expect(result.failed).toEqual([]);
    expect(result.written).toBeGreaterThan(20);
    expect(result.matchedModels).toBe(3);
    expect(result.unmatchedModels).toBeGreaterThan(0);
    const gpqa = raw
      .prepare(
        "SELECT value, as_of, source_model FROM model_benchmarks WHERE release_id = ? AND benchmark = 'gpqa_diamond'"
      )
      .get("epoch:openai/gpt55") as { value: number; source_model: string };
    expect(gpqa.value).toBeCloseTo(90.6566, 3);
    expect(gpqa.source_model).toBe("GPT-5.5");
    // The audit: rows no stored model matched stay in D1 with matches = 0.
    const unmatched = raw
      .prepare(
        "SELECT DISTINCT source_model FROM benchmark_source_rows WHERE matches = 0"
      )
      .all()
      .map((r) => (r as { source_model: string }).source_model);
    expect(unmatched).toContain("Claude Mythos Preview");
    expect(unmatched).not.toContain("GPT-5.5");
    expect(
      raw
        .prepare("SELECT source_rows, matched_models FROM benchmark_sync")
        .get()
    ).toMatchObject({ matched_models: 3 });
  });

  it("writes nothing on a second run over the same zip", async () => {
    const { raw, db } = seed();
    const { fetcher, calls } = zipFetcher();
    await syncModelBenchmarks(db, { nowSec: NOW, fetcher });
    const before = snapshot(raw);
    const changes = () =>
      (raw.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
    const rowsBefore = changes();
    const again = await syncModelBenchmarks(db, {
      nowSec: NOW + REFRESH_SEC + 1,
      fetcher,
    });
    expect(calls).toHaveLength(2); // the zip was downloaded again ...
    expect(again.fetched).toEqual(["epoch"]);
    expect(again.written).toBe(0); // ... and nothing in it was new
    expect(snapshot(raw)).toEqual(before);
    // Only the sync stamp moved: one statement, no data row.
    expect(changes() - rowsBefore).toBe(1);
  });

  it("downloads at most once a day, and still matches a model that arrives in between", async () => {
    const { raw, db } = seed();
    const { fetcher, calls } = zipFetcher();
    await syncModelBenchmarks(db, { nowSec: NOW, fetcher });
    addModel(raw, "epoch:alibaba/qwen3.7max", "Alibaba", "Qwen3.7-Max");
    const noModel = await syncModelBenchmarks(db, {
      nowSec: NOW + 3600,
      fetcher,
    });
    expect(calls).toHaveLength(1);
    expect(noModel.fetched).toEqual([]);
    const scoresOf = (key: string) =>
      (
        raw
          .prepare(
            "SELECT count(*) AS n FROM model_benchmarks WHERE release_id = ?"
          )
          .get(key) as { n: number }
      ).n;
    // Claude Mythos Preview was an unmatched source row; now its model exists.
    addModel(
      raw,
      "epoch:anthropic/claudemythospreview",
      "Anthropic",
      "Claude Mythos Preview"
    );
    addModel(raw, "epoch:acme/brandnew", "Acme", "Brand New 1");
    expect(scoresOf("epoch:anthropic/claudemythospreview")).toBe(0);
    await syncModelBenchmarks(db, { nowSec: NOW + 7200, fetcher });
    expect(calls).toHaveLength(1);
    expect(scoresOf("epoch:anthropic/claudemythospreview")).toBeGreaterThan(0);
    expect(scoresOf("epoch:acme/brandnew")).toBe(0); // no score is invented
  });

  it("keeps what is stored when the download fails", async () => {
    const { raw, db } = seed();
    await syncModelBenchmarks(db, {
      nowSec: NOW,
      fetcher: zipFetcher().fetcher,
    });
    const before = snapshot(raw);
    const bad = await syncModelBenchmarks(db, {
      nowSec: NOW + REFRESH_SEC + 1,
      fetcher: zipFetcher(503).fetcher,
    });
    expect(bad.fetched).toEqual([]);
    expect(bad.failed[0]).toMatch(/epoch.*503/);
    expect(snapshot(raw)).toEqual(before);
  });

  it("removes a score the source dropped, and a match that no longer holds", async () => {
    const { raw, db } = seed();
    await syncModelBenchmarks(db, {
      nowSec: NOW,
      fetcher: zipFetcher().fetcher,
    });
    raw
      .prepare("DELETE FROM model_releases WHERE key = 'epoch:openai/gpt55'")
      .run();
    const after = await syncModelBenchmarks(db, {
      nowSec: NOW + 60,
      fetcher: zipFetcher().fetcher,
    });
    expect(after.matchedModels).toBe(2);
    expect(
      raw
        .prepare(
          "SELECT count(*) AS n FROM model_benchmarks WHERE release_id = 'epoch:openai/gpt55'"
        )
        .get()
    ).toEqual({ n: 0 });
  });

  it("leaves Artificial Analysis off without a key and reads it with one", async () => {
    const { raw, db } = seed();
    const calls: { url: string; key: string | null }[] = [];
    const fetcher = (async (
      url: string | URL | Request,
      init?: RequestInit
    ) => {
      calls.push({
        url: String(url),
        key: new Headers(init?.headers).get("x-api-key"),
      });
      if (String(url) === EPOCH_ZIP_URL) return new Response(zip());
      return Response.json({
        data: [
          {
            name: "GPT-5.5",
            slug: "gpt-5-5",
            release_date: "2026-04-23",
            model_creator: { name: "OpenAI" },
            evaluations: {
              gpqa: 0.93,
              hle: 0.4,
              artificial_analysis_intelligence_index: 71.2,
            },
          },
        ],
      });
    }) as typeof fetch;
    await syncModelBenchmarks(db, { nowSec: NOW, aaKey: "", fetcher });
    expect(calls.map((c) => c.url)).toEqual([EPOCH_ZIP_URL]);
    const withKey = await syncModelBenchmarks(db, {
      nowSec: NOW + 60,
      aaKey: "secret",
      fetcher,
    });
    expect(withKey.fetched).toEqual(["aa"]);
    expect(calls.at(-1)).toMatchObject({ key: "secret" });
    const aa = raw
      .prepare(
        "SELECT benchmark, value, as_of, url, cost FROM model_benchmarks WHERE source = 'aa' AND release_id = 'epoch:openai/gpt55' ORDER BY benchmark"
      )
      .all();
    expect(aa).toEqual([
      {
        benchmark: "aa_intelligence",
        value: 71.2,
        as_of: "2026-04-23",
        url: "https://artificialanalysis.ai/models/gpt-5-5",
        cost: null,
      },
      {
        benchmark: "gpqa_diamond",
        value: 93,
        as_of: "2026-04-23",
        url: "https://artificialanalysis.ai/models/gpt-5-5",
        cost: null,
      },
      {
        benchmark: "hle",
        value: 40,
        as_of: "2026-04-23",
        url: "https://artificialanalysis.ai/models/gpt-5-5",
        cost: null,
      },
    ]);
  });

  it("reads a free-list index from the model itself when evaluations omit it", () => {
    const rows = aaSourceRows({
      data: [
        {
          name: "Gemini Decision 2",
          slug: "gemini-decision-2",
          release_date: "2026-12-15",
          model_creator: { name: "Google" },
          artificial_analysis_intelligence_index: 54,
        },
      ],
    });
    expect(rows).toEqual([
      expect.objectContaining({
        benchmark: "aa_intelligence",
        sourceModel: "Gemini Decision 2",
        sourceOrg: "Google",
        value: 54,
      }),
    ]);
    expect(aaListings({ data: [{ name: "Gemini Decision 2" }] })).toEqual([]);
  });

  it("keeps the best score when one model is listed once per effort", () => {
    const listing = (name: string, gpqa: number) => ({
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      release_date: "2026-12-15",
      model_creator: { name: "OpenAI" },
      evaluations: { gpqa },
    });
    const rows = aaSourceRows({
      data: [listing("GPT-5 (Low)", 0.6), listing("GPT-5 (High)", 0.8)],
    });
    const gpqa = rows.filter((r) => r.benchmark === "gpqa_diamond");
    expect(gpqa).toHaveLength(1);
    expect(gpqa[0]?.value).toBe(80);
  });

  it("adds an Artificial Analysis model the timeline does not have, and does not copy one it does", async () => {
    const { raw, db } = seed();
    const fetcher = (async (url: string | URL | Request) => {
      if (String(url) === EPOCH_ZIP_URL) return new Response(zip());
      return Response.json({
        data: [
          {
            name: "GPT-5.5",
            slug: "gpt-5-5",
            release_date: "2026-04-23",
            model_creator: { name: "OpenAI" },
            evaluations: { artificial_analysis_intelligence_index: 71.2 },
            pricing: {
              price_1m_input_tokens: 1.25,
              price_1m_output_tokens: 10,
            },
          },
          {
            name: "Brand New 2",
            slug: "brand-new-2",
            release_date: "2026-12-01",
            model_creator: { name: "Acme" },
            evaluations: {
              artificial_analysis_intelligence_index: 40,
              artificial_analysis_legal_index: 33,
            },
            pricing: { price_1m_input_tokens: 0.5, price_1m_output_tokens: 2 },
            artificial_analysis_intelligence_index_cost: {
              cost_per_task: { total_cost: 0.2 },
            },
          },
        ],
      });
    }) as typeof fetch;
    await syncModelBenchmarks(db, { nowSec: NOW, aaKey: "secret", fetcher });
    const added = raw
      .prepare(
        "SELECT key, org, price_in_per_m, price_out_per_m, source_url FROM model_releases WHERE name = 'Brand New 2'"
      )
      .get() as {
      key: string;
      org: string;
      price_in_per_m: number;
      price_out_per_m: number;
      source_url: string;
    };
    expect(added.org).toBe("Acme");
    expect(added.key.startsWith("aa:")).toBe(true);
    expect(added.price_in_per_m).toBe(0.5);
    expect(added.price_out_per_m).toBe(2);
    expect(added.source_url).toBe(
      "https://artificialanalysis.ai/models/brand-new-2"
    );
    expect(
      raw
        .prepare(
          "SELECT value, cost FROM model_benchmarks WHERE release_id = ? AND benchmark = 'aa_intelligence'"
        )
        .get(added.key)
    ).toEqual({ value: 40, cost: 0.2 });
    expect(
      raw
        .prepare(
          "SELECT count(*) AS n FROM model_releases WHERE org = 'OpenAI' AND name = 'GPT-5.5'"
        )
        .get()
    ).toEqual({ n: 1 });
    expect(
      raw
        .prepare(
          "SELECT price_in_per_m FROM model_releases WHERE key = 'epoch:openai/gpt55'"
        )
        .get()
    ).toEqual({ price_in_per_m: null });
  });
});

describe("Artificial Analysis adapter", () => {
  it("makes no request without a key", async () => {
    let called = false;
    const out = await fetchAaRows(undefined, (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch);
    expect(out).toBeNull();
    expect(called).toBe(false);
  });

  it("reads nothing from a body of another shape", () => {
    expect(aaSourceRows({ models: [] })).toEqual([]);
    expect(aaSourceRows([{ name: "x" }])).toEqual([]);
  });

  it("follows has_more and stops when a page does not", async () => {
    const pages: string[] = [];
    const fetcher = (async (url: string | URL | Request) => {
      const href = String(url);
      pages.push(href);
      const page = new URL(href).searchParams.get("page") ?? "1";
      return Response.json({
        pagination: { has_more: page === "1" },
        data: [
          {
            name: page === "1" ? "One" : "Two",
            slug: page === "1" ? "one" : "two",
            release_date: "2026-01-02",
            model_creator: { name: "Acme" },
            evaluations: { artificial_analysis_intelligence_index: 10 },
          },
        ],
      });
    }) as typeof fetch;
    const catalog = await fetchAaCatalog("secret", fetcher);
    expect(pages).toEqual([
      "https://artificialanalysis.ai/api/v2/language/models/free",
      "https://artificialanalysis.ai/api/v2/language/models/free?page=2",
    ]);
    expect(catalog?.models.map((model) => model.name)).toEqual(["One", "Two"]);
  });

  it("keeps the best setting of a model whatever order or page lists it", async () => {
    // Scores and costs Artificial Analysis lists for Claude Opus 5.6.
    const listing = (setting: string, index: number, cost: number) => ({
      name: `Claude Opus 5.6 (${setting}, Default Fallback)`,
      slug: "claude-opus-5-6",
      release_date: "2026-12-22",
      model_creator: { name: "Anthropic" },
      evaluations: { artificial_analysis_intelligence_index: index },
      artificial_analysis_intelligence_index_cost: {
        cost_per_task: { total_cost: cost },
      },
    });
    const fetcher = (async (url: string | URL | Request) => {
      const first = !new URL(String(url)).searchParams.has("page");
      return Response.json({
        pagination: { has_more: first },
        data: first
          ? [listing("Medium", 58.9, 1.62), listing("High", 61.2, 2.2)]
          : [listing("Max", 64.8, 11.56), listing("Low", 58.7, 1.44)],
      });
    }) as typeof fetch;
    const catalog = await fetchAaCatalog("secret", fetcher);
    expect(catalog?.models).toHaveLength(1);
    expect(catalog?.rows).toMatchObject([
      {
        benchmark: "aa_intelligence",
        sourceModel: "Claude Opus 5.6 (Max, Default Fallback)",
        value: 64.8,
        cost: 11.56,
      },
    ]);
  });
});

describe("card scores", () => {
  const card = {
    "model-index": [
      {
        results: [
          {
            dataset: { name: "GPQA Diamond" },
            metrics: [
              { name: "Accuracy", value: 71.2 },
              { name: "Other", value: 3 },
            ],
          },
          {
            dataset: { name: "SWE-bench Verified" },
            metrics: [{ value: 0.5 }],
          },
          { dataset: { name: "HLE" }, metrics: [{ value: 140 }] },
          { dataset: { name: "TruthfulQA" }, metrics: [{ value: 60 }] },
        ],
      },
    ],
  };

  it("keeps the first metric of a registry benchmark and drops a number it cannot read as a percentage", () => {
    expect(hfBenchmarks(card)).toEqual([
      { benchmark: "gpqa_diamond", value: 71.2 },
    ]);
  });

  it("stores them as card scores and a rerun writes nothing", async () => {
    const { raw, db } = d1();
    const facts = hfReleaseFacts(
      { id: "acme/Model-9", createdAt: "2026-12-01T00:00:00Z", cardData: card },
      []
    );
    if (!facts) throw new Error("facts");
    await writeModelReleases(db, [facts], NOW);
    const n = () =>
      (raw.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
    expect(raw.prepare("SELECT * FROM model_benchmarks").all()).toEqual([
      {
        release_id: "hf:acme/model-9",
        benchmark: "gpqa_diamond",
        source: "card",
        value: 71.2,
        as_of: "2026-12-01",
        url: "https://huggingface.co/acme/Model-9",
        source_model: null,
        cost: null,
      },
    ]);
    const before = n();
    await writeModelReleases(db, [facts], NOW);
    // The release row updates its timestamp; the score row is untouched.
    expect(
      raw.prepare("SELECT count(*) AS n FROM model_benchmarks").get()
    ).toEqual({ n: 1 });
    expect(n() - before).toBe(1);
    // A later run without results keeps the stored score.
    await writeModelReleases(db, [{ ...facts, benchmarks: [] }], NOW + 5);
    expect(
      raw.prepare("SELECT count(*) AS n FROM model_benchmarks").get()
    ).toEqual({ n: 1 });
  });
});

const score = (
  benchmark: string,
  source: BenchmarkScore["source"],
  value: number,
  cost: number | null = null
): BenchmarkScore => ({
  benchmark,
  source,
  value,
  as_of: "2026-01-01",
  url: null,
  cost,
});

describe("alignScores", () => {
  const scores = new Map<string, BenchmarkScore[]>([
    ["a", [score("gpqa_diamond", "epoch", 90), score("hle", "epoch", 30)]],
    [
      "b",
      [score("gpqa_diamond", "epoch", 85), score("gpqa_diamond", "card", 99)],
    ],
    ["c", [score("gpqa_diamond", "epoch", 90)]],
  ]);
  const rows = alignScores(
    [{ key: "a" }, { key: "b" }, { key: "c" }, { key: "d" }],
    scores
  );

  it("lists a row per benchmark and source, never mixing sources, in registry order", () => {
    expect(rows.map((r) => [r.benchmark, r.source])).toEqual([
      ["gpqa_diamond", "epoch"],
      ["gpqa_diamond", "card"],
      ["hle", "epoch"],
    ]);
  });

  it("puts null where a model has no value and marks the best, ties included", () => {
    const gpqa = rows[0].cells;
    expect(gpqa.map((c) => c?.value ?? null)).toEqual([90, 85, 90, null]);
    expect(gpqa.map((c) => c?.best ?? null)).toEqual([true, false, true, null]);
  });

  it("marks no best when only one model has the number", () => {
    expect(rows[1].cells.map((c) => c?.best ?? null)).toEqual([
      null,
      false,
      null,
      null,
    ]);
    expect(rows[2].cells[0]?.best).toBe(false);
  });

  it("prefers the lower value where lower is better", () => {
    const def = benchmarkDef("gpqa_diamond");
    if (!def) throw new Error("def");
    const lower = { ...def, higherIsBetter: false };
    expect(
      rankEntries(
        lower,
        [
          { value: 1, name: "x" },
          { value: 2, name: "y" },
        ],
        5
      )[0].name
    ).toBe("x");
  });
});

describe("rankEntries", () => {
  const def = benchmarkDef("hle");
  if (!def) throw new Error("def");
  it("sorts best first, ranks ties alike and cuts to the limit", () => {
    const ranked = rankEntries(
      def,
      [
        { value: 50, name: "B" },
        { value: 60, name: "C" },
        { value: 50, name: "A" },
        { value: 10, name: "D" },
      ],
      3
    );
    expect(ranked.map((e) => [e.name, e.rank])).toEqual([
      ["C", 1],
      ["A", 2],
      ["B", 2],
    ]);
  });
});

describe("paretoFrontier", () => {
  const p = (name: string, x: number, y: number) => ({ name, x, y });
  const names = (list: { name: string }[]) => list.map((q) => q.name);

  it("leaves out a model that another beats on both cost and score", () => {
    const frontier = paretoFrontier([
      p("cheap-weak", 1, 10),
      p("mid", 2, 50),
      p("dear-weak", 3, 40),
      p("dear-strong", 5, 90),
    ]);
    expect(names(frontier)).toEqual(["cheap-weak", "mid", "dear-strong"]);
  });

  it("drops a model that costs the same but scores less, and one that costs more for the same score", () => {
    expect(
      names(paretoFrontier([p("a", 2, 50), p("b", 2, 40), p("c", 3, 50)]))
    ).toEqual(["a"]);
  });

  it("keeps models tied on cost and score", () => {
    expect(
      names(paretoFrontier([p("a", 2, 50), p("b", 2, 50), p("c", 1, 10)]))
    ).toEqual(["c", "a", "b"]);
  });

  it("handles no points, one point and a score where lower is better", () => {
    expect(paretoFrontier([])).toEqual([]);
    expect(names(paretoFrontier([p("a", 1, 1)]))).toEqual(["a"]);
    expect(
      names(paretoFrontier([p("a", 1, 5), p("b", 2, 3), p("c", 3, 4)], false))
    ).toEqual(["a", "b"]);
  });

  it("does not depend on input order", () => {
    const pts = [p("a", 3, 5), p("b", 1, 1), p("c", 2, 3), p("d", 2, 2)];
    expect(names(paretoFrontier(pts))).toEqual(
      names(paretoFrontier([...pts].reverse()))
    );
  });
});

describe("attractiveRegion and blendedPrice", () => {
  it("is the cheaper, better half by median, and needs four models", () => {
    expect(attractiveRegion([{ x: 1, y: 1 }])).toBeNull();
    expect(
      attractiveRegion([
        { x: 1, y: 10 },
        { x: 2, y: 20 },
        { x: 4, y: 30 },
        { x: 8, y: 40 },
      ])
    ).toEqual({ x_max: 3, y_min: 25 });
  });

  it("blends input and output 3:1 and needs both", () => {
    expect(blendedPrice(2, 10)).toBe(4);
    expect(blendedPrice(2, null)).toBeNull();
  });
});

describe("legacyBenchmarks", () => {
  it("gives one entry per benchmark from the preferred source, in the old shape", () => {
    expect(
      legacyBenchmarks([
        score("hle", "card", 20),
        score("gpqa_diamond", "card", 70),
        score("gpqa_diamond", "epoch", 80),
      ])
    ).toEqual([
      { dataset: "GPQA Diamond", metric: "Epoch AI", value: 80 },
      { dataset: "Humanity's Last Exam", metric: "Model card", value: 20 },
    ]);
  });
});

describe("benchmark readers over D1", () => {
  async function filled() {
    const t = d1();
    addModel(
      t.raw,
      "epoch:anthropic/claudeopus48",
      "Anthropic",
      "Claude Opus 4.8",
      [5, 25]
    );
    addModel(t.raw, "epoch:openai/gpt55", "OpenAI", "GPT-5.5", [1.25, 10]);
    addModel(t.raw, "hf:zai-org/glm-5.2", "zai-org", "GLM-5.2");
    await syncModelBenchmarks(t.db, {
      nowSec: NOW,
      fetcher: zipFetcher().fetcher,
    });
    return t;
  }

  it("loads a model's scores in registry order", async () => {
    const { db } = await filled();
    const scores =
      (await loadScores(db, ["epoch:openai/gpt55"])).get(
        "epoch:openai/gpt55"
      ) ?? [];
    expect(scores.map((s) => s.benchmark)).toEqual(
      [...scores.map((s) => s.benchmark)].sort(
        (a, b) =>
          BENCHMARKS.findIndex((d) => d.id === a) -
          BENCHMARKS.findIndex((d) => d.id === b)
      )
    );
    expect(scores.find((s) => s.benchmark === "arc_agi_2")?.cost).toBe(1.87);
  });

  it("aligns a comparison and keeps the order asked", async () => {
    const { db } = await filled();
    const cmp = await getModelComparison(db, [
      "epoch:openai/gpt55",
      "epoch:anthropic/claudeopus48",
    ]);
    expect(cmp.models.map((m) => m.name)).toEqual([
      "GPT-5.5",
      "Claude Opus 4.8",
    ]);
    const gpqa = cmp.rows.find(
      (r) => r.benchmark === "gpqa_diamond" && r.source === "epoch"
    );
    expect(gpqa?.cells.map((c) => c?.best)).toEqual([false, true]);
    expect(cmp.lab_colors.openai.light).toMatch(/^#/);
    expect(cmp.benchmark_defs.length).toBe(BENCHMARKS.length);
  });

  it("ranks a leaderboard and says which sources it could use", async () => {
    const { db } = await filled();
    const board = await getLeaderboard(db, { benchmark: "gpqa_diamond" });
    expect(board?.source).toBe("epoch");
    expect(board?.entries.map((e) => [e.rank, e.model.name])).toEqual([
      [1, "GLM-5.2"],
      [2, "Claude Opus 4.8"],
      [3, "GPT-5.5"],
    ]);
    expect(board?.sources).toEqual([{ source: "epoch", count: 3 }]);
    expect(await getLeaderboard(db, { benchmark: "nope" })).toBeNull();
  });

  it("plots score against cost per task and marks the frontier", async () => {
    const { db } = await filled();
    const chart = await getPareto(db, { benchmark: "arc_agi_2" });
    expect(chart?.x_kind).toBe("cost_per_task");
    expect(chart?.points.every((p) => p.x > 0)).toBe(true);
    expect(chart?.points.some((p) => p.frontier)).toBe(true);
    const byPrice = await getPareto(db, {
      benchmark: "gpqa_diamond",
      x: "price_per_m",
    });
    expect(byPrice?.x_kind).toBe("price_per_m");
    expect(byPrice?.points.map((p) => p.model.name).sort()).toEqual([
      "Claude Opus 4.8",
      "GPT-5.5",
    ]);
  });

  it("plots one point for a model listed twice, at its best score then its price", async () => {
    const { db, raw } = await filled();
    addModel(raw, "epoch:openai/gpt55-alt", "OpenAI", "GPT-5.5", [9, 90]);
    raw
      .prepare(
        `INSERT INTO model_benchmarks (release_id, benchmark, source, value, as_of, url, cost)
         SELECT ?, benchmark, source, value, as_of, url, cost
         FROM model_benchmarks WHERE release_id = ?`
      )
      .run("epoch:openai/gpt55-alt", "epoch:openai/gpt55");
    const chart = await getPareto(db, {
      benchmark: "gpqa_diamond",
      x: "price_per_m",
    });
    const names = chart?.points.map((p) => p.model.name) ?? [];
    expect(new Set(names).size).toBe(names.length);
    const gpt = chart?.points.find((p) => p.model.name === "GPT-5.5");
    expect(gpt?.x).toBe(blendedPrice(1.25, 10));
  });
});

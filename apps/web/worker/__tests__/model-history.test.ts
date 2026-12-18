/**
 * Model release history: Epoch AI's CSV read into release facts, the
 * curated flagship table, and the backfill write that keeps one row per
 * model and changes nothing on a rerun.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseHistoryFact } from "../admin/handlers/models.js";
import {
  csvRecords,
  epochReleaseFacts,
  parseCsv,
} from "../model-releases/epoch.js";
import { hfReleaseFacts } from "../model-releases/facts.js";
import {
  isFlagship,
  modelIdentity,
  statedParams,
} from "../model-releases/lines.js";
import {
  reclassifyModelReleases,
  writeModelHistory,
  writeModelReleases,
} from "../model-releases/store.js";

const HEADER =
  "Model,Organization,Publication date,Domain,Model accessibility,Notability criteria,Frontier model,Base model,Link,Parameters,Organization categorization";

function csv(...rows: string[]): string {
  return [HEADER, ...rows].join("\n");
}

describe("parseCsv", () => {
  it("reads quoted commas, doubled quotes, newlines inside a field and CRLF", () => {
    expect(
      parseCsv('a,"b, c","say ""hi""","line\nbreak"\r\nx,y,z,w\r\n')
    ).toEqual([
      ["a", "b, c", 'say "hi"', "line\nbreak"],
      ["x", "y", "z", "w"],
    ]);
  });
});

describe("epochReleaseFacts", () => {
  const facts = (...rows: string[]) =>
    epochReleaseFacts(csvRecords(csv(...rows)), "2020-01-01");

  it("turns a notable API model into a release linked to its announcement", () => {
    const [gpt] = facts(
      'GPT-4,OpenAI,2023-03-15,"Language,Vision",API access,SOTA improvement,True,,"https://openai.com/research/gpt-4\n\nhttps://x.com/openai",'
    );
    expect(gpt).toMatchObject({
      key: "epoch:openai/gpt4",
      name: "GPT-4",
      org: "OpenAI",
      weightsUrl: null,
      sourceUrl: "https://openai.com/research/gpt-4",
      openWeights: false,
      baseModel: null,
      notable: true,
      task: "language, vision",
    });
    expect(new Date(gpt.releasedAt * 1000).toISOString().slice(0, 10)).toBe(
      "2023-03-15"
    );
  });

  it("keys a model whose link is its Hugging Face repo like the listing does", () => {
    const [qwen] = facts(
      "Qwen4-35B-A3B,Alibaba,2026-12-04,Language,Open weights (unrestricted),,,,https://huggingface.co/Qwen/Qwen4-35B-A3B,35000000000,Industry"
    );
    expect(qwen.key).toBe("hf:qwen/qwen4-35b-a3b");
    expect(qwen.weightsUrl).toBe("https://huggingface.co/Qwen/Qwen4-35B-A3B");
    expect(qwen.params).toBe(35e9);
  });

  it("leaves out old, unusable, off-topic, quantized and linkless rows", () => {
    expect(
      facts(
        "Old,OpenAI,2019-06-01,Language,API access,x,,,https://a.example,",
        "Secret,OpenAI,2024-06-01,Language,Unreleased,x,,,https://a.example,",
        "Fold,DeepMind,2024-06-01,Biology,Open weights (unrestricted),x,,,https://a.example,",
        "Gemma 4 31B IT QAT,Google DeepMind,2026-04-01,Language,Open weights (unrestricted),,,Gemma 4 31B IT,https://a.example,",
        "NoLink,OpenAI,2024-06-01,Language,API access,x,,,,",
        "MicroNet,MIT,2024-06-01,Language,Open weights (unrestricted),,,,https://a.example,,Academia"
      )
    ).toEqual([]);
  });

  it("keeps a lab's own post-training of its model upstream, and drops a plain fine-tune of another lab's", () => {
    const out = facts(
      "DeepSeek-V3,DeepSeek,2024-12-26,Language,Open weights (unrestricted),x,,,https://a.example/v3,",
      "DeepSeek-R1,DeepSeek,2025-01-20,Language,Open weights (unrestricted),x,,DeepSeek-V3,https://a.example/r1,",
      "Composer 2,Cursor,2026-03-01,Language,API access,Significant use,,DeepSeek-V3,https://a.example/c2,",
      "Tiny Tune,Someone,2026-03-01,Language,Open weights (unrestricted),,,DeepSeek-V3,https://a.example/t,"
    );
    expect(out.map((f) => [f.name, f.baseModel])).toEqual([
      ["DeepSeek-V3", null],
      ["DeepSeek-R1", null],
      ["Composer 2", "DeepSeek-V3"],
    ]);
  });

  it("names the first of several organizations without its note", () => {
    const [glm] = facts(
      'GLM-4.5,"Z.ai (Zhipu AI),Tsinghua University",2025-07-28,Language,Open weights (unrestricted),x,,,https://a.example,'
    );
    expect(glm.org).toBe("Z.ai");
  });
});

describe("isFlagship", () => {
  const f = (
    org: string,
    name: string,
    notable = false,
    baseModel: string | null = null
  ) => isFlagship({ org, name, notable, baseModel });

  it.each([
    ["OpenAI", "GPT-6.3 Astra"],
    ["OpenAI", "GPT-4"],
    ["OpenAI", "o3"],
    ["Anthropic", "Claude Opus 5.5"],
    ["Google DeepMind", "Gemini 3 Pro"],
    ["google", "gemini-4-carbon"],
    ["Meta AI", "Llama 3.1-405B"],
    ["meta-llama", "Llama-4-Scout"],
    ["xAI", "Grok 4"],
    ["DeepSeek", "DeepSeek-R1"],
    ["deepseek-ai", "DeepSeek-V3"],
    ["Alibaba", "Qwen3-Max"],
    ["Qwen", "Qwen3-235B-A22B"],
    ["Mistral AI", "Mistral Large 2"],
    ["Moonshot", "Kimi K2"],
    ["Z.ai (Zhipu AI)", "GLM-4.5"],
  ])("%s %s is a flagship", (org, name) => expect(f(org, name)).toBe(true));

  it.each([
    ["OpenAI", "GPT-5.4 Mini"],
    ["OpenAI", "gpt-oss-120b"],
    ["Anthropic", "Claude Haiku 4.5"],
    ["Google DeepMind", "Gemini 3.5 Flash"],
    ["Google DeepMind", "Gemma 4 31B IT"],
    ["Meta AI", "Llama 3.2 3B"],
    ["Alibaba", "Qwen3-32B"],
    ["Alibaba", "Qwen3-VL-235B-A22B"],
    ["Qwen", "Qwen4"],
    ["xAI", "Grok 4 Fast"],
    ["DeepSeek", "DeepSeek-R1-Distill-Llama-70B"],
    ["Mistral AI", "Mistral Small 3"],
    ["Stability AI", "Stable Diffusion 3"],
  ])("%s %s is not", (org, name) => expect(f(org, name)).toBe(false));

  it("lets notability lift a large but not small size of a line", () => {
    expect(f("Meta AI", "Llama 3.1-70B")).toBe(false);
    expect(f("Meta AI", "Llama 3.1-70B", true)).toBe(true);
    expect(f("Meta AI", "Llama 2-7B", true)).toBe(false);
  });

  it("never marks a fine-tune of another lab's model", () => {
    expect(f("Meta AI", "Llama 3.1-405B", true, "Mistral Large 2")).toBe(false);
  });

  it("reads the largest stated size", () => {
    expect(statedParams("Qwen3-235B-A22B")).toBe(235e9);
    expect(statedParams("Qwen3.8-2.4T-A95B")).toBe(2.4e12);
    expect(statedParams("Llama 3.2 11B")).toBe(11e9);
    expect(statedParams("GPT-4")).toBeNull();
  });
});

describe("modelIdentity", () => {
  it("keeps a plus model apart from its base and equal to its catalog slug", () => {
    expect(modelIdentity("Cohere", "Command A+")).not.toBe(
      modelIdentity("Cohere", "Command A")
    );
    expect(modelIdentity("Cohere", "Command A+")).toBe(
      modelIdentity("cohere", "command-a-plus")
    );
  });

  it("is one id for the same model named by Epoch and by Hugging Face", () => {
    expect(modelIdentity("Meta AI", "Llama 3.1-405B")).toBe(
      modelIdentity("meta-llama", "Llama-3.1-405B")
    );
    expect(modelIdentity("Alibaba", "Qwen4-35B-A3B")).toBe(
      modelIdentity("Qwen", "Qwen4-35B-A3B")
    );
    expect(modelIdentity("OpenAI", "GPT-4")).not.toBe(
      modelIdentity("Anthropic", "GPT-4")
    );
    expect(modelIdentity("OpenAI", "GPT-6.3 Astra (High)")).toBe(
      modelIdentity("OpenAI", "GPT-6.3 Astra")
    );
    expect(modelIdentity("DeepSeek", "DeepSeek V4.1 Flash 1214")).toBe(
      modelIdentity("deepseek-ai", "DeepSeek-V4.1-Flash-1214")
    );
  });
});

describe("hfReleaseFacts upstream", () => {
  const at = { createdAt: "2026-12-01T00:00:00Z" };
  it("records another organization's base model and not the lab's own", () => {
    expect(
      hfReleaseFacts({ id: "LumineResearch/Lumine2", ...at }, [
        "base_model:finetune:Qwen/Qwen3.5-9B",
      ])?.baseModel
    ).toBe("Qwen/Qwen3.5-9B");
    expect(
      hfReleaseFacts({ id: "Qwen/Qwen4-8B-Instruct", ...at }, [
        "base_model:finetune:Qwen/Qwen4-8B",
      ])?.baseModel
    ).toBeNull();
  });
});

const migration = (name: string) =>
  readFileSync(new URL(`../../migrations/${name}`, import.meta.url), "utf8");

/** D1's surface over an in-memory SQLite with the model_releases migrations. */
function d1() {
  const raw = new DatabaseSync(":memory:");
  for (const name of [
    "0090_model_releases.sql",
    "0099_model_release_benchmarks.sql",
    "0101_model_release_history.sql",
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

describe("migration 0101", () => {
  it("keeps every stored release when it rebuilds the table", () => {
    const raw = new DatabaseSync(":memory:");
    raw.exec(migration("0090_model_releases.sql"));
    raw.exec(migration("0099_model_release_benchmarks.sql"));
    raw.exec(
      "INSERT INTO model_releases (key, name, family, org, released_at, weights_url, first_seen_at, updated_at, benchmarks) VALUES ('hf:a/b', 'b', 'b', 'a', 1, 'https://huggingface.co/a/b', 1, 2, '[]')"
    );
    raw.exec(migration("0101_model_release_history.sql"));
    expect(
      raw
        .prepare(
          "SELECT key, benchmarks, flagship, notable, base_model FROM model_releases"
        )
        .all()
    ).toEqual([
      {
        key: "hf:a/b",
        benchmarks: "[]",
        flagship: 0,
        notable: 0,
        base_model: null,
      },
    ]);
    expect(() =>
      raw.exec(
        "INSERT INTO model_releases (key, name, family, org, released_at, first_seen_at, updated_at) VALUES ('epoch:x/y', 'y', 'y', 'x', 1, 1, 1)"
      )
    ).toThrow(/CHECK/);
  });
});

describe("writeModelHistory", () => {
  const NOW = 1_800_000_000;
  const history = epochReleaseFacts(
    csvRecords(
      csv(
        "Llama 3.1-405B,Meta AI,2024-07-23,Language,Open weights (restricted use),x,True,,https://ai.meta.com/blog/llama-3-1/,405000000000",
        'Claude 3 Opus,Anthropic,2024-03-04,"Language,Vision",API access,x,True,,https://www.anthropic.com/news/claude-3-family,'
      )
    ),
    "2020-01-01"
  );

  it("folds a history model into the stored listing of the same lab and name, and a rerun changes nothing", async () => {
    const { raw, db } = d1();
    const listing = hfReleaseFacts(
      { id: "meta-llama/Llama-3.1-405B", createdAt: "2024-07-16T00:00:00Z" },
      []
    );
    if (!listing) throw new Error("listing");
    await writeModelReleases(db, [listing], NOW);

    const first = await writeModelHistory(db, history, NOW);
    expect(first).toEqual({ received: 2, inserted: 1, merged: 1 });
    const read = () =>
      raw
        .prepare(
          "SELECT key, released_at, source_url, notable, flagship, weights_url FROM model_releases ORDER BY key"
        )
        .all();
    const after = read();
    expect(after).toEqual([
      expect.objectContaining({
        key: "epoch:anthropic/claude3opus",
        notable: 1,
        flagship: 1,
      }),
      expect.objectContaining({
        key: "hf:meta-llama/llama-3.1-405b",
        notable: 1,
        flagship: 1,
        source_url: "https://ai.meta.com/blog/llama-3-1/",
        weights_url: "https://huggingface.co/meta-llama/Llama-3.1-405B",
      }),
    ]);

    await writeModelHistory(db, history, NOW);
    expect(read()).toEqual(after);
  });

  it("does not lower a flagship when a listing without notability upserts the row", async () => {
    const { raw, db } = d1();
    await writeModelHistory(db, history, NOW);
    const listing = hfReleaseFacts(
      { id: "meta-llama/Llama-3.1-405B", createdAt: "2024-07-16T00:00:00Z" },
      []
    );
    if (!listing) throw new Error("listing");
    await writeModelReleases(
      db,
      [{ ...listing, key: "epoch:meta/llama31405b" }],
      NOW
    );
    expect(
      raw
        .prepare(
          "SELECT flagship FROM model_releases WHERE key = 'epoch:meta/llama31405b'"
        )
        .get()
    ).toEqual({ flagship: 1 });
  });

  it("reclassifies stored rows page by page and is idempotent", async () => {
    const { raw, db } = d1();
    await writeModelHistory(db, history, NOW);
    raw.exec("UPDATE model_releases SET flagship = 0");
    const first = await reclassifyModelReleases(db, "", 1);
    expect(first).toEqual({
      scanned: 1,
      changed: 1,
      next: "epoch:anthropic/claude3opus",
    });
    const second = await reclassifyModelReleases(db, first.next ?? "", 1);
    expect(second.changed).toBe(1);
    const again = await reclassifyModelReleases(db, "", 10);
    expect(again).toEqual({ scanned: 2, changed: 0, next: null });
  });
});

describe("parseHistoryFact", () => {
  const NOW = 1_800_000_000;
  it("takes a well-formed fact and rejects one with no link or a bad key", () => {
    const [fact] = epochReleaseFacts(
      csvRecords(
        csv(
          "GPT-4,OpenAI,2023-03-15,Language,API access,x,,,https://openai.com/gpt-4,"
        )
      ),
      "2020-01-01"
    );
    expect(parseHistoryFact(JSON.parse(JSON.stringify(fact)), NOW)).toEqual(
      fact
    );
    expect(parseHistoryFact({ ...fact, sourceUrl: null }, NOW)).toBeNull();
    expect(parseHistoryFact({ ...fact, key: "other:x" }, NOW)).toBeNull();
    expect(
      parseHistoryFact({ ...fact, releasedAt: NOW + 10 * 86400 }, NOW)
    ).toBeNull();
  });
});

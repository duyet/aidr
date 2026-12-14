import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  anyRouterMatcher,
  anyRouterUrl,
  catalogIdOf,
  fetchAnyRouterCatalog,
  resolveAnyRouter,
} from "../model-releases/anyrouter.js";

const migration = (name: string) =>
  readFileSync(new URL(`../../migrations/${name}`, import.meta.url), "utf8");

const catalog = (ids: string[], status = 200) =>
  (async () =>
    new Response(JSON.stringify({ data: ids.map((id) => ({ id })) }), {
      status,
    })) as never;

function d1() {
  const raw = new DatabaseSync(":memory:");
  for (const name of [
    "0090_model_releases.sql",
    "0099_model_release_benchmarks.sql",
    "0101_model_release_history.sql",
    "0102_model_anyrouter.sql",
    "0103_model_announcement.sql",
  ])
    raw.exec(migration(name));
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
  const model = (key: string, apiUrl: string | null) =>
    raw
      .prepare(
        `INSERT INTO model_releases (key, name, family, org, released_at, weights_url, api_url, first_seen_at, updated_at)
         VALUES (?, ?, ?, 'Lab', 1, ?, ?, 0, 0)`
      )
      .run(key, key, key, apiUrl ? null : "https://huggingface.co/x/y", apiUrl);
  const stored = () =>
    raw
      .prepare("SELECT key, anyrouter_id FROM model_releases ORDER BY key")
      .all();
  return { raw, db, model, stored };
}

describe("anyRouterMatcher", () => {
  const match = anyRouterMatcher(["openai/gpt-6.3-astra", "Acme/Mixed-Case"]);

  it("matches the id exactly, then in lowercase, and never loosely", () => {
    expect(match("openai/gpt-6.3-astra")).toBe("openai/gpt-6.3-astra");
    expect(match("acme/mixed-case")).toBe("Acme/Mixed-Case");
    expect(match("openai/gpt-6.3")).toBeNull();
    expect(match("gpt-6.3-astra")).toBeNull();
    expect(match(null)).toBeNull();
  });
});

describe("catalogIdOf", () => {
  it("reads the id from an openrouter key, the OpenRouter page, or an hf or epoch key", () => {
    expect(catalogIdOf({ key: "openrouter:a/b", api_url: null })).toBe("a/b");
    expect(
      catalogIdOf({
        key: "hf:qwen/qwen4",
        api_url: "https://openrouter.ai/qwen/qwen4-35b-a3b",
      })
    ).toBe("qwen/qwen4-35b-a3b");
    expect(catalogIdOf({ key: "hf:x/y", api_url: null })).toBe("x/y");
    expect(
      catalogIdOf({
        key: "epoch:google/gemini4neon",
        api_url: "https://x.test/a",
      })
    ).toBe("google/gemini4neon");
    expect(catalogIdOf({ key: "epoch:noslash", api_url: null })).toBeNull();
  });
});

describe("anyRouterMatcher on Epoch AI's squashed ids", () => {
  const match = anyRouterMatcher([
    "google/gemini-4-neon",
    "qwen/qwen4-max",
    "z-ai/glm-5.4",
    "twin/model-1",
    "twin/model1",
  ]);

  it("links a squashed id to the one catalog id it spells", () => {
    expect(match("google/gemini4neon")).toBe("google/gemini-4-neon");
    expect(match("qwen/qwen4max")).toBe("qwen/qwen4-max");
    expect(match("zai/glm54")).toBe("z-ai/glm-5.4");
  });

  it("gives no link when two catalog ids squash alike, or the org or name differs", () => {
    expect(match("twin/model1")).toBe("twin/model1");
    expect(match("twin/model-1")).toBe("twin/model-1");
    expect(match("twin/MODEL_1")).toBeNull();
    expect(match("openai/gemini4neon")).toBeNull();
    expect(match("google/gemini4")).toBeNull();
  });
});

describe("anyRouterUrl", () => {
  it("builds the model page and gives none for no id", () => {
    expect(anyRouterUrl("openai/gpt-6.3-astra")).toBe(
      "https://anyrouter.dev/model/openai/gpt-6.3-astra"
    );
    expect(anyRouterUrl(null)).toBeNull();
  });
});

describe("fetchAnyRouterCatalog", () => {
  it("reads the entries and throws on a failure or an empty list", async () => {
    expect(
      (await fetchAnyRouterCatalog(catalog(["a/b", "c/d"]))).map((m) => m.id)
    ).toEqual(["a/b", "c/d"]);
    await expect(fetchAnyRouterCatalog(catalog([], 503))).rejects.toThrow(
      "503"
    );
    await expect(fetchAnyRouterCatalog(catalog([]))).rejects.toThrow(
      "no model"
    );
  });
});

describe("resolveAnyRouter", () => {
  it("stores the matched id on OpenRouter-listed models, open ones included, and writes nothing on a rerun", async () => {
    const { db, model, stored } = d1();
    model(
      "openrouter:openai/gpt-6.3-astra",
      "https://openrouter.ai/openai/gpt-6.3-astra"
    );
    model("openrouter:acme/unlisted", "https://openrouter.ai/acme/unlisted");
    model("hf:qwen/qwen4", "https://openrouter.ai/qwen/qwen4-35b-a3b");
    model("hf:solo/model", null);
    const fetcher = catalog(["openai/gpt-6.3-astra", "qwen/qwen4-35b-a3b"]);

    expect(await resolveAnyRouter(db, fetcher)).toBe(2);
    expect(stored()).toEqual([
      { key: "hf:qwen/qwen4", anyrouter_id: "qwen/qwen4-35b-a3b" },
      { key: "hf:solo/model", anyrouter_id: null },
      { key: "openrouter:acme/unlisted", anyrouter_id: null },
      {
        key: "openrouter:openai/gpt-6.3-astra",
        anyrouter_id: "openai/gpt-6.3-astra",
      },
    ]);
    expect(await resolveAnyRouter(db, fetcher)).toBe(0);
  });

  it("clears a model AnyRouter no longer lists, and keeps everything when the catalog cannot be read", async () => {
    const { db, model, stored } = d1();
    model("openrouter:a/b", "https://openrouter.ai/a/b");
    await resolveAnyRouter(db, catalog(["a/b"]));
    expect(await resolveAnyRouter(db, catalog([], 503))).toBe(0);
    expect(await resolveAnyRouter(db, catalog([]))).toBe(0);
    expect(stored()).toEqual([{ key: "openrouter:a/b", anyrouter_id: "a/b" }]);
    expect(await resolveAnyRouter(db, catalog(["c/d"]))).toBe(1);
    expect(stored()).toEqual([{ key: "openrouter:a/b", anyrouter_id: null }]);
  });

  it("does not fetch when no stored model is listed on OpenRouter", async () => {
    const { db, model } = d1();
    model("hf:solo/model", null);
    const fetcher = (async () => {
      throw new Error("should not fetch");
    }) as never;
    expect(await resolveAnyRouter(db, fetcher)).toBe(0);
  });
});

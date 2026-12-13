import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MODEL_HISTORY_CREDIT } from "../../worker/model-releases/epoch";
import {
  formatContext,
  formatParams,
  getModelReleases,
  groupModelReleases,
  MODEL_RELEASES_PAGE_ROW_LIMIT,
  MODEL_RELEASES_SQL,
  type ModelRelease,
  type ModelReleaseRow,
  type ModelReleasesResponse,
  modelNamePattern,
  pageByDay,
  storyNamesModel,
} from "./model-releases";
import { buildModelsRssXml, MODELS_RSS_ITEM_LIMIT } from "./model-releases-rss";
import { RSS_MAX_BYTES } from "./rss";

const migration = (name: string) =>
  readFileSync(new URL(`../../migrations/${name}`, import.meta.url), "utf8");

const NOW_SEC = Date.parse("2026-12-11T09:00:00Z") / 1000;
const HOUR = 3600;

function database() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(migration("0001_init.sql"));
  raw.exec(migration("0005_duplicate_of.sql"));
  raw.exec(
    "ALTER TABLE items ADD COLUMN source_lang TEXT NOT NULL DEFAULT 'en'"
  );
  raw.exec(migration("0090_model_releases.sql"));
  raw.exec(migration("0099_model_release_benchmarks.sql"));
  raw.exec(migration("0100_hf_org_avatars.sql"));
  raw.exec(migration("0101_model_release_history.sql"));
  raw.exec(migration("0102_model_anyrouter.sql"));
  const statement = (sql: string, args: never[] = []) => ({
    bind: (...next: never[]) => statement(sql, next),
    all: async () => ({ results: raw.prepare(sql).all(...args) }),
  });
  const db = { prepare: (sql: string) => statement(sql) } as never;
  return { raw, db };
}

function release(
  raw: DatabaseSync,
  key: string,
  over: Partial<Record<string, unknown>> = {}
) {
  const row = {
    name: key,
    family: key,
    org: "Lab",
    released_at: NOW_SEC - HOUR,
    weights_url: null,
    api_url: `https://openrouter.ai/${key}`,
    ...over,
  };
  raw
    .prepare(
      `INSERT INTO model_releases (key, name, family, org, released_at, weights_url, api_url, first_seen_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)`
    )
    .run(
      key,
      row.name as string,
      row.family as string,
      row.org as string,
      row.released_at as number,
      row.weights_url as string | null,
      row.api_url as string | null
    );
}

function item(
  raw: DatabaseSync,
  id: string,
  url: string,
  over: {
    status?: string;
    duplicate_of?: string;
    importance?: number;
    title?: string;
  } = {}
) {
  raw
    .prepare(
      `INSERT INTO items (id, source_id, url, title, published_at, fetched_at, status, duplicate_of, llm_importance)
       VALUES (?, 's', ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      url,
      over.title ?? id,
      NOW_SEC - HOUR,
      NOW_SEC,
      over.status ?? "published",
      over.duplicate_of ?? null,
      over.importance ?? null
    );
}

describe("getModelReleases", () => {
  it("gives each release the logo of its organization: a curated mark, else the stored avatar, else null", async () => {
    const { raw, db } = database();
    const HF = "https://huggingface.co";
    release(raw, "hf:qwen/qwen4", {
      family: "Qwen4",
      org: "Qwen",
      weights_url: `${HF}/Qwen/Qwen4`,
    });
    release(raw, "hf:lumineresearch/lumine2", {
      family: "Lumine2",
      org: "LumineResearch",
      weights_url: `${HF}/LumineResearch/Lumine2`,
    });
    release(raw, "hf:quillworks/q1", {
      family: "Q1",
      org: "quillworks",
      weights_url: `${HF}/quillworks/q1`,
    });
    release(raw, "openrouter:z-ai/glm-9", { family: "glm-9", org: "Z.AI" });
    const avatar =
      "https://cdn-avatars.huggingface.co/v1/production/uploads/64351475901c5734bcb64248/UmPqGILWlZFMdSBIEBjVi.png";
    const store = raw.prepare(
      "INSERT INTO hf_org_avatars (org, avatar_url, checked_at) VALUES (?, ?, 0)"
    );
    store.run("lumineresearch", avatar);
    store.run("quillworks", null);
    // A stored avatar never beats a curated mark, and a foreign host is dropped.
    store.run("qwen", "https://cdn-avatars.huggingface.co/other.png");

    const body = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    const logoOf = (org: string) =>
      body.releases.find((r) => r.org === org)?.logo;
    expect(logoOf("Qwen")).toBe(
      "https://aidr.today/media/providers/qwen-v1.png"
    );
    expect(logoOf("Z.AI")).toBe(
      "https://aidr.today/media/providers/zai-v1.png"
    );
    expect(logoOf("LumineResearch")).toBe(avatar);
    expect(logoOf("quillworks")).toBeNull();
  });

  it("links a release to the story its item was merged into, not to the merged item", async () => {
    const { raw, db } = database();
    const hf = "https://huggingface.co/Qwen/Qwen4-35B-A3B";
    release(raw, "hf:qwen/qwen4-35b-a3b", {
      name: "Qwen4-35B-A3B",
      family: "Qwen4",
      org: "Qwen",
      weights_url: hf,
    });
    item(raw, "c".repeat(64), "https://qwen.ai/blog/qwen4", {
      importance: 8,
      title: "Alibaba releases Qwen4",
    });
    item(raw, "e".repeat(64), hf, {
      status: "merged",
      duplicate_of: "c".repeat(64),
      importance: 6,
    });
    raw
      .prepare(
        "INSERT INTO translations (item_id, lang, title) VALUES (?, 'vi', ?)"
      )
      .run("c".repeat(64), "Alibaba ra mắt Qwen4");

    const en = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    expect(en.releases).toHaveLength(1);
    expect(en.releases[0]).toMatchObject({
      family: "Qwen4",
      kind: "open-weight",
      importance: 8,
      stories: [
        {
          id: "c".repeat(64),
          title: "Alibaba releases Qwen4",
          path: "/cccccccc?lang=en",
        },
      ],
    });
    const vi = await getModelReleases(db, {
      lang: "vi",
      nowMs: NOW_SEC * 1000,
    });
    expect(vi.releases[0].stories[0]).toMatchObject({
      title: "Alibaba ra mắt Qwen4",
      title_lang: "vi",
    });
  });

  it("shows a release whose item was rejected, with no story and no importance", async () => {
    const { raw, db } = database();
    release(raw, "openrouter:lab/x");
    item(raw, "d".repeat(64), "https://openrouter.ai/openrouter:lab/x", {
      status: "rejected",
      importance: 9,
    });
    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    expect(releases[0]).toMatchObject({
      kind: "api",
      importance: null,
      stories: [],
    });
  });

  it("drops a story the model's item was wrongly merged into, with its importance", async () => {
    const { raw, db } = database();
    const hf = "https://huggingface.co/google/medgemma-2-E4B-it";
    release(raw, "hf:google/medgemma-2-e4b-it", {
      name: "medgemma-2-E4B-it",
      family: "medgemma-2",
      org: "google",
      weights_url: hf,
    });
    item(raw, "q".repeat(64), "https://huggingface.co/OpenUncensored/x", {
      importance: 7,
      title:
        "Qwen4-35B-A3B-Uncensored by OpenUncensored is trending on Hugging Face",
    });
    item(raw, "m".repeat(64), hf, {
      status: "merged",
      duplicate_of: "q".repeat(64),
      importance: 4,
    });
    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    expect(releases[0]).toMatchObject({
      family: "medgemma-2",
      importance: 4,
      stories: [],
    });
  });

  it("lists every published story whose headline writes out the model, after the listing's own story", async () => {
    const { raw, db } = database();
    const hf = "https://huggingface.co/Qwen/Qwen4-35B-A3B";
    release(raw, "hf:qwen/qwen4-35b-a3b", {
      name: "Qwen4-35B-A3B",
      family: "Qwen4",
      org: "Qwen",
      weights_url: hf,
    });
    item(raw, "a".repeat(64), hf, { importance: 5, title: "Qwen4 by Qwen" });
    item(raw, "b".repeat(64), "https://x.test/bench", {
      importance: 9,
      title: "Qwen 4 tops the coding benchmarks",
    });
    item(raw, "c".repeat(64), "https://x.test/next", {
      title: "Qwen 4.5 is coming, Alibaba says",
    });
    item(raw, "d".repeat(64), "https://x.test/org", {
      title: "Qwen opens a lab in Hanoi",
    });
    item(raw, "f".repeat(64), "https://x.test/draft", {
      status: "rejected",
      title: "Qwen4 rumor roundup",
    });
    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    expect(releases[0].stories.map((s) => s.id)).toEqual([
      "a".repeat(64),
      "b".repeat(64),
    ]);
    // A story found by its headline adds no importance: the order of releases does not move.
    expect(releases[0].importance).toBe(5);
  });

  it("returns the results a model's card states, and none for a model without any", async () => {
    const { raw, db } = database();
    release(raw, "lab/with");
    release(raw, "lab/without");
    release(raw, "lab/broken");
    raw.prepare("UPDATE model_releases SET benchmarks = ? WHERE key = ?").run(
      JSON.stringify([
        { dataset: "SWE-bench Verified", metric: "Resolved", value: 71.2 },
        { dataset: "MMLU", metric: "acc" },
      ]),
      "lab/with"
    );
    raw
      .prepare(
        "UPDATE model_releases SET benchmarks = 'not json' WHERE key = ?"
      )
      .run("lab/broken");
    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    const of = (key: string) =>
      releases.flatMap((r) => r.models).find((m) => m.key === key)?.benchmarks;
    expect(of("lab/with")).toEqual([
      { dataset: "SWE-bench Verified", metric: "Resolved", value: 71.2 },
    ]);
    expect(of("lab/without")).toEqual([]);
    expect(of("lab/broken")).toEqual([]);
  });

  it("keeps rows outside the window out", async () => {
    const { raw, db } = database();
    release(raw, "old", { released_at: NOW_SEC - 20 * 24 * HOUR });
    release(raw, "new");
    const { releases } = await getModelReleases(db, {
      lang: "en",
      days: 14,
      nowMs: NOW_SEC * 1000,
    });
    expect(releases.map((r) => r.family)).toEqual(["new"]);
  });

  it("finds each evidence item through the url index, not a scan", () => {
    const { raw } = database();
    const plan = (
      raw.prepare(`EXPLAIN QUERY PLAN ${MODEL_RELEASES_SQL}`).all(0, 1, 10) as {
        detail: string;
      }[]
    ).map((r) => r.detail);
    expect(plan.join("\n")).toMatch(
      /SEARCH e USING INDEX sqlite_autoindex_items/
    );
    expect(plan.join("\n")).toMatch(
      /model_releases USING INDEX idx_model_releases_released/
    );
  });
});

function row(over: Partial<ModelReleaseRow>): ModelReleaseRow {
  return {
    key: "k",
    name: "k",
    family: "k",
    org: "Lab",
    org_avatar_url: null,
    released_at: NOW_SEC,
    weights_url: null,
    api_url: "https://openrouter.ai/k",
    license: null,
    params: null,
    context_tokens: null,
    price_in_per_m: null,
    price_out_per_m: null,
    task: null,
    benchmarks: null,
    source_url: null,
    anyrouter_id: null,
    open_weights: null,
    base_model: null,
    flagship: 0,
    item_importance: null,
    story_id: null,
    story_title: null,
    story_title_vi: null,
    story_source_lang: null,
    story_published_at: null,
    story_importance: null,
    ...over,
  };
}

describe("groupModelReleases", () => {
  it("folds one family's sizes from one day into one release", () => {
    const releases = groupModelReleases(
      [
        row({
          key: "a",
          name: "Qwen4-35B-A3B",
          family: "Qwen4",
          org: "Qwen",
          weights_url: "w",
        }),
        row({
          key: "b",
          name: "Qwen4-8B",
          family: "Qwen4",
          org: "Qwen",
          released_at: NOW_SEC - 60,
        }),
      ],
      "en"
    );
    expect(releases).toHaveLength(1);
    expect(releases[0].models.map((m) => m.name)).toEqual([
      "Qwen4-8B",
      "Qwen4-35B-A3B",
    ]);
    expect(releases[0].kind).toBe("open-weight");
  });

  it("orders newest day first, then importance, then time", () => {
    const yesterday = NOW_SEC - 30 * HOUR;
    const releases = groupModelReleases(
      [
        row({ key: "quiet", family: "quiet", released_at: NOW_SEC }),
        row({
          key: "big",
          family: "big",
          released_at: NOW_SEC - HOUR,
          story_id: "s",
          story_title: "Lab ships big",
          story_importance: 9,
        }),
        row({
          key: "old",
          family: "old",
          released_at: yesterday,
          item_importance: 10,
        }),
      ],
      "en"
    );
    expect(releases.map((r) => r.family)).toEqual(["big", "quiet", "old"]);
  });
});

describe("storyNamesModel", () => {
  const medgemma = {
    name: "medgemma-2-E4B-it",
    family: "medgemma-2",
    org: "google",
    story_title_vi: null,
  };
  it("rejects a headline that shares only generic words or numbers", () => {
    for (const story_title of [
      "Qwen4-35B-A3B-Uncensored by OpenUncensored is trending on Hugging Face",
      "Uncensored model trending with 2 million downloads",
      "MedGemma launches", // the family is medgemma-2, not every MedGemma
      "Gemma 2 gets a medical mode",
    ]) {
      expect(storyNamesModel({ ...medgemma, story_title })).toBe(false);
    }
  });
  it("accepts the family, the model name or the org as whole words", () => {
    for (const story_title of [
      "medgemma-2-E4B-it by google is trending on Hugging Face",
      "MedGemma 2 reads chest X-rays",
      "Google ships a medical model",
    ]) {
      expect(storyNamesModel({ ...medgemma, story_title })).toBe(true);
    }
    expect(
      storyNamesModel({
        name: "Qwen4-35B-A3B",
        family: "Qwen4",
        org: "Qwen",
        story_title: "Welcome Qwen 4: on-device intelligence",
        story_title_vi: null,
      })
    ).toBe(true);
  });
  it("does not match an org or family inside a longer word", () => {
    expect(
      storyNamesModel({
        name: "Phi-5",
        family: "Phi-5",
        org: "Lab",
        story_title: "Philosophy of Phi-50 and Labrador datasets",
        story_title_vi: null,
      })
    ).toBe(false);
  });
  it("reads the Vietnamese headline too", () => {
    expect(
      storyNamesModel({
        ...medgemma,
        story_title: "Hospital AI roundup",
        story_title_vi: "MedGemma-2 đọc phim X-quang",
      })
    ).toBe(true);
  });
});

describe("modelNamePattern", () => {
  const names = (model: string, title: string) =>
    modelNamePattern(model)?.test(title) ?? false;

  it("finds a name however its parts are joined", () => {
    expect(names("Qwen4", "Alibaba releases Qwen 4")).toBe(true);
    expect(names("Qwen4", "qwen-4 lands on Hugging Face")).toBe(true);
    expect(names("GPT-6.3 Astra", "OpenAI ships GPT‑6.3 Astra")).toBe(true);
    expect(names("Qwen4", "Qwen4-35B-A3B runs on a laptop")).toBe(true);
  });

  it("does not take another version or a longer name for it", () => {
    expect(names("Qwen4", "Qwen 4.5 is coming")).toBe(false);
    expect(names("Qwen4", "Qwen4o is coming")).toBe(false);
    expect(names("GPT-6.3 Astra", "GPT-6.2 Astra maps proteins")).toBe(false);
    expect(names("Fern-3", "Inferno-3 ships")).toBe(false);
  });

  it("never searches for a plain word or a bare number", () => {
    expect(modelNamePattern("Flash")).toBeNull();
    expect(modelNamePattern("2026")).toBeNull();
    expect(modelNamePattern("")).toBeNull();
  });
});

describe("formatting", () => {
  it.each([
    [56823261843, "57B"],
    [7615616512, "7.6B"],
    [494032768, "494M"],
  ])("params %d is %s", (n, text) => expect(formatParams(n)).toBe(text));
  it.each([
    [1048576, "1M"],
    [131072, "128K"],
    [200000, "200K"],
  ])("context %d is %s", (n, text) => expect(formatContext(n)).toBe(text));
});

describe("buildModelsRssXml", () => {
  const feed = (n: number, name = "M"): ModelReleasesResponse => ({
    lang: "en",
    days: 14,
    before: null,
    filter: "all",
    next_before: null,
    credit: MODEL_HISTORY_CREDIT,
    releases: groupModelReleases(
      Array.from({ length: n }, (_, i) =>
        row({
          key: `k${i}`,
          name: `${name}${i}`,
          family: `${name}${i}`,
          license: "x".repeat(400),
        })
      ),
      "en"
    ),
  });

  it("escapes names and links to the model page when no story covers it", () => {
    const xml = buildModelsRssXml(feed(1, "A&B<"), "en", NOW_SEC * 1000);
    expect(xml).toContain("<title>A&amp;B&lt;0 by Lab: 1 model, API</title>");
    expect(xml).toContain("<link>https://openrouter.ai/k</link>");
    expect(xml).toContain('<guid isPermaLink="false">aidr-model-release:');
  });

  it("stays inside the item and byte caps", () => {
    const xml = buildModelsRssXml(
      feed(MODELS_RSS_ITEM_LIMIT + 50),
      "en",
      NOW_SEC * 1000
    );
    expect(new TextEncoder().encode(xml).length).toBeLessThanOrEqual(
      RSS_MAX_BYTES
    );
    expect(xml.match(/<item>/g)?.length ?? 0).toBeLessThanOrEqual(
      MODELS_RSS_ITEM_LIMIT
    );
    expect(xml.endsWith("</channel>\n</rss>\n")).toBe(true);
  });
});

const DAY = 86400;

function history(
  raw: DatabaseSync,
  perDay: number[],
  over: (i: number) => Partial<Record<string, unknown>> = () => ({})
) {
  let i = 0;
  perDay.forEach((count, day) => {
    for (let n = 0; n < count; n++, i++) {
      release(raw, `m${day}-${n}`, {
        released_at: NOW_SEC - day * DAY - n - 1,
        ...over(i),
      });
    }
  });
}

function flag(raw: DatabaseSync, key: string, set: string) {
  raw.prepare(`UPDATE model_releases SET ${set} WHERE key = ?`).run(key);
}

describe("getModelReleases history pages", () => {
  const page = (db: never, opts: Record<string, unknown> = {}) =>
    getModelReleases(db, { lang: "en", nowMs: NOW_SEC * 1000, ...opts });

  it("ends a page on a whole day and the next page starts the day after it", async () => {
    const { raw, db } = database();
    history(raw, [3, 3, 3, 3]);
    const first = await page(db, { limit: 5 });
    // Two whole days (6 releases): a page never stops inside a day.
    expect(first.releases).toHaveLength(6);
    expect(new Set(first.releases.map((r) => r.date)).size).toBe(2);
    expect(first.days).toBeNull();
    expect(first.next_before).toBe(first.releases.at(-1)?.date);
    const second = await page(db, { limit: 5, before: first.next_before });
    expect(second.releases).toHaveLength(6);
    expect(
      second.releases.some((r) => first.releases.some((f) => f.id === r.id))
    ).toBe(false);
    expect(second.next_before).toBeNull();
  });

  it("says there is no more history on the page that reaches the oldest release", async () => {
    const { raw, db } = database();
    history(raw, [2, 1]);
    const only = await page(db);
    expect(only.releases).toHaveLength(3);
    expect(only.next_before).toBeNull();
    expect(only.credit.name).toBe("Epoch AI");
  });

  it("filters in SQL, so a flagship page is full even when the newest days hold none", async () => {
    const { raw, db } = database();
    history(raw, [5, 5, 5, 1, 1]);
    flag(raw, "m3-0", "flagship = 1");
    flag(raw, "m4-0", "flagship = 1");
    const first = await page(db, { filter: "flagship", limit: 1 });
    expect(first.filter).toBe("flagship");
    expect(first.releases.map((r) => r.family)).toEqual(["m3-0"]);
    expect(first.releases[0].flagship).toBe(true);
    expect(first.next_before).not.toBeNull();
    const second = await page(db, {
      filter: "flagship",
      limit: 1,
      before: first.next_before,
    });
    expect(second.releases.map((r) => r.family)).toEqual(["m4-0"]);
    expect(second.next_before).toBeNull();
  });

  it("leaves fine-tunes of another lab's model out of the upstream filter", async () => {
    const { raw, db } = database();
    history(raw, [2]);
    flag(raw, "m0-1", "base_model = 'Qwen/Qwen4-8B'");
    const all = await page(db);
    expect(all.releases.find((r) => r.family === "m0-1")?.upstream).toBe(false);
    const upstream = await page(db, { filter: "upstream" });
    expect(upstream.releases.map((r) => r.family)).toEqual(["m0-0"]);
    expect(upstream.releases[0].upstream).toBe(true);
  });

  it("keeps a day with more models than one read on a page of its own and moves on", async () => {
    const { raw, db } = database();
    history(raw, [MODEL_RELEASES_PAGE_ROW_LIMIT + 5, 2]);
    const first = await page(db);
    expect(new Set(first.releases.map((r) => r.date)).size).toBe(1);
    expect(first.next_before).toBe(first.releases[0].date);
    const second = await page(db, { before: first.next_before });
    expect(second.releases).toHaveLength(2);
    expect(second.next_before).toBeNull();
  });

  it("shows a history row with only an announcement link as open weights when the source says so", async () => {
    const { raw, db } = database();
    raw
      .prepare(
        `INSERT INTO model_releases (key, name, family, org, released_at, source_url, open_weights, notable, flagship, first_seen_at, updated_at)
         VALUES ('epoch:meta/llama2', 'Llama 2-70B', 'Llama 2', 'Meta AI', ?, 'https://ai.meta.com/llama', 1, 1, 1, 0, 0)`
      )
      .run(NOW_SEC - 900 * DAY);
    const { releases } = await page(db);
    expect(releases[0]).toMatchObject({ kind: "open-weight", flagship: true });
    expect(releases[0].models[0].source_url).toBe("https://ai.meta.com/llama");
  });

  it("gives a model its AnyRouter page only when AnyRouter lists it", async () => {
    const { raw, db } = database();
    release(raw, "openrouter:openai/gpt-6.3-astra", { family: "GPT-6.3" });
    release(raw, "openrouter:acme/unlisted", { family: "Unlisted" });
    raw
      .prepare(
        "UPDATE model_releases SET anyrouter_id = 'openai/gpt-6.3-astra' WHERE key = 'openrouter:openai/gpt-6.3-astra'"
      )
      .run();
    const { releases } = await page(db);
    const urls = Object.fromEntries(
      releases.flatMap((r) => r.models.map((m) => [m.key, m.anyrouter_url]))
    );
    expect(urls).toEqual({
      "openrouter:openai/gpt-6.3-astra":
        "https://anyrouter.dev/model/openai/gpt-6.3-astra",
      "openrouter:acme/unlisted": null,
    });
  });

  it("keeps the dated window for a request with days, as shipped app builds send", async () => {
    const { raw, db } = database();
    history(raw, [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    const windowed = await page(db, { days: 14 });
    expect(windowed.days).toBe(14);
    expect(windowed.next_before).toBeNull();
    expect(windowed.releases).toHaveLength(1);
  });
});

describe("pageByDay", () => {
  const r = (id: string, date: string) => ({ id, date }) as ModelRelease;
  it("drops the oldest day of a capped read, which may be cut short", () => {
    const out = pageByDay(
      [r("a", "2026-12-03"), r("b", "2026-12-02"), r("c", "2026-12-01")],
      50,
      true
    );
    expect(out.releases.map((x) => x.id)).toEqual(["a", "b"]);
    expect(out.next_before).toBe("2026-12-02");
  });
  it("is empty with no more history when nothing matched", () => {
    expect(pageByDay([], 50, false)).toEqual({
      releases: [],
      next_before: null,
    });
  });
});

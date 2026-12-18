import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MODEL_HISTORY_CREDIT } from "../../worker/model-releases/epoch";
import {
  modelTaskKind,
  TASK_KIND_SQL,
} from "../../worker/model-releases/facts";
import { benchmarkCatalog } from "./model-benchmarks";
import { getModelDetail } from "./model-detail";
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
  matchModelXPost,
  modelNamePattern,
  NO_CRITERIA,
  pageByDay,
  parseModelReleaseCriteria,
  storyNamesModel,
  xPostUrl,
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
  raw.exec(migration("0006_item_content.sql"));
  raw.exec(migration("0090_model_releases.sql"));
  raw.exec(migration("0099_model_release_benchmarks.sql"));
  raw.exec(migration("0100_hf_org_avatars.sql"));
  raw.exec(migration("0101_model_release_history.sql"));
  raw.exec(migration("0102_model_anyrouter.sql"));
  raw.exec(migration("0103_model_announcement.sql"));
  raw.exec(migration("0105_model_benchmarks.sql"));
  raw.exec(migration("0115_model_announcement_image.sql"));
  raw.exec(migration("0116_model_profile.sql"));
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
    image_url?: string;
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
  if (over.image_url)
    raw
      .prepare("UPDATE items SET image_url = ? WHERE id = ?")
      .run(over.image_url, id);
}

describe("getModelReleases", () => {
  it("carries a related story's image_url, null when it has none", async () => {
    const { raw, db } = database();
    release(raw, "openrouter:lab/pic", { family: "Picmodel" });
    item(raw, "e".repeat(64), "https://openrouter.ai/openrouter:lab/pic", {
      title: "Lab ships Picmodel",
      image_url: "https://example.com/pic.jpg",
    });
    release(raw, "openrouter:lab/bare", { family: "Baremodel" });
    item(raw, "f".repeat(64), "https://openrouter.ai/openrouter:lab/bare", {
      title: "Lab ships Baremodel",
    });
    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    const by = (f: string) => releases.find((r) => r.family === f)?.stories[0];
    expect(by("Picmodel")?.image_url).toBe("https://example.com/pic.jpg");
    expect(by("Baremodel")?.image_url).toBeNull();
  });

  it("carries the announcement picture and one X post that names the model", async () => {
    const { raw, db } = database();
    release(raw, "openrouter:openai/gpt-5-4", {
      name: "GPT-5.4",
      family: "GPT-5.4",
      org: "OpenAI",
    });
    raw
      .prepare(
        "UPDATE model_releases SET announcement_url = ?, announcement_image_url = ? WHERE key = ?"
      )
      .run(
        "https://openai.com/index/gpt-5-4/",
        "https://cdn.openai.com/gpt-5-4.png",
        "openrouter:openai/gpt-5-4"
      );
    item(raw, "a".repeat(64), "https://pbs.twimg.com/media/abc.jpg", {
      title: "Introducing GPT-5.4",
    });
    item(
      raw,
      "b".repeat(64),
      "https://twitter.com/OpenAI/status/1234567890123456789?s=20",
      { title: "Introducing GPT-5.4" }
    );
    item(
      raw,
      "c".repeat(64),
      "https://x.com/someone/status/1234567890123456701",
      {
        title: "Unrelated chip news",
      }
    );
    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    const model = releases.find((r) => r.family === "GPT-5.4")?.models[0];
    expect(model?.announcement_url).toBe("https://openai.com/index/gpt-5-4/");
    expect(model?.announcement_image_url).toBe(
      "https://cdn.openai.com/gpt-5-4.png"
    );
    expect(model?.x_post_url).toBe(
      "https://x.com/OpenAI/status/1234567890123456789"
    );
  });

  it("names an older model of the same family that this window does not list", async () => {
    const { raw, db } = database();
    release(raw, "openrouter:lab/new", {
      family: "Fern-3",
      name: "Fern-3",
      released_at: NOW_SEC - HOUR,
    });
    release(raw, "openrouter:lab/old", {
      family: "Fern-3",
      name: "Fern-3 8B",
      released_at: NOW_SEC - 10 * 86400,
    });
    const { releases } = await getModelReleases(db, {
      lang: "en",
      days: 1,
      nowMs: NOW_SEC * 1000,
    });
    expect(releases.map((release) => release.models[0]?.key)).toEqual([
      "openrouter:lab/new",
    ]);
    expect(releases[0]?.models[0]?.related?.map((model) => model.key)).toEqual([
      "openrouter:lab/old",
    ]);
  });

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

  it("returns every source's scores for a model, and the old benchmarks field derived from them", async () => {
    const { raw, db } = database();
    release(raw, "lab/with");
    release(raw, "lab/without");
    const put = raw.prepare(
      "INSERT INTO model_benchmarks (release_id, benchmark, source, value, as_of, url) VALUES (?, ?, ?, ?, ?, ?)"
    );
    put.run("lab/with", "swe_bench_verified", "card", 71.2, "2026-12-01", null);
    put.run(
      "lab/with",
      "gpqa_diamond",
      "epoch",
      80.5,
      "2026-12-02",
      "https://epoch.test/log"
    );
    put.run("lab/with", "gpqa_diamond", "card", 70, "2026-12-01", null);
    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    const of = (key: string) =>
      releases.flatMap((r) => r.models).find((m) => m.key === key);
    expect(
      of("lab/with")?.scores.map((s) => [s.benchmark, s.source, s.value])
    ).toEqual([
      ["gpqa_diamond", "epoch", 80.5],
      ["gpqa_diamond", "card", 70],
      ["swe_bench_verified", "card", 71.2],
    ]);
    expect(of("lab/with")?.benchmarks).toEqual([
      { dataset: "GPQA Diamond", metric: "Epoch AI", value: 80.5 },
      { dataset: "SWE-bench Verified", metric: "Model card", value: 71.2 },
    ]);
    expect(of("lab/without")?.scores).toEqual([]);
    expect(of("lab/without")?.benchmarks).toEqual([]);
  });

  it("groups stored reasoning-level rows into one list entry and keeps the earliest date", async () => {
    const { raw, db } = database();
    const early = NOW_SEC - 26 * HOUR;
    release(raw, "openrouter:openai/gpt-6.3-astra-high", {
      name: "GPT-6.3 Astra (High)",
      family: "GPT-6.3 Astra (High)",
      org: "OpenAI",
      released_at: NOW_SEC,
    });
    release(raw, "openrouter:openai/gpt-6.3-astra-low", {
      name: "GPT-6.3 Astra (Low)",
      family: "GPT-6.3 Astra (Low)",
      org: "OpenAI",
      released_at: early,
    });
    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    expect(releases).toHaveLength(1);
    expect(releases[0]?.family).toBe("GPT-6.3 Astra");
    expect(releases[0]?.released_at).toBe(early);
    expect(releases[0]?.models.map((model) => model.name)).toEqual([
      "GPT-6.3 Astra",
    ]);
  });

  it("lists one model when the bare name, a setting and another spelling are stored", async () => {
    const { raw, db } = database();
    release(raw, "openrouter:openai/gpt-6.3-astra", {
      name: "GPT-6.3 Astra",
      family: "GPT-6.3 Astra",
      org: "OpenAI",
      released_at: NOW_SEC,
    });
    release(raw, "openrouter:openai/gpt-6.3-astra-high", {
      name: "GPT-6.3 Astra (High)",
      family: "GPT-6.3 Astra (High)",
      org: "OpenAI",
      released_at: NOW_SEC - HOUR,
    });
    release(raw, "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214", {
      name: "DeepSeek-V4.1-Flash-1214",
      family: "DeepSeek-V4.1-Flash-1214",
      org: "deepseek-ai",
      released_at: NOW_SEC - 2 * HOUR,
    });
    release(raw, "openrouter:deepseek/deepseek-v4.1", {
      name: "DeepSeek V4.1 Flash 1214 (Max)",
      family: "DeepSeek V4.1 Flash 1214 (Max)",
      org: "DeepSeek",
      released_at: NOW_SEC,
    });
    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    const astraReleases = releases.filter((r) => r.family === "GPT-6.3 Astra");
    expect(astraReleases).toHaveLength(1);
    const astra = astraReleases[0];
    const deepseekReleases = releases.filter(
      (r) => r.org === "deepseek-ai" || r.org === "DeepSeek"
    );
    expect(deepseekReleases).toHaveLength(1);
    const deepseek = deepseekReleases[0];
    expect(astra?.models.map((model) => model.name)).toEqual(["GPT-6.3 Astra"]);
    expect(deepseek?.models.map((model) => model.name)).toEqual([
      "DeepSeek V4.1 Flash 1214",
    ]);
  });

  it("lists one model across reasoning and fallback settings", async () => {
    const { raw, db } = database();
    const names = [
      "Claude Opus 5.5",
      "Claude Opus 5.5 (High, Default Fallback)",
      "Claude Opus 5.5 (Low, Default Fallback)",
      "Claude Opus 5.5 (Non-reasoning)",
    ];
    for (const [i, name] of names.entries()) {
      release(raw, `aa:anthropic/opus-${i}`, {
        name,
        family: name,
        org: "Anthropic",
        released_at: NOW_SEC - i * 24 * HOUR,
      });
    }
    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    expect(releases.map((r) => r.family)).toEqual(["Claude Opus 5.5"]);
    expect(releases[0]?.released_at).toBe(NOW_SEC - 3 * 24 * HOUR);
    expect(releases[0]?.models.map((m) => m.name)).toEqual(["Claude Opus 5.5"]);
  });

  it("merges settings into the bare row: its key and facts, gaps filled, best scores", async () => {
    const { raw, db } = database();
    const row = (key: string, name: string, over: Record<string, unknown>) =>
      release(raw, key, {
        name,
        family: "Nova 9",
        org: "OpenAI",
        ...over,
      });
    // Newest first is the setting row, so read order does not pick the bare one.
    row("aa:openai/nova9max", "Nova 9 (Max)", {
      released_at: NOW_SEC,
      context_tokens: 999,
      price_in_per_m: 3,
    });
    row("aa:openai/nova9", "Nova 9", {
      released_at: NOW_SEC - HOUR,
      context_tokens: 100,
    });
    raw.exec(
      "UPDATE model_releases SET context_tokens = 100 WHERE key = 'aa:openai/nova9'; UPDATE model_releases SET context_tokens = 999, price_in_per_m = 3 WHERE key = 'aa:openai/nova9max'"
    );
    const score = raw.prepare(
      "INSERT INTO model_benchmarks (release_id, benchmark, source, value, as_of) VALUES (?, ?, 'epoch', ?, '2026-12-01')"
    );
    row("aa:openai/other", "Other 1", {
      released_at: NOW_SEC - 30 * 24 * HOUR,
    });
    score.run("aa:openai/other", "gpqa_diamond", 70);
    score.run("aa:openai/nova9", "gpqa_diamond", 60);
    score.run("aa:openai/nova9max", "gpqa_diamond", 80);
    score.run("aa:openai/nova9", "hle", 40);
    score.run("aa:openai/nova9max", "hle", 30);

    const { releases } = await getModelReleases(db, {
      lang: "en",
      nowMs: NOW_SEC * 1000,
    });
    expect(releases[0]?.models).toHaveLength(1);
    const model = releases[0]?.models[0];
    expect(model).toMatchObject({
      key: "aa:openai/nova9",
      name: "Nova 9",
      context_tokens: 100,
      price_in_per_m: 3,
    });
    expect(
      Object.fromEntries(model?.scores.map((s) => [s.benchmark, s.value]) ?? [])
    ).toEqual({ gpqa_diamond: 80, hle: 40 });

    // The folded row's page still opens, on the same entry.
    const detail = await getModelDetail(db, "aa:openai/nova9max", "en");
    expect(detail?.model.key).toBe("aa:openai/nova9");
    expect(
      detail?.peers?.entries.map((e) => [e.model.key, e.value, e.self])
    ).toEqual([
      ["aa:openai/nova9", 80, true],
      ["aa:openai/other", 70, false],
    ]);
  });

  it("lists a model merged across two days once, on the earlier day", async () => {
    const { raw, db } = database();
    release(raw, "hf:lab/deep-v4", {
      name: "Deep-V4",
      family: "Deep-V4",
      released_at: NOW_SEC,
    });
    release(raw, "openrouter:lab/deep-v4", {
      name: "Deep V4",
      family: "Deep V4",
      released_at: NOW_SEC - 26 * HOUR,
    });
    release(raw, "other", { released_at: NOW_SEC - 50 * HOUR });
    const read = (before?: string) =>
      getModelReleases(db, {
        lang: "en",
        limit: 1,
        before,
        nowMs: NOW_SEC * 1000,
      });
    const first = await read();
    const second = await read(first.next_before ?? undefined);
    const listed = [...first.releases, ...second.releases];
    expect(listed.map((r) => [r.models[0]?.name, r.date])).toEqual([
      ["Deep V4", "2026-12-10"],
      ["other", "2026-12-09"],
    ]);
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
    source_url: null,
    announcement_url: null,
    announcement_image_url: null,
    description: null,
    reasoning: null,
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
    story_image_url: null,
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

  it("keeps what only the second listing of a model states", () => {
    const score = {
      benchmark: "gpqa_diamond",
      source: "epoch" as const,
      value: 80.5,
      as_of: "2026-12-02",
      url: null,
      cost: null,
    };
    const releases = groupModelReleases(
      [
        row({ key: "openrouter:lab/x-7", name: "X 7", family: "X 7" }),
        row({
          key: "hf:lab/x-7",
          name: "X-7",
          family: "X-7",
          released_at: NOW_SEC - HOUR,
          license: "apache-2.0",
          params: 7e9,
          context_tokens: 131072,
          price_in_per_m: 1,
          price_out_per_m: 2,
          task: "text-generation",
          weights_url: "https://huggingface.co/lab/x-7",
          api_url: null,
          source_url: "https://lab.test/paper",
          announcement_url: "https://lab.test/x-7",
          anyrouter_id: "lab/x-7",
        }),
      ],
      "en",
      [],
      new Map([["hf:lab/x-7", [score]]])
    );
    expect(releases).toHaveLength(1);
    expect(releases[0]?.models).toHaveLength(1);
    expect(releases[0]?.models[0]).toMatchObject({
      // The compare page reads scores by key, so the scored row's key stays.
      key: "hf:lab/x-7",
      name: "X 7",
      kind: "open-weight",
      released_at: NOW_SEC - HOUR,
      license: "apache-2.0",
      params: 7e9,
      context_tokens: 131072,
      price_in_per_m: 1,
      price_out_per_m: 2,
      task: "text-generation",
      weights_url: "https://huggingface.co/lab/x-7",
      api_url: "https://openrouter.ai/k",
      source_url: "https://lab.test/paper",
      announcement_url: "https://lab.test/x-7",
      anyrouter_url: expect.stringContaining("lab/x-7"),
      scores: [score],
      benchmarks: [
        { dataset: "GPQA Diamond", metric: "Epoch AI", value: 80.5 },
      ],
    });
  });

  it("does not merge models that differ by a real size", () => {
    const releases = groupModelReleases(
      [
        row({
          key: "35",
          name: "Qwen4-35B",
          family: "Qwen4-35B",
          org: "Qwen",
        }),
        row({
          key: "72",
          name: "Qwen4-72B",
          family: "Qwen4-72B",
          org: "Qwen",
          released_at: NOW_SEC - 60,
        }),
      ],
      "en"
    );
    expect(releases).toHaveLength(2);
    expect(
      releases.flatMap((release) => release.models.map((m) => m.name)).sort()
    ).toEqual(["Qwen4-35B", "Qwen4-72B"]);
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

describe("matchModelXPost", () => {
  const model = { name: "GPT-5.4", family: "GPT-5", org: "OpenAI" };
  const post = "https://x.com/OpenAI/status/1234567890123456789";

  it("matches a stored X post that names the model, and prefers that over the lab", () => {
    expect(
      matchModelXPost(model, [
        {
          url: "https://x.com/someone/status/1234567890123456700",
          title: "OpenAI office hours",
        },
        { url: post, title: "Introducing GPT-5.4" },
        {
          url: "https://x.com/OpenAI/status/1234567890123456702",
          title: "GPT-5 is the family",
        },
      ])
    ).toBe(post);
  });

  it("rejects a CDN host as the link target", () => {
    expect(xPostUrl("https://pbs.twimg.com/media/abc.jpg")).toBeNull();
    expect(xPostUrl("https://video.twimg.com/tweet_video/abc.mp4")).toBeNull();
    expect(
      matchModelXPost(model, [
        {
          url: "https://pbs.twimg.com/media/abc.jpg",
          title: "Introducing GPT-5.4",
        },
      ])
    ).toBeNull();
  });

  it("links a twitter.com status on x.com", () => {
    expect(
      xPostUrl("https://twitter.com/OpenAI/status/1234567890123456789?s=20")
    ).toBe(post);
  });

  it("does not match a post that only names the lab", () => {
    expect(
      matchModelXPost(model, [
        {
          url: "https://x.com/OpenAI/status/1234567890123456700",
          title: "OpenAI office hours",
        },
      ])
    ).toBeNull();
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
    criteria: NO_CRITERIA,
    facets: null,
    next_before: null,
    credit: MODEL_HISTORY_CREDIT,
    ...benchmarkCatalog(),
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

describe("model release filters", () => {
  const page = (db: never, opts: Record<string, unknown> = {}) =>
    getModelReleases(db, { lang: "en", nowMs: NOW_SEC * 1000, ...opts });
  const crit = (query: string) =>
    parseModelReleaseCriteria(new URLSearchParams(query));
  const keys = (r: ModelReleasesResponse) =>
    r.releases.flatMap((x) => x.models.map((m) => m.key)).sort();

  function catalog() {
    const { raw, db } = database();
    const add = (key: string, org: string, set = "") => {
      release(raw, key, { org, released_at: NOW_SEC - HOUR - keyOrder++ });
      if (set) flag(raw, key, set);
    };
    let keyOrder = 0;
    add(
      "gpt",
      "OpenAI",
      "params = NULL, context_tokens = 200000, flagship = 1"
    );
    add("opus", "Anthropic", "context_tokens = 1000000, flagship = 1");
    add(
      "gemma",
      "Google DeepMind, Google Research",
      "weights_url = 'https://huggingface.co/google/gemma', params = 27000000000, context_tokens = 131072"
    );
    add("gemini", "google", "open_weights = 0, context_tokens = 1048576");
    add(
      "qwen-small",
      "Qwen",
      "weights_url = 'https://huggingface.co/Qwen/s', params = 7000000000, context_tokens = 32768"
    );
    add(
      "qwen-ft",
      "acme-labs",
      "weights_url = 'https://huggingface.co/acme/ft', params = 8000000000, base_model = 'Qwen/s'"
    );
    add("hist-open", "Meta AI", "open_weights = 1, params = 70000000000");
    return { raw, db };
  }

  it("parses the query and drops what it cannot read", () => {
    expect(
      crit(
        "labs=OpenAI, google ,bad key!,&weights=open&ctx_min=8000&params_max=7.5"
      )
    ).toEqual({
      labs: ["openai", "google"],
      weights: "open",
      ctx_min: 8000,
      ctx_max: null,
      params_min: null,
      params_max: 7.5,
      task_kind: null,
    });
    expect(crit("weights=free&ctx_min=-3&params_min=abc&params_max=")).toEqual(
      NO_CRITERIA
    );
  });

  it("filters by lab, joining the organization spellings of one lab and several labs", async () => {
    const { db } = catalog();
    const google = await page(db, { criteria: crit("labs=google") });
    expect(keys(google)).toEqual(["gemini", "gemma"]);
    const two = await page(db, { criteria: crit("labs=google,openai") });
    expect(keys(two)).toEqual(["gemini", "gemma", "gpt"]);
    expect(keys(await page(db, { criteria: crit("labs=nobody") }))).toEqual([]);
  });

  it("filters weights as the kind a reader sees", async () => {
    const { db } = catalog();
    const open = await page(db, { criteria: crit("weights=open") });
    expect(keys(open)).toEqual(["gemma", "hist-open", "qwen-ft", "qwen-small"]);
    expect(open.releases.every((r) => r.kind === "open-weight")).toBe(true);
    const closed = await page(db, { criteria: crit("weights=closed") });
    expect(keys(closed)).toEqual(["gemini", "gpt", "opus"]);
    expect(closed.releases.every((r) => r.kind === "api")).toBe(true);
  });

  it("leaves out a model that does not state the spec when a range is set", async () => {
    const { db } = catalog();
    expect(keys(await page(db, { criteria: crit("params_min=0") }))).toEqual([
      "gemma",
      "hist-open",
      "qwen-ft",
      "qwen-small",
    ]);
    expect(
      keys(await page(db, { criteria: crit("params_min=7&params_max=27") }))
    ).toEqual(["gemma", "qwen-ft", "qwen-small"]);
    expect(
      keys(await page(db, { criteria: crit("ctx_min=131072&ctx_max=1000000") }))
    ).toEqual(["gemma", "gpt", "opus"]);
    expect(keys(await page(db, { criteria: crit("ctx_max=40000") }))).toEqual([
      "qwen-small",
    ]);
  });

  it("combines with filter and with each other", async () => {
    const { db } = catalog();
    const flagshipOpen = await page(db, {
      filter: "flagship",
      criteria: crit("ctx_min=500000"),
    });
    expect(keys(flagshipOpen)).toEqual(["opus"]);
    const upstreamOpen = await page(db, {
      filter: "upstream",
      criteria: crit("weights=open&params_max=10"),
    });
    expect(keys(upstreamOpen)).toEqual(["qwen-small"]);
    const applied = await page(db, {
      criteria: crit("labs=google&weights=open"),
    });
    expect(applied.criteria).toMatchObject({
      labs: ["google"],
      weights: "open",
    });
    expect(keys(applied)).toEqual(["gemma"]);
  });

  it("pages by day through a filter without a gap or a repeat", async () => {
    const { raw, db } = database();
    history(raw, [3, 0, 4, 2, 0, 5, 1, 3], (i) => ({
      org: i % 2 === 0 ? "Lab A" : "Lab B",
      weights_url: i % 3 !== 0 ? "https://huggingface.co/x/y" : null,
    }));
    const criteria = crit("labs=laba&weights=open");
    const expected = (
      raw
        .prepare(
          "SELECT key FROM model_releases WHERE org = 'Lab A' AND weights_url IS NOT NULL ORDER BY key"
        )
        .all() as { key: string }[]
    ).map((r) => r.key);
    expect(expected.length).toBeGreaterThan(5);
    const seen: string[] = [];
    let before: string | undefined;
    let pages = 0;
    do {
      const res = await page(db, { criteria, limit: 2, before });
      expect(res.releases.length).toBeGreaterThan(0);
      seen.push(...res.releases.flatMap((r) => r.models.map((m) => m.key)));
      before = res.next_before ?? undefined;
      pages++;
    } while (before && pages < 20);
    expect(pages).toBeGreaterThan(1);
    expect(before).toBeUndefined();
    expect([...seen].sort()).toEqual(expected);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("filters by the modality task states and does not invent a kind", async () => {
    const { raw, db } = database();
    const put = (key: string, name: string, task: string | null) => {
      release(raw, key, { name, family: name, org: "Lab" });
      if (task !== null)
        raw
          .prepare("UPDATE model_releases SET task = ? WHERE key = ?")
          .run(task, key);
    };
    put("llm", "GPT-6.3 Astra", "text->text");
    put("vision", "GPT-6.3 Astra Vision", "text+image->text");
    put("image", "Nano Banana", "text->image");
    put("tts", "Voice", "text->audio");
    put("stt", "Scribe", "audio->text");
    put("decision", "Gemini Decision 2", null);
    put("blank", "Mystery", null);
    put("embed", "Embedder", "feature-extraction");
    const of = async (query: string) =>
      keys(await page(db, { criteria: crit(query) }));
    expect(await of("kind=llm")).toEqual(["llm", "vision"]);
    expect(await of("kind=image")).toEqual(["image"]);
    expect(await of("kind=tts")).toEqual(["tts"]);
    expect(await of("kind=stt")).toEqual(["stt"]);
    expect(await of("kind=decision")).toEqual(["decision"]);
    const open = await page(db, { criteria: crit("kind=nope") });
    expect(open.criteria.task_kind).toBeNull();
    expect(keys(open)).toEqual([
      "blank",
      "decision",
      "embed",
      "image",
      "llm",
      "stt",
      "tts",
      "vision",
    ]);
    const llmPage = await page(db, { criteria: crit("kind=llm") });
    expect(
      llmPage.releases.every((release) => release.task_kind === "llm")
    ).toBe(true);
    const all = await page(db);
    const kindOf = (family: string) =>
      all.releases.find((release) => release.family === family)?.task_kind;
    expect(kindOf("Mystery")).toBeNull();
    expect(kindOf("Embedder")).toBeNull();
    expect(kindOf("Gemini Decision 2")).toBe("decision");
  });

  it("sends facets on the first page only", async () => {
    const { db } = catalog();
    const first = await page(db, { criteria: crit("weights=closed") });
    const mark = (slug: string) =>
      `https://aidr.today/media/providers/${slug}-v1.png`;
    expect(first.facets).toEqual({
      labs: [
        { key: "google", name: "Google", count: 2, logo: mark("google") },
        { key: "acmelabs", name: "acme-labs", count: 1, logo: null },
        {
          key: "anthropic",
          name: "Anthropic",
          count: 1,
          logo: mark("anthropic"),
        },
        { key: "meta", name: "Meta", count: 1, logo: mark("meta") },
        { key: "openai", name: "OpenAI", count: 1, logo: mark("openai") },
        { key: "qwen", name: "Qwen", count: 1, logo: mark("qwen") },
      ],
      weights: { open: 4, closed: 3 },
      params: { known: 4, min: 7, max: 70 },
      context: { known: 5, min: 32768, max: 1048576 },
    });
    expect((await page(db, { before: "2026-12-11" })).facets).toBeNull();
    expect((await page(db, { days: 14 })).facets).toBeNull();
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

describe("modelTaskKind", () => {
  const cases: [string, string | null, string | null][] = [
    ["GPT-6.3 Astra", "text->text", "llm"],
    ["GPT-6.3 Astra", "text+image->text", "llm"],
    ["GPT-6.3 Astra", "text+image+video->text", "llm"],
    ["GPT-6.3 Astra", "text+audio->text", "llm"],
    ["Nano Banana", "text->image", "image"],
    ["Nano Banana", "text+image->text+image", "image"],
    ["Clip", "text->video", "video"],
    ["Voice", "text->audio", "tts"],
    ["Voice", "text-to-speech", "tts"],
    ["Voice", "tts", "tts"],
    ["Scribe", "audio->text", "stt"],
    ["Scribe", "automatic-speech-recognition", "stt"],
    ["Music", "audio->audio", "audio"],
    ["Music", "text-to-audio", "audio"],
    ["Gemma", "text-generation", "llm"],
    ["Gemma", "image-text-to-text", "llm"],
    ["Gemma", "text-to-image", "image"],
    ["Gemini Decision 2", null, "decision"],
    ["Gemini Decision 2", "text->text", "decision"],
    ["Decider", "decision", "decision"],
    ["Claude", null, null],
    ["Claude", "", null],
    ["Embedder", "feature-extraction", null],
    ["Claude", "a fast model for hard problems", null],
  ];

  it("maps known tasks and leaves an empty or unknown task unset", () => {
    for (const [name, task, kind] of cases) {
      expect(modelTaskKind(task, name), `${name} / ${task}`).toBe(kind);
    }
  });

  it("uses the same mapping in the filter SQL", () => {
    const raw = new DatabaseSync(":memory:");
    raw.exec("CREATE TABLE model_releases (name TEXT, task TEXT)");
    const insert = raw.prepare(
      "INSERT INTO model_releases (name, task) VALUES (?, ?)"
    );
    for (const [name, task] of cases) insert.run(name, task);
    const rows = raw
      .prepare(
        `SELECT name, task, (${TASK_KIND_SQL}) AS kind FROM model_releases ORDER BY rowid`
      )
      .all() as { name: string; task: string | null; kind: string | null }[];
    expect(rows.map((row) => [row.name, row.task, row.kind])).toEqual(
      cases.map(([name, task, kind]) => [name, task, kind])
    );
  });
});

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { loadModelSitemapUrls } from "./catalog-sitemap";
import { getModelDetail } from "./model-detail";

const migration = (name: string) =>
  readFileSync(new URL(`../../migrations/${name}`, import.meta.url), "utf8");

// 2026-12-11 10:00 ICT.
const DAY_SEC = Date.parse("2026-12-11T03:00:00Z") / 1000;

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
  return { raw, db: { prepare: (sql: string) => statement(sql) } as never };
}

function model(
  raw: DatabaseSync,
  key: string,
  family: string,
  org: string,
  released_at: number
) {
  raw
    .prepare(
      `INSERT INTO model_releases (key, name, family, org, released_at, weights_url, api_url, first_seen_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 0, 0)`
    )
    .run(
      key,
      key.split("/")[1],
      family,
      org,
      released_at,
      `https://huggingface.co/${key.slice(3)}`
    );
}

function score(raw: DatabaseSync, key: string, value: number) {
  raw
    .prepare(
      `INSERT INTO model_benchmarks (release_id, benchmark, source, value, as_of, url, cost)
       VALUES (?, 'gpqa_diamond', 'epoch', ?, '2026-12-01', NULL, NULL)`
    )
    .run(key, value);
}

function story(raw: DatabaseSync, id: string, title: string, at: number) {
  raw
    .prepare(
      `INSERT INTO items (id, source_id, url, title, status, published_at, fetched_at, image_url)
       VALUES (?, 's', ?, ?, 'published', ?, ?, 'https://img.example/a.jpg')`
    )
    .run(id, `https://news.example/${id}`, title, at, at);
}

describe("getModelDetail", () => {
  it("returns the model with its release siblings, coverage and scores", async () => {
    const { raw, db } = database();
    model(raw, "hf:qwen/qwen4-8b", "Qwen4", "Qwen", DAY_SEC);
    model(raw, "hf:qwen/qwen4-35b", "Qwen4", "Qwen", DAY_SEC + 60);
    // Same lab and day, other family; same family, other day.
    model(raw, "hf:qwen/qwen-coder-9", "Qwen-Coder", "Qwen", DAY_SEC);
    model(raw, "hf:qwen/qwen4-1b", "Qwen4", "Qwen", DAY_SEC - 3 * 86400);
    score(raw, "hf:qwen/qwen4-35b", 71.5);
    story(raw, "a".repeat(64), "Qwen4 35B tops open models", DAY_SEC + 3600);

    const detail = await getModelDetail(db, "hf:qwen/qwen4-35b", "en");

    expect(detail?.model.key).toBe("hf:qwen/qwen4-35b");
    expect(detail?.release.models.map((m) => m.key)).toEqual([
      "hf:qwen/qwen4-8b",
      "hf:qwen/qwen4-35b",
    ]);
    expect(detail?.release.stories.map((s) => s.title)).toEqual([
      "Qwen4 35B tops open models",
    ]);
    expect(detail?.model.scores.map((s) => s.value)).toEqual([71.5]);
  });

  it("puts the model among the leaders of its first leaderboard benchmark", async () => {
    const { raw, db } = database();
    for (let i = 0; i < 9; i++) {
      model(raw, `hf:lab/m${i}`, `M${i}`, "Lab", DAY_SEC - i * 86400);
      score(raw, `hf:lab/m${i}`, 90 - i);
    }

    const peers = (await getModelDetail(db, "hf:lab/m8", "en"))?.peers;

    expect(peers?.benchmark.id).toBe("gpqa_diamond");
    expect(peers?.entries.map((e) => [e.rank, e.self])).toEqual([
      [1, false],
      [2, false],
      [3, false],
      [4, false],
      [5, false],
      [6, false],
      [9, true],
    ]);
  });

  it("has no peers without a leaderboard score, and no page for an unknown key", async () => {
    const { raw, db } = database();
    model(raw, "hf:lab/solo", "Solo", "Lab", DAY_SEC);

    expect((await getModelDetail(db, "hf:lab/solo", "en"))?.peers).toBeNull();
    expect(await getModelDetail(db, "hf:lab/nope", "en")).toBeNull();
  });

  it("names the scored row's page canonical, the one the sitemap lists", async () => {
    const { raw, db } = database();
    model(raw, "hf:lab/nova9", "Nova 9", "Lab", DAY_SEC);
    model(raw, "aa:lab/nova9", "Nova 9", "Lab", DAY_SEC - 20 * 86400);
    score(raw, "aa:lab/nova9", 60);

    const detail = await getModelDetail(db, "hf:lab/nova9", "en");
    const listed = (await loadModelSitemapUrls(db, DAY_SEC * 1000)).map(
      (url) => new URL(url.loc).pathname
    );

    expect(detail?.page).toEqual({ key: "aa:lab/nova9", indexable: true });
    expect(listed).toContain("/models/aa/lab/nova9");
    expect(listed).not.toContain("/models/hf/lab/nova9");
  });

  it("keeps a page with nothing of its own out of the index", async () => {
    const { raw, db } = database();
    model(raw, "hf:lab/nova-9", "Nova 9", "Lab", DAY_SEC);
    const page = async () =>
      (await getModelDetail(db, "hf:lab/nova-9", "en"))?.page.indexable;

    expect(await page()).toBe(false);
    story(raw, "b".repeat(64), "Lab ships Nova 9", DAY_SEC + 3600);
    expect(await page()).toBe(true);
  });

  it("still opens a listing that was merged into another spelling", async () => {
    const { raw, db } = database();
    model(raw, "hf:qwen/qwen4-35b", "Qwen4", "Qwen", DAY_SEC);
    model(raw, "openrouter:qwen/qwen4_35b", "Qwen4", "Qwen", DAY_SEC);

    const detail = await getModelDetail(db, "openrouter:qwen/qwen4_35b", "en");
    expect(detail?.model.key).toBe("hf:qwen/qwen4-35b");
    expect(detail?.release.models).toHaveLength(1);
  });
});

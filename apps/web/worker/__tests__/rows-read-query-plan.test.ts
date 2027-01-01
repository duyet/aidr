import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  LAB_POST_HOSTS,
  OFFICIAL_ITEMS_SQL,
} from "../model-releases/announcements.js";
import { THUMB_CANDIDATES_SQL } from "../papers/thumbnail-sweep.js";

const migrationsDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../migrations"
);

function db() {
  const raw = new DatabaseSync(":memory:");
  for (const file of readdirSync(migrationsDir).sort()) {
    if (file.endsWith(".sql")) {
      raw.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
    }
  }
  return raw;
}

function plan(raw: DatabaseSync, sql: string, args: readonly unknown[] = []) {
  return (
    raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as {
      detail: string;
    }[]
  )
    .map((row) => row.detail)
    .join("\n");
}

/** The scan this change removes: one `json_each` pass per item. */
const CORRELATED_ITEMS_SQL = `SELECT url, title, published_at
FROM items
WHERE status IN ('published', 'merged') AND published_at >= ?
  AND EXISTS (SELECT 1 FROM json_each(?) p WHERE items.url LIKE p.value)
ORDER BY published_at, id
LIMIT ?`;

const OFFICIAL_PATTERNS = Object.values(LAB_POST_HOSTS)
  .flat()
  .flatMap((host) => [`https://${host}/%`, `https://%.${host}/%`]);

/** The scan this change removes: `paper_of_day` once per candidate. */
const CORRELATED_THUMBS_SQL = `SELECT p.paper_id, p.hf_listed_on FROM papers p
WHERE p.listed_on >= ?1
  AND (p.thumbnail_at IS NULL
    OR (COALESCE(p.thumbnail_source, '') <> 'figure'
      AND p.thumbnail_at < ?2 AND p.listed_on >= ?3))
ORDER BY EXISTS (SELECT 1 FROM paper_of_day d WHERE d.paper_id = p.paper_id) DESC,
  p.hf_listed_on IS NOT NULL DESC, p.upvotes DESC, p.paper_id
LIMIT ?4`;

describe("official announcement items", () => {
  it("seeks the date index once (defect: a correlated json_each counted every pattern against every item, ~2M rows a run)", () => {
    const queryPlan = plan(db(), OFFICIAL_ITEMS_SQL, [0, 10]);
    expect(queryPlan).toContain("idx_items_status_published_at");
    expect(queryPlan).not.toContain("CORRELATED");
    expect(queryPlan).not.toContain("json_each");
    expect(OFFICIAL_ITEMS_SQL).not.toContain("json_each");
    for (const pattern of OFFICIAL_PATTERNS) {
      expect(OFFICIAL_ITEMS_SQL).toContain(`url LIKE '${pattern}'`);
    }
  });

  it("returns the same rows as the correlated pattern scan", () => {
    const raw = db();
    const insert = raw.prepare(
      `INSERT INTO items (id, source_id, url, title, published_at, fetched_at, status)
       VALUES (?, 's', ?, ?, ?, 0, ?)`
    );
    const rows: [string, string, string, number, string][] = [
      ["a", "https://openai.com/index/gpt", "GPT", 200, "published"],
      ["b", "https://www.anthropic.com/news/claude", "Claude", 100, "merged"],
      ["c", "https://OpenAI.com/index/later", "Later", 300, "published"],
      ["d", "https://example.com/openai-roundup", "Roundup", 50, "published"],
      ["e", "https://notopenai.com/index/x", "Evil", 150, "published"],
      ["f", "https://openai.com/index/rejected", "No", 120, "rejected"],
      ["g", "https://blog.google/technology/gemini", "Gemini", 180, "merged"],
      ["h", "https://openai.com/index/old", "Old", 10, "published"],
      ["i", "https://evilopenai.com/index/x", "Prefix", 160, "published"],
      ["j", "https://cdn.openai.com/blog/o1", "Sub", 140, "published"],
    ];
    for (const row of rows) insert.run(...row);
    const args = [100, 5] as const;
    const fresh = raw.prepare(OFFICIAL_ITEMS_SQL).all(...args);
    const correlated = raw
      .prepare(CORRELATED_ITEMS_SQL)
      .all(args[0], JSON.stringify(OFFICIAL_PATTERNS), args[1]);
    expect(fresh).toEqual(correlated);
    expect(fresh).toEqual([
      {
        url: "https://www.anthropic.com/news/claude",
        title: "Claude",
        published_at: 100,
      },
      {
        url: "https://cdn.openai.com/blog/o1",
        title: "Sub",
        published_at: 140,
      },
      {
        url: "https://blog.google/technology/gemini",
        title: "Gemini",
        published_at: 180,
      },
      { url: "https://openai.com/index/gpt", title: "GPT", published_at: 200 },
      {
        url: "https://OpenAI.com/index/later",
        title: "Later",
        published_at: 300,
      },
    ]);
  });
});

describe("paper thumbnail candidates", () => {
  it("reads paper of the day once (defect: ORDER BY EXISTS scanned it per candidate, ~160k rows a run)", () => {
    const queryPlan = plan(db(), THUMB_CANDIDATES_SQL, [
      "2026-11-01",
      0,
      "2026-12-01",
      3,
    ]);
    expect(queryPlan).not.toContain("CORRELATED");
    expect(queryPlan).toContain("SCAN paper_of_day");
    expect(queryPlan.match(/paper_of_day/g)).toHaveLength(1);
  });

  it("returns the same rows as ordering by a correlated EXISTS", () => {
    const raw = db();
    const paper = raw.prepare(
      `INSERT INTO papers (paper_id, title, authors, listed_on, hf_listed_on, upvotes,
         thumbnail_at, thumbnail_source, first_seen_at, updated_at)
       VALUES (?, 't', '[]', ?, ?, ?, ?, ?, 1, 1)`
    );
    const add = (
      id: string,
      listed: string,
      hf: string | null,
      upvotes: number,
      at: number | null = null,
      source: string | null = null
    ) => paper.run(id, listed, hf, upvotes, at, source);
    add("low-pick", "2026-12-20", "2026-12-20", 1);
    add("top", "2026-12-20", "2026-12-20", 100);
    add("arxiv", "2026-12-20", null, 80);
    add("tied-b", "2026-12-20", "2026-12-20", 40);
    add("tied-a", "2026-12-20", "2026-12-20", 40);
    add("old", "2026-10-01", "2026-10-01", 999);
    add("figure", "2026-12-20", "2026-12-20", 500, 50, "figure");
    add("retry", "2026-12-20", "2026-12-20", 10, 10, "hf");
    add("fresh-miss", "2026-12-20", "2026-12-20", 90, 80, "card");
    const day = raw.prepare(
      `INSERT INTO paper_of_day (date, item_id, paper_id, title, paper_url, abstract, created_at, updated_at)
       VALUES (?, 'item', ?, 't', 'https://arxiv.org/abs/x', 'a', 1, 1)`
    );
    day.run("2026-12-20", "low-pick");
    day.run("2026-12-19", "low-pick");
    day.run("2026-12-18", null);
    const args = ["2026-12-01", 20, "2026-12-18", 4] as const;
    const fresh = raw.prepare(THUMB_CANDIDATES_SQL).all(...args);
    const correlated = raw.prepare(CORRELATED_THUMBS_SQL).all(...args);
    expect(fresh).toEqual(correlated);
    expect(fresh).toEqual([
      { paper_id: "low-pick", hf_listed_on: "2026-12-20" },
      { paper_id: "top", hf_listed_on: "2026-12-20" },
      { paper_id: "tied-a", hf_listed_on: "2026-12-20" },
      { paper_id: "tied-b", hf_listed_on: "2026-12-20" },
    ]);
  });
});

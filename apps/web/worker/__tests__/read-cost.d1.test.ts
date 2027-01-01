import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getFeed } from "../../src/lib/feed-queries.js";
import { MODEL_X_POSTS_SQL } from "../../src/lib/model-releases.js";
import { loadSitemapShardUrls } from "../../src/lib/sitemap.js";
import {
  loadSystemActivity,
  loadSystemOverview,
} from "../../src/lib/system-queries.js";
import {
  buildMissingMediaQuery,
  buildMissingSummaryQuery,
  buildUnscoredItemsQuery,
} from "../backfill.js";
import {
  buildEmptyPageSummaryRetryQuery,
  buildMissingEnSummaryQuery,
} from "../en-summary.js";
import {
  buildRerankQuery,
  RANK_SIGNAL_COLUMNS,
  RANK_SIGNAL_JOIN,
} from "../ranking.js";
import { buildEnglishCandidateQuery } from "../translation-qa.js";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../migrations");
const DAY = 86_400;
const NOW = Math.floor(Date.now() / 1000);
const STORIES = 1000;

let mf: Miniflare;
let db: D1Database;

/** One published story an hour, newest first; every third has a merged twin. */
async function seed() {
  await db
    .prepare(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ?1 - 1)
       INSERT INTO items (id, source_id, url, title, summary, category, tags, status,
         published_at, fetched_at, source_lang, media_manifest, llm_relevance,
         llm_importance, llm_quality, llm_tokens, summary_en, summary_en_revision,
         source_revision, points)
       SELECT printf('%064x', i), CASE i % 3 WHEN 0 THEN 'hn' WHEN 1 THEN 'ars' ELSE 'verge' END,
         'https://example.com/' || i, 'Story ' || i, 'A summary.',
         CASE WHEN i % 7 = 0 THEN NULL WHEN i % 2 = 0 THEN 'Models' ELSE 'Tools' END,
         '["ai"]', 'published', ?2 - i * 3600, ?2 - i * 3600, 'en', '{"assets":[]}',
         0.9, 6, 6, i % 5, 'Short.', 1, 1, i
       FROM n`
    )
    .bind(STORIES, NOW - 60)
    .run();
  await db.batch([
    db.prepare(
      `INSERT INTO items (id, source_id, url, title, status, duplicate_of, published_at,
         fetched_at, tags, media_manifest, points)
       SELECT 'm' || substr(id, 2), 'reddit', url || '/twin', title, 'merged', id,
         published_at, fetched_at, '[]', '[]', 3
       FROM items WHERE points % 3 = 0`
    ),
    db.prepare(
      `INSERT INTO translations (item_id, lang, title, summary)
       SELECT id, 'vi', CASE WHEN points % 4 = 0 THEN ' ' ELSE 'Tin' END,
         CASE WHEN points % 5 = 0 THEN NULL ELSE 'Tóm tắt' END
       FROM items WHERE status = 'published'`
    ),
    db.prepare(
      `INSERT INTO item_sources (item_id, position, kind, url)
       SELECT id, 0, 'source', url FROM items WHERE status = 'published'`
    ),
    db.prepare(
      `UPDATE items SET url = 'https://x.com/lab/status/' || (100000 + points)
       WHERE status = 'published' AND points IN (5, 50, 500)`
    ),
  ]);
}

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "read-cost-d1",
    workers: [
      {
        config: {
          name: "read-cost-d1",
          compatibilityDate: "2026-09-25",
          manifest: {
            mainModule: "main.mjs",
            modules: {
              "main.mjs": {
                type: "esm",
                contents: "export default { fetch: () => new Response('ok') };",
              },
            },
          },
          env: { DB: { type: "d1" } },
        },
      },
    ],
  });
  db = (await mf.getD1Database("DB")) as unknown as D1Database;
  for (const file of readdirSync(MIGRATIONS).sort()) {
    await db
      .prepare(
        `${readFileSync(path.join(MIGRATIONS, file), "utf8")}\n;SELECT 1`
      )
      .run();
  }
  await seed();
}, 60_000);

afterAll(() => mf.dispose());

async function read(sql: string, ...binds: unknown[]) {
  const { results, meta } = await db
    .prepare(sql)
    .bind(...binds)
    .all<Record<string, unknown>>();
  return { rows: results, read: meta.rows_read };
}

/** Rows read by everything `run` sends, next to what it returned. */
async function metered<T>(run: (db: D1Database) => Promise<T>) {
  let total = 0;
  const add = <R extends { meta?: { rows_read?: number } }>(res: R): R => {
    total += res.meta?.rows_read ?? 0;
    return res;
  };
  const wrap = (stmt: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(stmt, {
      get(target, key) {
        if (key === "bind")
          return (...args: unknown[]) => wrap(target.bind(...args));
        if (key === "all") return async () => add(await target.all());
        if (key === "raw_stmt") return target;
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  const meteredDb = {
    prepare: (sql: string) => wrap(db.prepare(sql)),
    batch: async (stmts: D1PreparedStatement[]) =>
      (
        await db.batch(
          stmts.map(
            (s) => (s as unknown as { raw_stmt: D1PreparedStatement }).raw_stmt
          )
        )
      ).map(add),
  } as unknown as D1Database;
  const result = await run(meteredDb);
  return { result, read: total };
}

describe("the ingest queues read only what waits in them", () => {
  it.each([
    ["scores", buildUnscoredItemsQuery(5, NOW)],
    ["media", buildMissingMediaQuery()],
    ["summaries", buildMissingSummaryQuery()],
    ["English summaries", buildMissingEnSummaryQuery(5, NOW)],
    ["empty English summaries", buildEmptyPageSummaryRetryQuery(5)],
    ["English translations", buildEnglishCandidateQuery()],
  ])("%s", async (_name, sql) => {
    const { rows, read: count } = await read(sql);
    expect(rows).toEqual([]);
    expect(count).toBeLessThan(10);
  });

  it("still finds a row that enters each queue", async () => {
    const id = "f".repeat(64);
    await db
      .prepare(
        `INSERT INTO items (id, source_id, url, title, status, published_at, fetched_at,
           source_lang, summary, media_manifest)
         VALUES (?, 'hn', 'https://example.com/new', 'New', 'published', 1000, 1000, 'en',
           'Continue reading', '[]')`
      )
      .bind(id)
      .run();
    for (const sql of [
      buildUnscoredItemsQuery(5, NOW),
      buildMissingMediaQuery(),
      buildMissingSummaryQuery(),
      buildMissingEnSummaryQuery(5, NOW),
    ]) {
      expect((await read(sql)).rows.map((row) => row.id)).toEqual([id]);
    }
    await db.prepare("DELETE FROM items WHERE id = ?").bind(id).run();
  });
});

it("re-ranks with the same signals and no pass over every merged row", async () => {
  const joined = `SELECT id, published_at, llm_importance, llm_quality, category,
      ${RANK_SIGNAL_COLUMNS}
    FROM items ${RANK_SIGNAL_JOIN}
    WHERE published_at >= ? AND status = 'published'`;
  const since = NOW - 2 * DAY;
  const before = await read(joined, since);
  const after = await read(buildRerankQuery(), since);
  const byId = (rows: Record<string, unknown>[]) =>
    [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  expect(after.rows.length).toBeGreaterThan(40);
  expect(byId(after.rows)).toEqual(byId(before.rows));
  expect(after.read).toBeLessThan(before.read);
  expect(after.read).toBeLessThan(200);
});

it("reads only the X posts of a model's window", async () => {
  const { rows, read: count } = await read(
    MODEL_X_POSTS_SQL,
    NOW - 30 * DAY,
    NOW,
    2000
  );
  expect(rows.map((row) => row.url)).toEqual([
    "https://x.com/lab/status/100005",
    "https://x.com/lab/status/100050",
    "https://x.com/lab/status/100500",
  ]);
  expect(count).toBeLessThan(15);
});

it("counts the system totals and groups in one pass, with the old answers", async () => {
  const one = async (sql: string) => (await read(sql)).rows[0]?.v;
  const overview = await metered(loadSystemOverview);
  expect(overview.result.totals).toMatchObject({
    items: await one("SELECT COUNT(*) AS v FROM items"),
    translations: await one("SELECT COUNT(*) AS v FROM translations"),
    viTitles: await one(
      "SELECT COUNT(*) AS v FROM translations WHERE lang = 'vi' AND title IS NOT NULL AND TRIM(title) != ''"
    ),
    viSummaries: await one(
      "SELECT COUNT(*) AS v FROM translations WHERE lang = 'vi' AND summary IS NOT NULL AND TRIM(summary) != ''"
    ),
  });
  expect(overview.result.tokens).toEqual({
    total: await one("SELECT SUM(llm_tokens) AS v FROM items"),
    avgPerItem: Math.round(
      Number(
        await one("SELECT AVG(llm_tokens) AS v FROM items WHERE llm_tokens > 0")
      )
    ),
  });
  const activity = await loadSystemActivity(db);
  const groups = async (column: string, limit = "") =>
    (
      await read(
        `SELECT ${column} AS name, COUNT(*) AS count FROM items GROUP BY name ORDER BY count DESC ${limit}`
      )
    ).rows;
  expect(activity.itemsByStatus).toEqual(await groups("status"));
  expect(activity.itemsBySource).toEqual(await groups("source_id", "LIMIT 10"));
  expect(activity.itemsByCategory).toEqual(
    await groups("COALESCE(category, 'uncategorized')", "LIMIT 10")
  );
});

it("walks the stories once for a search and keeps each story's sources", async () => {
  const { result, read: count } = await metered((metered) =>
    getFeed(metered, { q: "Story 77" })
  );
  const found = result.days.flatMap((day) => day.items);
  expect(found.length).toBeGreaterThan(5);
  for (const item of found) expect(item.sources).toHaveLength(1);
  // Item, two translations: one pass is about 2 to 3 rows a story.
  expect(count).toBeLessThan(STORIES * 3.5);
});

it("reads only the brief's own stories for its cards", async () => {
  const leads = Array.from({ length: 16 }, (_, i) =>
    i.toString(16).padStart(64, "0")
  );
  const bullets = JSON.stringify(
    leads.map((id) => ({ text: "Tin mới", item_ids: [id] }))
  );
  await db
    .prepare(
      "INSERT INTO tldr_snapshots (date, bullets_en, bullets_vi, created_at) VALUES ('2027-01-02', ?1, ?1, 1)"
    )
    .bind(bullets)
    .run();
  const feed = (briefCards?: "both") =>
    metered((metered) => getFeed(metered, { detail: false, briefCards }));
  const plain = await feed();
  const carded = await feed("both");
  expect(Object.keys(carded.result.briefCards ?? {}).sort()).toEqual(leads);
  // 115 when written: each lead, its cards and its sources.
  expect(carded.read - plain.read).toBeLessThan(150);
});

it("reads one month for a sitemap shard", async () => {
  const month = new Date((NOW - 20 * DAY) * 1000).toISOString().slice(0, 7);
  const { result, read: count } = await metered((metered) =>
    loadSitemapShardUrls(metered, { month, part: 1 })
  );
  const inMonth = Number(
    (
      await read(
        "SELECT COUNT(*) AS v FROM items WHERE status = 'published' AND strftime('%Y-%m', published_at, 'unixepoch') = ?",
        month
      )
    ).rows[0]?.v
  );
  expect(inMonth).toBeGreaterThan(0);
  expect(result).toHaveLength(inMonth * 2);
  expect(count).toBeLessThan(inMonth * 3 + 10);
  expect(await loadSitemapShardUrls(db, { month: "2026-13", part: 1 })).toEqual(
    []
  );
});

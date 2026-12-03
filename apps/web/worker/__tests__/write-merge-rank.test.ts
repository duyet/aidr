import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { MergePlan } from "../dedupe.js";
import type { IngestContext } from "../ingest/context.js";
import {
  demotedCanonicalStatements,
  demotedVoteConflictDelete,
  RERANK_UPDATE_SQL,
  writeItems,
} from "../ingest/write.js";
import { rankScore, rankSignals } from "../ranking.js";
import type { Env } from "../types.js";

function d1(db: DatabaseSync) {
  return {
    prepare(sql: string) {
      let args: never[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          args = values as never[];
          return stmt;
        },
        async first<T>() {
          return (db.prepare(sql).get(...args) as T | undefined) ?? null;
        },
        async all<T>() {
          return { results: db.prepare(sql).all(...args) as T[] };
        },
        run() {
          db.prepare(sql).run(...args);
        },
      };
      return stmt;
    },
    async batch(stmts: { run(): void }[]) {
      for (const s of stmts) s.run();
      return [];
    },
  };
}

describe("writeItems: merge into an existing canonical", () => {
  // A mirror merged into an older story brings its engagement and sources.
  // The canonical must rank on those merged values this run; the 72h re-rank
  // reads D1 before the batch lands, so letting it write the canonical would
  // put the stale pre-merge score back.
  it("re-ranks the canonical from its whole cluster and keeps that score", async () => {
    const now = Date.UTC(2026, 9, 1, 12);
    const nowSec = now / 1000;
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT,
        published_at INTEGER, points INTEGER, comments INTEGER,
        llm_importance REAL, llm_quality REAL, category TEXT, rank_score REAL,
        tags TEXT, url TEXT, image_url TEXT, media_manifest TEXT,
        source_id TEXT, duplicate_of TEXT);
      CREATE TABLE item_sources (item_id TEXT, position INTEGER, kind TEXT,
        author TEXT, posted_at INTEGER, quote TEXT, url TEXT);
      CREATE TABLE item_votes (item_id TEXT NOT NULL, user_id TEXT NOT NULL,
        value INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY (item_id, user_id));`);
    const add = db.prepare(
      `INSERT INTO items VALUES (?, ?, ?, ?, 0, 8, 8, NULL, ?, '[]',
         'https://example.com/' || ?, NULL, NULL, ?, ?)`
    );
    // Stored score frozen from when it had 2 points and one source.
    add.run(
      "canon",
      "published",
      nowSec - 30 * 3600,
      2,
      6.7,
      "canon",
      "hn",
      null
    );
    add.run(
      "other",
      "published",
      nowSec - 10 * 3600,
      0,
      1,
      "other",
      "hn",
      null
    );
    // Merged into it on an earlier run.
    add.run(
      "verge",
      "merged",
      nowSec - 29 * 3600,
      0,
      0,
      "verge",
      "theverge-ai",
      "canon"
    );
    db.prepare(
      "INSERT INTO item_sources VALUES ('canon', 0, 'source', NULL, NULL, NULL, 'https://a.test')"
    ).run();
    // Non-flat kinds on both write paths: the merge re-score and the 72h
    // re-rank each read category from D1, and either could drop it.
    db.exec(
      "UPDATE items SET category = 'Models' WHERE id = 'canon'; UPDATE items SET category = 'Funding' WHERE id = 'other'"
    );

    const extraSources = ["b", "c", "d"].map((h) => ({
      kind: "support" as const,
      url: `https://${h}.test/story`,
    }));
    const mergePlan: MergePlan = {
      merged: new Map(),
      demoted: new Map(),
      canonicalUpdates: new Map([
        [
          "canon",
          {
            isExisting: true,
            extraSources,
            extraTopics: [],
            maxPoints: 135,
            maxComments: 20,
            // This run's merges: author counts from the aggregator must not
            // count as engagement; each outlet counts once.
            members: [
              { sourceId: "huggingnews", points: 400, comments: 900 },
              { sourceId: "marketbrief", points: 380, comments: 850 },
              { sourceId: "techcrunch-ai", points: 0, comments: 0 },
              { sourceId: "hn", points: 135, comments: 20 },
            ],
          },
        ],
      ]),
    };
    const ctx = {
      env: { DB: d1(db) } as unknown as Env,
      step: { do: (_name: string, fn: () => Promise<unknown>) => fn() },
    } as unknown as IngestContext;

    await writeItems(ctx, {
      newRows: [],
      scored: new Map(),
      translated: new Map(),
      mergePlan,
      canonicalTagsByItem: new Map(),
      now,
    });

    const row = (id: string) =>
      db.prepare("SELECT rank_score FROM items WHERE id = ?").get(id) as {
        rank_score: number;
      };
    const sources = db
      .prepare("SELECT COUNT(*) AS n FROM item_sources WHERE item_id = 'canon'")
      .get() as { n: number };
    const expected = rankScore({
      importance: 8,
      quality: 8,
      points: 135,
      comments: 20,
      publishedAt: (nowSec - 30 * 3600) * 1000,
      now,
      category: "Models",
      // hn, theverge-ai, aggregator, techcrunch-ai
      sourceCount: 4,
    });
    expect(
      rankSignals([
        { sourceId: "hn", points: 135, comments: 20 },
        { sourceId: "theverge-ai", points: 0, comments: 0 },
        { sourceId: "huggingnews", points: 400, comments: 900 },
        { sourceId: "techcrunch-ai", points: 0, comments: 0 },
      ])
    ).toEqual({ points: 135, comments: 20, sourceCount: 4 });
    // item_sources rows stay for display; they are not the corroboration count.
    expect(sources.n).toBe(1 + extraSources.length);
    expect(row("canon").rank_score).toBeCloseTo(expected, 6);
    expect(row("canon").rank_score).toBeGreaterThan(6.7);
    // The window re-rank still ran for the untouched item, with its kind.
    expect(row("other").rank_score).toBeCloseTo(
      rankScore({
        importance: 8,
        quality: 8,
        points: 0,
        comments: 0,
        sourceCount: 1,
        publishedAt: (nowSec - 10 * 3600) * 1000,
        now,
        category: "Funding",
      }),
      6
    );
  });

  it("logs a summary change before the item upsert and leaves title unlogged", async () => {
    const prepared: { sql: string; args: unknown[] }[] = [];
    const ctx = {
      env: {
        DB: {
          prepare(sql: string) {
            const statement = {
              bind(...args: unknown[]) {
                prepared.push({ sql, args });
                return statement;
              },
              async first() {
                return null;
              },
              async all() {
                return { results: [] as unknown[] };
              },
              run() {},
            };
            return statement;
          },
          async batch(stmts: { run(): void }[]) {
            for (const s of stmts) s.run();
            return [];
          },
        },
      } as unknown as Env,
      step: { do: (_name: string, fn: () => Promise<unknown>) => fn() },
    } as unknown as IngestContext;

    await writeItems(ctx, {
      newRows: [
        {
          id: "item-vi",
          source: { id: "vn", type: "rss", config: "{}", enabled: 1 },
          item: {
            url: "https://example.com/vi",
            title: "Tiêu đề",
            summary: "Tóm tắt nguồn",
            publishedAt: 1_700_000_000,
            sourceLang: "vi",
          },
        },
      ],
      scored: new Map(),
      translated: new Map(),
      mergePlan: {
        merged: new Map(),
        demoted: new Map(),
        canonicalUpdates: new Map(),
      },
      canonicalTagsByItem: new Map(),
      now: Date.UTC(2026, 9, 1, 12),
    });

    const itemFieldLogs = prepared.filter(
      (row) =>
        row.sql.includes("item_content_log") && row.sql.includes("FROM items")
    );
    expect(itemFieldLogs).toHaveLength(1);
    expect(itemFieldLogs[0]?.sql).toContain("'summary'");
    expect(itemFieldLogs[0]?.sql).toContain("SELECT id, 'vi', 'summary'");
    expect(itemFieldLogs[0]?.sql).not.toContain("'title'");
    expect(itemFieldLogs[0]?.args[1]).toBe("ingest");
    expect(itemFieldLogs[0]?.args.at(-1)).toBe("Tóm tắt nguồn");
    const logAt = prepared.indexOf(itemFieldLogs[0]!);
    const upsertAt = prepared.findIndex((row) =>
      row.sql.startsWith("INSERT INTO items")
    );
    expect(logAt).toBeGreaterThanOrEqual(0);
    expect(logAt).toBeLessThan(upsertAt);
  });
});

describe("writeItems: an official post takes the canonical", () => {
  const OFFICIAL_URL = "https://blog.example.com/official";
  const REWRITE_URL = "https://news.example.com/rewrite";

  /** The demoted aggregator canonical, its readers, and the `item_votes`
   * rows they left on it: two voted only there (must move), one voted on
   * both ids (collides on the `(item_id, user_id)` primary key). */
  function seeded(): DatabaseSync {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT, duplicate_of TEXT);
      CREATE TABLE item_votes (item_id TEXT NOT NULL, user_id TEXT NOT NULL,
        value INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY (item_id, user_id));
      CREATE TABLE notifications (channel TEXT NOT NULL, item_id TEXT NOT NULL,
        target TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'sent',
        posted_at INTEGER NOT NULL, PRIMARY KEY (channel, item_id));`);
    db.prepare("INSERT INTO items VALUES (?, 'published', NULL)").run("canon");
    // The official item's row lands earlier in the same batch.
    db.prepare("INSERT INTO items VALUES (?, 'published', NULL)").run("post");
    const vote = db.prepare("INSERT INTO item_votes VALUES (?, ?, ?, 1)");
    vote.run("canon", "only-demoted", 1);
    vote.run("canon", "also-only-demoted", 1);
    vote.run("canon", "both", -1);
    vote.run("post", "both", 1);
    return db;
  }

  it("moves the votes and leaves one row for a reader who voted on both ids", async () => {
    const db = seeded();
    const env = d1(db);

    await env.batch(
      demotedCanonicalStatements(
        env as unknown as D1Database,
        "canon",
        "post"
      ) as unknown as { run(): void }[]
    );

    expect(
      db
        .prepare(
          "SELECT item_id, user_id, value FROM item_votes ORDER BY user_id"
        )
        .all()
    ).toEqual([
      { item_id: "post", user_id: "also-only-demoted", value: 1 },
      // The canonical's own vote survives; the demoted duplicate is gone.
      { item_id: "post", user_id: "both", value: 1 },
      { item_id: "post", user_id: "only-demoted", value: 1 },
    ]);
    expect(
      db
        .prepare("SELECT COUNT(*) AS n FROM item_votes WHERE item_id = 'canon'")
        .get()
    ).toEqual({ n: 0 });
  });

  it("deletes the colliding votes before the move", () => {
    const sent: { sql: string; args: unknown[] }[] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => {
          sent.push({ sql, args });
          return {};
        },
      }),
    } as unknown as D1Database;

    demotedCanonicalStatements(db, "canon", "post");

    const deleteAt = sent.findIndex((s) =>
      s.sql.includes("DELETE FROM item_votes")
    );
    const moveAt = sent.findIndex((s) =>
      s.sql.includes("UPDATE item_votes SET")
    );
    // Order matters: moving first would either collide or, under
    // UPDATE OR IGNORE, strand the demoted row on an item nothing shows.
    expect(deleteAt).toBeGreaterThanOrEqual(0);
    expect(moveAt).toBeGreaterThan(deleteAt);
    expect(sent[deleteAt]?.args).toEqual(["canon", "post"]);
    const helper: { sql: string }[] = [];
    demotedVoteConflictDelete(
      {
        prepare: (sql: string) => ({
          bind: () => {
            helper.push({ sql });
            return {};
          },
        }),
      } as unknown as D1Database,
      "canon",
      "post"
    );
    expect(helper[0]?.sql).toBe(sent[deleteAt]?.sql);
  });

  it("ranks the new canonical on the votes it takes over", async () => {
    const now = Date.UTC(2026, 9, 1, 12);
    const nowSec = now / 1000;
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE items (id TEXT PRIMARY KEY, source_id TEXT,
        external_id TEXT, url TEXT, title TEXT, summary TEXT,
        published_at INTEGER, fetched_at INTEGER, points INTEGER,
        comments INTEGER, llm_relevance REAL, llm_importance REAL,
        llm_quality REAL, category TEXT, tags TEXT, rank_score REAL,
        status TEXT, llm_tokens INTEGER, duplicate_of TEXT, image_url TEXT,
        source_lang TEXT, media_manifest TEXT);
      CREATE TABLE item_votes (item_id TEXT NOT NULL, user_id TEXT NOT NULL,
        value INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY (item_id, user_id));
      CREATE TABLE notifications (channel TEXT NOT NULL, item_id TEXT NOT NULL,
        target TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'sent',
        posted_at INTEGER NOT NULL, PRIMARY KEY (channel, item_id));
      CREATE TABLE item_content_log (item_id TEXT, lang TEXT, field TEXT,
        before_text TEXT, after_text TEXT, reason TEXT, created_at INTEGER);`);
    db.prepare(
      `INSERT INTO items (id, source_id, url, title, published_at, points,
         comments, tags, rank_score, status, duplicate_of)
       VALUES ('canon', 'aggregator', ?, 'Story', ?, 0, 0, '[]', 1,
         'published', NULL)`
    ).run(REWRITE_URL, nowSec - 3 * 3600);
    const vote = db.prepare("INSERT INTO item_votes VALUES (?, ?, ?, 1)");
    // Net on the demoted id: +1 + 1 - 1 = 1.
    vote.run("canon", "only-demoted", 1);
    vote.run("canon", "also-only-demoted", 1);
    vote.run("canon", "both", -1);
    vote.run("post", "both", 1);

    const ctx = {
      env: { DB: d1(db) } as unknown as Env,
      step: { do: (_name: string, fn: () => Promise<unknown>) => fn() },
    } as unknown as IngestContext;

    await writeItems(ctx, {
      newRows: [
        {
          id: "post",
          source: { id: "official", type: "rss", config: "{}", enabled: 1 },
          item: {
            url: OFFICIAL_URL,
            title: "Story",
            summary: "The official post.",
            publishedAt: nowSec - 3600,
            sourceLang: "en",
          },
        },
      ],
      scored: new Map(),
      translated: new Map(),
      mergePlan: {
        merged: new Map(),
        demoted: new Map([["canon", "post"]]),
        canonicalUpdates: new Map([
          [
            "post",
            {
              isExisting: false,
              extraSources: [],
              extraTopics: [],
              maxPoints: 0,
              maxComments: 0,
              members: [],
            },
          ],
        ]),
      } satisfies MergePlan,
      canonicalTagsByItem: new Map(),
      now,
    });

    const stored = (
      db.prepare("SELECT rank_score FROM items WHERE id = 'post'").get() as {
        rank_score: number;
      }
    ).rank_score;
    const rankInput = {
      importance: 5,
      quality: 5,
      publishedAt: (nowSec - 3600) * 1000,
      now,
      category: "" as const,
      ...rankSignals([
        { sourceId: "official", points: 0, comments: 0, url: OFFICIAL_URL },
      ]),
    };
    // The batch moves +1 of net votes onto this row after the re-rank read
    // D1 and skipped the new id, so the stored score has to carry it.
    expect(stored).toBeCloseTo(rankScore({ ...rankInput, voteNet: 1 }), 6);
    expect(stored).not.toBeCloseTo(rankScore(rankInput), 6);
    expect(
      db
        .prepare("SELECT COUNT(*) AS n FROM item_votes WHERE item_id = 'canon'")
        .get()
    ).toEqual({ n: 0 });
  });
});

describe("RERANK_UPDATE_SQL writes only moved scores", () => {
  // D1 bills every row an UPDATE touches; ~400 rows every 30 minutes would
  // burn the free write quota on rows whose rank did not change.
  function changes(db: DatabaseSync, rows: { id: string; r: number }[]) {
    return Number(
      db.prepare(RERANK_UPDATE_SQL).run(JSON.stringify(rows)).changes
    );
  }

  it("skips equal scores and writes moved and unscored rows", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE items (id TEXT PRIMARY KEY, rank_score REAL)");
    db.exec(
      "INSERT INTO items VALUES ('same', 1.5), ('moved', 2), ('none', NULL)"
    );
    expect(
      changes(db, [
        { id: "same", r: 1.5 },
        { id: "moved", r: 1.75 },
        { id: "none", r: 0 },
      ])
    ).toBe(2);
    expect(
      db.prepare("SELECT id, rank_score FROM items ORDER BY id").all()
    ).toEqual([
      { id: "moved", rank_score: 1.75 },
      { id: "none", rank_score: 0 },
      { id: "same", rank_score: 1.5 },
    ]);
  });

  it("a second pass over unchanged scores writes nothing", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE items (id TEXT PRIMARY KEY, rank_score REAL)");
    db.exec("INSERT INTO items VALUES ('a', 0.1)");
    expect(changes(db, [{ id: "a", r: 0.1 + 1e-12 }])).toBe(0);
  });
});

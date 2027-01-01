import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import {
  getDayArchive,
  getFeed,
  getItemsByIds,
  itemSelectSql,
} from "../../src/lib/feed-queries.js";
import { getPublicDigest } from "../../src/lib/public-queries.js";
import { getStory } from "../../src/lib/story-queries.js";
import { READ_ROW_CAP, recordRead, STORY_VIEWS_SQL, utcDay } from "../reads.js";

const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../migrations"
);

const migrationFiles = readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .sort();

class SqliteD1 {
  constructor(readonly db: DatabaseSync) {}

  prepare(sql: string) {
    const statement = this.db.prepare(sql);
    let args: never[] = [];
    const prepared = {
      reads: /^\s*(SELECT|WITH)/i.test(sql),
      bind: (...next: unknown[]) => {
        args = next as never[];
        return prepared;
      },
      all: async () => ({ results: statement.all(...args) as unknown[] }),
      first: async () => statement.get(...args) ?? null,
      run: async () => {
        const result = statement.run(...args);
        return { success: true, meta: { changes: Number(result.changes) } };
      },
    };
    return prepared;
  }

  async batch(
    statements: Array<{
      all: () => Promise<unknown>;
      run: () => Promise<{ meta: unknown }>;
      reads: boolean;
    }>
  ) {
    const results: unknown[] = [];
    for (const statement of statements) {
      results.push(await (statement.reads ? statement.all() : statement.run()));
    }
    return results as Array<{ results: unknown[] }>;
  }
}

const publishedAt = Math.floor(Date.now() / 1000) - 600;
const day = utcDay(Date.now());
const id = (n: number) => n.toString(16).padStart(64, "0");

function applyMigrations(raw: DatabaseSync, before?: (file: string) => void) {
  for (const file of migrationFiles) {
    before?.(file);
    raw.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
  }
}

function openDb() {
  const raw = new DatabaseSync(":memory:");
  applyMigrations(raw);
  return { raw, db: new SqliteD1(raw) as unknown as D1Database };
}

function addStory(
  raw: DatabaseSync,
  storyId: string,
  sourceId: string,
  rank = 1,
  at = publishedAt
) {
  raw
    .prepare(
      `INSERT INTO items (id, source_id, url, title, published_at, fetched_at,
         points, comments, rank_score, status, tags, source_lang, category)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 'published', '[]', 'en', 'Models')`
    )
    .run(
      storyId,
      sourceId,
      `https://news.test/${storyId}`,
      `Story ${storyId.slice(-4)}`,
      at,
      at,
      rank
    );
}

function storedOpens(raw: DatabaseSync, storyId: string) {
  const row = raw
    .prepare("SELECT opens FROM item_opens WHERE item_id = ?")
    .get(storyId) as { opens: number } | undefined;
  return row?.opens ?? 0;
}

function viewsOf(raw: DatabaseSync, storyId: string) {
  return (
    raw
      .prepare(`SELECT ${STORY_VIEWS_SQL} AS views FROM items i WHERE i.id = ?`)
      .get(storyId) as { views: number }
  ).views;
}

describe("story view counts", () => {
  let raw: DatabaseSync;
  let db: D1Database;

  beforeEach(() => {
    ({ raw, db } = openDb());
  });

  it("adds one human open once, and a person still counts past the ranking cap", async () => {
    addStory(raw, id(1), "hn");
    const read = {
      itemId: id(1),
      kind: "open" as const,
      channel: "web" as const,
    };
    expect(await recordRead(db, read, day)).toBe("counted");
    expect(storedOpens(raw, id(1))).toBe(0);
    expect(await recordRead(db, { ...read, signal: "upgrade" }, day)).toBe(
      "counted"
    );
    expect(storedOpens(raw, id(1))).toBe(1);
    expect(
      raw.prepare("SELECT count FROM item_reads WHERE item_id = ?").get(id(1))
    ).toEqual({ count: 1 });
    expect(await recordRead(db, { ...read, signal: "upgrade" }, day)).toBe(
      "counted"
    );
    expect(storedOpens(raw, id(1))).toBe(1);

    addStory(raw, id(2), "ars");
    raw
      .prepare(
        `INSERT INTO item_reads (item_id, day, channel, kind, count)
         VALUES (?, ?, 'web', 'open', ?)`
      )
      .run(id(2), day, READ_ROW_CAP);
    expect(storedOpens(raw, id(2))).toBe(0);
    expect(
      await recordRead(
        db,
        { itemId: id(2), kind: "open", channel: "web", signal: "act" },
        day
      )
    ).toBe("capped");
    expect(storedOpens(raw, id(2))).toBe(1);
  });

  it("ignores an outbound click and adds app and extension opens to the same total", async () => {
    addStory(raw, id(1), "hn");
    await recordRead(
      db,
      { itemId: id(1), kind: "outbound", channel: "web" },
      day
    );
    expect(storedOpens(raw, id(1))).toBe(0);
    await recordRead(db, { itemId: id(1), kind: "open", channel: "ios" }, day);
    await recordRead(
      db,
      { itemId: id(1), kind: "open", channel: "extension" },
      day
    );
    expect(storedOpens(raw, id(1))).toBe(2);
  });

  it("counts a merged story on the survivor, and puts the opens back if it is split", async () => {
    addStory(raw, id(1), "hn");
    addStory(raw, id(2), "ars");
    await recordRead(
      db,
      { itemId: id(1), kind: "open", channel: "web", signal: "act" },
      day
    );
    await recordRead(db, { itemId: id(2), kind: "open", channel: "ios" }, day);
    raw
      .prepare(
        "UPDATE items SET status = 'merged', duplicate_of = ? WHERE id = ?"
      )
      .run(id(1), id(2));
    expect(viewsOf(raw, id(1))).toBe(2);
    expect(
      (await getFeed(db)).days.flatMap((group) =>
        group.items.map((item) => item.id)
      )
    ).not.toContain(id(2));

    raw
      .prepare(
        "UPDATE items SET status = 'published', duplicate_of = NULL WHERE id = ?"
      )
      .run(id(2));
    expect(viewsOf(raw, id(1))).toBe(1);
    expect(viewsOf(raw, id(2))).toBe(1);
  });

  it("follows members when their canonical is itself merged into a new story", () => {
    addStory(raw, id(1), "hn");
    addStory(raw, id(2), "ars");
    addStory(raw, id(3), "verge");
    raw
      .prepare(`INSERT INTO item_opens (item_id, opens) VALUES (?, 1), (?, 3)`)
      .run(id(1), id(2));
    raw
      .prepare(
        "UPDATE items SET status = 'merged', duplicate_of = ? WHERE id = ?"
      )
      .run(id(1), id(2));
    raw
      .prepare(
        "UPDATE items SET duplicate_of = ? WHERE status = 'merged' AND duplicate_of = ?"
      )
      .run(id(3), id(1));
    raw
      .prepare(
        "UPDATE items SET status = 'merged', duplicate_of = ? WHERE id = ?"
      )
      .run(id(3), id(1));
    expect(viewsOf(raw, id(3))).toBe(4);
  });

  it("leaves views off a story nobody opened, and shows it on every public read", async () => {
    addStory(raw, id(1), "hn", 2);
    addStory(raw, id(2), "ars", 1);
    await recordRead(
      db,
      { itemId: id(1), kind: "open", channel: "web", signal: "act" },
      day
    );

    const feed = await getFeed(db, { detail: false });
    const feedItems = feed.days.flatMap((group) => group.items);
    const opened = feedItems.find((item) => item.id === id(1));
    const quiet = feedItems.find((item) => item.id === id(2));
    expect(opened?.views).toBe(1);
    expect(quiet).not.toHaveProperty("views");
    expect(JSON.stringify(feed)).not.toContain("read_count");

    const date = feed.days[0]?.date ?? "";
    const archive = await getDayArchive(db, date);
    expect(archive.day?.items.find((item) => item.id === id(1))?.views).toBe(1);
    expect(
      archive.day?.items.find((item) => item.id === id(2))
    ).not.toHaveProperty("views");

    expect((await getStory(db, id(1)))?.views).toBe(1);
    expect(await getStory(db, id(2))).not.toHaveProperty("views");

    const byId = await getItemsByIds(db, [id(1), id(2)]);
    expect(byId.map((item) => item.views)).toEqual([1, undefined]);

    const digest = await getPublicDigest(db);
    expect(digest.stories.find((story) => story.id === id(1))?.views).toBe(1);
    expect(
      digest.stories.find((story) => story.id === id(2))
    ).not.toHaveProperty("views");
  });

  it("shows an old open in views and does not let it outrank a story opened today", async () => {
    const at = publishedAt;
    addStory(raw, id(1), "hn", 5, at);
    addStory(raw, id(2), "ars", 5, at);
    raw
      .prepare(
        `INSERT INTO item_reads (item_id, day, channel, kind, count)
         VALUES (?, date('now', '-10 days'), 'web', 'open', 500)`
      )
      .run(id(1));
    raw
      .prepare("INSERT INTO item_opens (item_id, opens) VALUES (?, 500)")
      .run(id(1));
    await recordRead(
      db,
      { itemId: id(2), kind: "open", channel: "web", signal: "act" },
      day
    );
    await recordRead(db, { itemId: id(2), kind: "open", channel: "ios" }, day);
    await recordRead(
      db,
      { itemId: id(2), kind: "open", channel: "extension" },
      day
    );

    const ordered = (
      await getFeed(db, { readOrder: true, detail: false })
    ).days.flatMap((group) => group.items);
    expect(ordered.map((item) => item.id)).toEqual([id(2), id(1)]);
    expect(ordered[0]?.views).toBe(3);
    expect(ordered[1]?.views).toBe(500);
  });

  it("reads the total by primary key, not by scanning item_reads", () => {
    const sql = `${itemSelectSql({ reads: false, detail: false, views: true })} AND i.id = ?`;
    const plan = raw
      .prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .all(id(1))
      .map((row) => String((row as { detail: string }).detail))
      .join("\n");
    expect(plan).not.toMatch(/item_reads/);
    expect(plan).toContain("item_opens");
    expect(plan).toMatch(/idx_items_merged_members/);
  });
});

describe("item_opens migration", () => {
  it("does not copy old item_reads, and a later human open adds one", async () => {
    const raw = new DatabaseSync(":memory:");
    applyMigrations(raw, (file) => {
      if (file !== "0123_item_opens.sql") return;
      addStory(raw, id(1), "hn");
      addStory(raw, id(2), "ars");
      raw
        .prepare(
          `INSERT INTO item_reads (item_id, day, channel, kind, count) VALUES
           (?, '2026-01-01', 'web', 'open', 4),
           (?, '2026-01-02', 'telegram', 'open', 1),
           (?, '2026-01-01', 'web', 'outbound', 9),
           (?, '2026-01-01', 'ios', 'open', 2)`
        )
        .run(id(1), id(1), id(1), id(2));
    });
    const db = new SqliteD1(raw) as unknown as D1Database;
    expect(storedOpens(raw, id(1))).toBe(0);
    expect(storedOpens(raw, id(2))).toBe(0);
    expect(viewsOf(raw, id(1))).toBe(0);

    expect(
      await recordRead(
        db,
        { itemId: id(1), kind: "open", channel: "web", signal: "act" },
        day
      )
    ).toBe("counted");
    expect(storedOpens(raw, id(1))).toBe(1);
    expect(storedOpens(raw, id(2))).toBe(0);
  });
});

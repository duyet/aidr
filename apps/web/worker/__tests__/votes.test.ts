import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  RANK_SIGNAL_COLUMNS,
  RANK_SIGNAL_COLUMNS_ONE,
  RANK_SIGNAL_JOIN,
  rankScore,
} from "../ranking.js";
import { applyVote, listReaderVotes, nextVote, setVote } from "../votes.js";
import { ITEM_TAGS_SQL } from "./item-tags-schema.js";

const ITEM = "a".repeat(64);
const OTHER = "b".repeat(64);
const NOW = Date.UTC(2026, 9, 4, 12);

function d1(db: DatabaseSync): D1Database {
  return {
    async batch(
      statements: { all(): Promise<unknown>; run(): Promise<unknown> }[]
    ) {
      const out: unknown[] = [];
      for (const statement of statements) {
        out.push(
          (statement as { isRead?: boolean }).isRead
            ? await statement.all()
            : await statement.run()
        );
      }
      return out;
    },
    prepare(sql: string) {
      let args: unknown[] = [];
      const stmt = {
        isRead: /^\s*select/i.test(sql),
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        async first<T>() {
          return (
            (db.prepare(sql).get(...(args as never[])) as T | undefined) ?? null
          );
        },
        async all<T>() {
          return { results: db.prepare(sql).all(...(args as never[])) as T[] };
        },
        async run() {
          db.prepare(sql).run(...(args as never[]));
          return { success: true };
        },
      };
      return stmt;
    },
  } as unknown as D1Database;
}

function seed() {
  const db = new DatabaseSync(":memory:");
  db.exec(ITEM_TAGS_SQL);
  db.exec(`CREATE TABLE items (
      id TEXT PRIMARY KEY, status TEXT, published_at INTEGER,
      llm_importance REAL, llm_quality REAL, category TEXT, rank_score REAL,
      source_id TEXT, points INTEGER, comments INTEGER, url TEXT,
      duplicate_of TEXT);
    CREATE TABLE item_votes (
      item_id TEXT NOT NULL, user_id TEXT NOT NULL,
      value INTEGER NOT NULL CHECK (value IN (1, -1)),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (item_id, user_id))`);
  const add = db.prepare(
    `INSERT INTO items VALUES (?, 'published', ?, 8, 8, 'Models', 1, 'hn', 10, 0, ?, NULL)`
  );
  const published = Math.floor(NOW / 1000) - 3600;
  add.run(ITEM, published, "https://example.com/a");
  add.run(OTHER, published, "https://example.com/b");
  return { db, published };
}

function stored(db: DatabaseSync, id: string) {
  return db.prepare("SELECT rank_score FROM items WHERE id = ?").get(id) as {
    rank_score: number;
  };
}

function expected(published: number, voteNet: number) {
  return rankScore({
    importance: 8,
    quality: 8,
    points: 10,
    comments: 0,
    voteNet,
    sourceCount: 1,
    publishedAt: published * 1000,
    now: NOW,
    category: "Models",
  });
}

describe("nextVote", () => {
  it("clears the same button and replaces the other one", () => {
    expect(nextVote(null, 1)).toBe(1);
    expect(nextVote(1, 1)).toBeNull();
    expect(nextVote(1, -1)).toBe(-1);
    expect(nextVote(-1, -1)).toBeNull();
    expect(nextVote(-1, 1)).toBe(1);
  });
});

describe("RANK_SIGNAL_COLUMNS_ONE", () => {
  it("returns the same rank signals as the grouped join the bulk re-rank uses", () => {
    const { db } = seed();
    db.exec(`INSERT INTO items VALUES ('${"c".repeat(64)}', 'merged', 1, 5, 5, 'Models', 0, 'x', 99, 7, 'https://m/1', '${ITEM}');
      INSERT INTO items VALUES ('${"d".repeat(64)}', 'merged', 1, 5, 5, 'Models', 0, 'hn', 3, 50, 'https://m/2', '${ITEM}');
      INSERT INTO item_votes VALUES ('${ITEM}', 'u1', 1, 1), ('${ITEM}', 'u2', 1, 1), ('${ITEM}', 'u3', -1, 1)`);
    const members = (json: string) =>
      (JSON.parse(json) as unknown[]).map((m) => JSON.stringify(m)).sort();
    for (const id of [ITEM, OTHER]) {
      const one = db
        .prepare(
          `SELECT ${RANK_SIGNAL_COLUMNS_ONE} FROM items WHERE items.id = ?`
        )
        .get(id) as Record<string, never>;
      const all = db
        .prepare(
          `SELECT ${RANK_SIGNAL_COLUMNS} FROM items ${RANK_SIGNAL_JOIN} WHERE items.id = ?`
        )
        .get(id) as Record<string, never>;
      expect(one.vote_net).toBe(id === ITEM ? 1 : 0);
      expect(members(one.merged_members)).toEqual(members(all.merged_members));
      expect({ ...one, merged_members: 0 }).toEqual({
        ...all,
        merged_members: 0,
      });
    }
  });
});

describe("applyVote", () => {
  it("keeps one row per user, and each save recomputes rank_score", async () => {
    const { db, published } = seed();
    const database = d1(db);
    const up = await applyVote(database, {
      itemId: ITEM,
      userId: "user_a",
      value: 1,
      nowMs: NOW,
    });
    expect(up).toMatchObject({ ok: true, myVote: 1, voteNet: 1 });
    expect(stored(db, ITEM).rank_score).toBeCloseTo(expected(published, 1), 6);
    expect(stored(db, ITEM).rank_score).toBeGreaterThan(expected(published, 0));

    const cleared = await applyVote(database, {
      itemId: ITEM,
      userId: "user_a",
      value: 1,
      nowMs: NOW,
    });
    expect(cleared).toMatchObject({ ok: true, myVote: 0, voteNet: 0 });
    expect(stored(db, ITEM).rank_score).toBeCloseTo(expected(published, 0), 6);
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM item_votes").get() as { n: number }
    ).toEqual({ n: 0 });

    await applyVote(database, {
      itemId: ITEM,
      userId: "user_a",
      value: 1,
      nowMs: NOW,
    });
    const down = await applyVote(database, {
      itemId: ITEM,
      userId: "user_a",
      value: -1,
      nowMs: NOW,
    });
    expect(down).toMatchObject({ ok: true, myVote: -1, voteNet: -1 });
    expect(stored(db, ITEM).rank_score).toBeCloseTo(expected(published, -1), 6);
    expect(stored(db, ITEM).rank_score).toBeLessThan(expected(published, 0));
    expect(
      db.prepare("SELECT value FROM item_votes WHERE user_id = 'user_a'").all()
    ).toEqual([{ value: -1 }]);

    const other = await applyVote(database, {
      itemId: ITEM,
      userId: "user_b",
      value: 1,
      nowMs: NOW,
    });
    expect(other).toMatchObject({ ok: true, myVote: 1, voteNet: 0 });
    expect(stored(db, ITEM).rank_score).toBeCloseTo(expected(published, 0), 6);
    expect(stored(db, OTHER).rank_score).toBe(1);

    const listed = await listReaderVotes(database, "user_a", [ITEM, OTHER]);
    expect(listed.votes).toEqual({ [ITEM]: -1 });
    expect(listed.nets[ITEM]).toBe(0);
    expect(listed.nets[OTHER]).toBeUndefined();
  });

  it("does not store a vote on a story that is not published", async () => {
    const { db } = seed();
    db.prepare("UPDATE items SET status = 'rejected' WHERE id = ?").run(ITEM);
    const result = await applyVote(d1(db), {
      itemId: ITEM,
      userId: "user_a",
      value: 1,
      nowMs: NOW,
    });
    expect(result).toEqual({ ok: false, error: "Story not found" });
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM item_votes").get() as { n: number }
    ).toEqual({ n: 0 });
  });
});

describe("setVote", () => {
  const set = (
    database: D1Database,
    desired: -1 | 0 | 1,
    userId = "user_a",
    itemId = ITEM
  ) => setVote(database, { itemId, userId, desired, nowMs: NOW });

  it("keeps +1 when the same request is sent twice (a retry must not un-like)", async () => {
    const { db, published } = seed();
    const database = d1(db);
    await set(database, 1);
    const again = await set(database, 1);
    expect(again).toMatchObject({ ok: true, myVote: 1, voteNet: 1 });
    expect(stored(db, ITEM).rank_score).toBeCloseTo(expected(published, 1), 6);
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM item_votes").get() as { n: number }
    ).toEqual({ n: 1 });
  });

  it("clears the vote on 0 and stays cleared when 0 is sent again", async () => {
    const { db, published } = seed();
    const database = d1(db);
    await set(database, 1);
    expect(await set(database, 0)).toMatchObject({ myVote: 0, voteNet: 0 });
    expect(await set(database, 0)).toMatchObject({ myVote: 0, voteNet: 0 });
    expect(stored(db, ITEM).rank_score).toBeCloseTo(expected(published, 0), 6);
  });

  it("replaces a downvote with a like", async () => {
    const { db } = seed();
    const database = d1(db);
    await set(database, -1);
    expect(await set(database, 1)).toMatchObject({ myVote: 1, voteNet: 1 });
  });

  it("refuses an unpublished story and an invalid value", async () => {
    const { db } = seed();
    db.prepare("UPDATE items SET status = 'rejected' WHERE id = ?").run(ITEM);
    expect(await set(d1(db), 1)).toEqual({
      ok: false,
      error: "Story not found",
    });
    expect(await set(d1(db), 2 as 1, "user_a", OTHER)).toEqual({
      ok: false,
      error: "Invalid vote",
    });
  });
});

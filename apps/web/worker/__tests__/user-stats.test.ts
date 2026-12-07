import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { userStats } from "../user-stats.js";

function d1(db: DatabaseSync): Pick<D1Database, "prepare"> {
  return {
    prepare(sql: string) {
      let args: (string | number | null)[] = [];
      const stmt = {
        bind(...values: (string | number | null)[]) {
          args = values;
          return stmt;
        },
        async first() {
          return db.prepare(sql).get(...args) ?? null;
        },
        async all() {
          return { results: db.prepare(sql).all(...args) };
        },
      };
      return stmt;
    },
  } as unknown as Pick<D1Database, "prepare">;
}

const NOW = Date.UTC(2026, 11, 7, 12);
const DAY = 86_400;

function seed(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE clerk_users (id TEXT PRIMARY KEY, email TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
    CREATE TABLE item_votes (item_id TEXT, user_id TEXT, value INTEGER, updated_at INTEGER, PRIMARY KEY (item_id, user_id));
    CREATE TABLE subscribers (email TEXT PRIMARY KEY, lang TEXT, frequency TEXT, digest_size INTEGER, confirmed INTEGER);
  `);
  const now = NOW / 1000;
  db.exec(`
    INSERT INTO clerk_users VALUES ('a', NULL, ${now - DAY}, 0, NULL), ('b', NULL, ${now - 30 * DAY}, 0, NULL), ('c', NULL, ${now - DAY}, 0, ${now});
    INSERT INTO item_votes VALUES ('s1','a',1,0), ('s2','a',1,0), ('s3','a',-1,0), ('s1','b',1,0);
    INSERT INTO subscribers VALUES ('x','en','daily',5,1), ('y','en','daily',5,0), ('z','vi','weekly',10,1);
  `);
  return db;
}

describe("userStats", () => {
  it("counts live accounts only, so a deleted account is not a signup", async () => {
    const { accounts } = await userStats(d1(seed()), NOW);
    expect(accounts.total).toBe(3);
    expect(accounts.live).toBe(2);
    expect(accounts.signupsLast7Days).toBe(1);
  });

  it("separates how many votes from how many people voted", async () => {
    const { votes } = await userStats(d1(seed()), NOW);
    expect(votes).toEqual({ total: 4, voters: 2, up: 3, down: 1 });
  });

  it("groups subscribers by the settings they chose", async () => {
    const { subscribers } = await userStats(d1(seed()), NOW);
    expect(subscribers.total).toBe(3);
    expect(subscribers.confirmed).toBe(2);
    expect(subscribers.settings).toContainEqual({
      lang: "en",
      frequency: "daily",
      digestSize: 5,
      count: 2,
    });
  });
});

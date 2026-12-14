import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";

const verify = vi.hoisted(() => vi.fn());
vi.mock("../../../worker/admin/clerk.js", () => ({
  verifyClerkToken: verify,
}));

import { ITEM_TAGS_SQL } from "../../../worker/__tests__/item-tags-schema.js";
import { Route } from "./votes";

type Handler = (args: {
  request: Request;
  context: unknown;
}) => Promise<Response>;
const handlers = (
  Route.options.server as unknown as {
    handlers: { PUT: Handler; GET: Handler };
  }
).handlers;

const ITEM = `ab12cd34${"e".repeat(56)}`;
const TWIN = `ab12cd34${"f".repeat(56)}`;
const OTHER = `99${"1".repeat(62)}`;
const SIGNED_IN = { Authorization: ["Bear", "er t.o.k"].join("") };

function d1(db: DatabaseSync): D1Database {
  return {
    async batch(
      statements: { all(): Promise<unknown>; run(): Promise<unknown> }[]
    ) {
      const out: unknown[] = [];
      for (const s of statements) {
        out.push(
          (s as { isRead?: boolean }).isRead ? await s.all() : await s.run()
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
  db.exec(ITEM_TAGS_SQL);
  const add = db.prepare(
    "INSERT INTO items VALUES (?, 'published', 1, 8, 8, 'Models', 1, 'hn', 10, 0, ?, NULL)"
  );
  add.run(ITEM, "https://example.com/a");
  add.run(TWIN, "https://example.com/t");
  add.run(OTHER, "https://example.com/b");
  return { db, DB: d1(db) };
}

const put = (
  env: Record<string, unknown>,
  body: unknown,
  headers: Record<string, string> = SIGNED_IN
) =>
  handlers.PUT({
    request: new Request("https://aidr.today/api/votes", {
      method: "PUT",
      headers,
      body: JSON.stringify(body),
    }),
    context: { env },
  });

const get = (
  env: Record<string, unknown>,
  ids: string,
  headers: Record<string, string> = SIGNED_IN
) =>
  handlers.GET({
    request: new Request(`https://aidr.today/api/votes?ids=${ids}`, {
      headers,
    }),
    context: { env },
  });

beforeEach(() => {
  verify.mockReset();
  verify.mockResolvedValue({ sub: "user_1", iss: "x", exp: 1 });
});

describe("/api/votes", () => {
  it("answers 401 without a token and never touches a vote", async () => {
    const { db, DB } = seed();
    const res = await put({ DB }, { item_id: OTHER, value: 1 }, {});
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "sign_in_required" });
    expect(verify).not.toHaveBeenCalled();
    expect(db.prepare("SELECT COUNT(*) AS n FROM item_votes").get()).toEqual({
      n: 0,
    });
  });

  it("answers 401 when the token does not verify", async () => {
    verify.mockResolvedValue(null);
    const { DB } = seed();
    expect((await put({ DB }, { item_id: OTHER, value: 1 })).status).toBe(401);
  });

  it("stores +1 for the account and answers private, no-store", async () => {
    const { db, DB } = seed();
    const res = await put({ DB }, { item_id: OTHER, value: 1 });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await res.json()).toEqual({
      item_id: OTHER,
      my_vote: 1,
      vote_net: 1,
    });
    expect(db.prepare("SELECT user_id, value FROM item_votes").all()).toEqual([
      { user_id: "user_1", value: 1 },
    ]);
  });

  it("is idempotent: the same PUT twice leaves the like in place, 0 clears it", async () => {
    const { DB } = seed();
    await put({ DB }, { item_id: OTHER, value: 1 });
    const again = await put({ DB }, { item_id: OTHER, value: 1 });
    expect(await again.json()).toMatchObject({ my_vote: 1, vote_net: 1 });
    const cleared = await put({ DB }, { item_id: OTHER, value: 0 });
    expect(await cleared.json()).toMatchObject({ my_vote: 0, vote_net: 0 });
  });

  it("resolves an 8-character id to the full id", async () => {
    const { DB } = seed();
    const res = await put({ DB }, { item_id: "99111111", value: 1 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ item_id: OTHER });
  });

  it("answers 404 for an ambiguous or unknown prefix", async () => {
    const { db, DB } = seed();
    expect((await put({ DB }, { item_id: "ab12cd34", value: 1 })).status).toBe(
      404
    );
    expect((await put({ DB }, { item_id: "deadbeef", value: 1 })).status).toBe(
      404
    );
    expect(db.prepare("SELECT COUNT(*) AS n FROM item_votes").get()).toEqual({
      n: 0,
    });
  });

  it("answers 400 for a bad id or value", async () => {
    const { DB } = seed();
    expect((await put({ DB }, { item_id: "zz", value: 1 })).status).toBe(400);
    expect((await put({ DB }, { item_id: OTHER, value: 2 })).status).toBe(400);
  });

  it("answers 429 from the limiter, keyed on the user id", async () => {
    const { db, DB } = seed();
    const limit = vi.fn().mockResolvedValue({ success: false });
    const res = await put(
      { DB, VOTE_LIMITER: { limit } },
      { item_id: OTHER, value: 1 }
    );
    expect(res.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: "user_1" });
    expect(db.prepare("SELECT COUNT(*) AS n FROM item_votes").get()).toEqual({
      n: 0,
    });
  });

  it("GET maps votes and nets back to the ids as sent", async () => {
    const { DB } = seed();
    await put({ DB }, { item_id: OTHER, value: 1 });
    const res = await get({ DB }, `99111111,${ITEM},deadbeef`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      votes: { "99111111": 1 },
      nets: { "99111111": 1 },
    });
  });

  it("GET needs a token and at most 90 ids", async () => {
    const { DB } = seed();
    expect((await get({ DB }, OTHER, {})).status).toBe(401);
    const many = Array.from({ length: 91 }, (_, i) =>
      i.toString(16).padStart(8, "0")
    ).join(",");
    expect((await get({ DB }, many)).status).toBe(400);
  });
});

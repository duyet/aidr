import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  decideMediaReport,
  listMediaReports,
  MAX_REPORTS_PER_IP_PER_DAY,
  parseMediaReport,
} from "../media-reports.js";

const ITEM = "a".repeat(64);
const PICTURE = "https://example.com/picture.jpg";
const NOW = Date.UTC(2026, 11, 10, 5);

/** Real SQLite with the real migration, behind the slice of D1 the code uses. */
function database() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(
    "CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT, title TEXT, url TEXT)"
  );
  raw.exec(
    readFileSync(
      new URL("../../migrations/0087_media_reports.sql", import.meta.url),
      "utf8"
    )
  );
  raw
    .prepare("INSERT INTO items VALUES (?, 'published', 'A story', ?)")
    .run(ITEM, "https://example.com/story");
  const statement = (sql: string, args: never[] = []) => ({
    bind: (...next: never[]) => statement(sql, next),
    first: async () => raw.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: raw.prepare(sql).all(...args) }),
    run: async () => ({
      meta: { changes: Number(raw.prepare(sql).run(...args).changes) },
    }),
  });
  const db = { prepare: (sql: string) => statement(sql) } as never;
  const count = () =>
    (
      raw.prepare("SELECT COUNT(*) AS n FROM media_reports").get() as {
        n: number;
      }
    ).n;
  return { db, count };
}

const APP = new Headers({ "X-AIDR-Client": "ios/0.1.24+348" });

function body(over: Record<string, unknown> = {}) {
  return JSON.stringify({
    item_id: ITEM,
    kind: "image",
    url: PICTURE,
    ...over,
  });
}

describe("parseMediaReport", () => {
  it("takes a story id, a known kind and an http(s) URL", () => {
    expect(parseMediaReport(body())).toEqual({
      itemId: ITEM,
      kind: "image",
      url: PICTURE,
    });
  });

  it.each([
    ["not JSON", "{"],
    ["an id that is not a story id", body({ item_id: "../x" })],
    ["an unknown kind", body({ kind: "audio" })],
    ["a javascript: URL", body({ url: "javascript:alert(1)" })],
    [
      "a URL over 2048 characters",
      body({ url: `https://e.x/${"a".repeat(2048)}` }),
    ],
  ])("refuses %s", (_name, raw) => {
    expect(parseMediaReport(raw)).toBeNull();
  });
});

describe("decideMediaReport", () => {
  it("stores one row per reader and picture: a second tap adds nothing (defect: one reader inflates a report)", async () => {
    const { db, count } = database();
    const input = {
      headers: APP,
      ip: "198.51.100.7",
      body: body(),
      db,
      now: NOW,
    };
    expect(await decideMediaReport(input)).toBe(204);
    expect(await decideMediaReport(input)).toBe(204);
    expect(count()).toBe(1);
  });

  it("never stores the raw IP", async () => {
    const { db } = database();
    await decideMediaReport({
      headers: APP,
      ip: "198.51.100.7",
      body: body(),
      db,
      now: Date.now(),
    });
    const { reports } = await listMediaReports({ DB: db } as never, 7);
    expect(JSON.stringify(reports)).not.toContain("198.51.100.7");
  });

  it("caps one IP a day, so a script cannot flood the owner's list", async () => {
    const { db, count } = database();
    for (let i = 0; i < MAX_REPORTS_PER_IP_PER_DAY; i++) {
      const status = await decideMediaReport({
        headers: APP,
        ip: "198.51.100.7",
        body: body({ url: `https://example.com/${i}.jpg` }),
        db,
        now: NOW,
      });
      expect(status).toBe(204);
    }
    const over = await decideMediaReport({
      headers: APP,
      ip: "198.51.100.7",
      body: body({ url: "https://example.com/over.jpg" }),
      db,
      now: NOW,
    });
    expect(over).toBe(429);
    expect(count()).toBe(MAX_REPORTS_PER_IP_PER_DAY);
    // Another reader is not blocked by the first one's cap.
    expect(
      await decideMediaReport({
        headers: APP,
        ip: "203.0.113.9",
        body: body(),
        db,
        now: NOW,
      })
    ).toBe(204);
  });

  it("drops a request that is not from the app, without storing it", async () => {
    const { db, count } = database();
    const browser = new Headers({ "User-Agent": "Mozilla/5.0" });
    expect(
      await decideMediaReport({
        headers: browser,
        ip: "198.51.100.7",
        body: body(),
        db,
        now: NOW,
      })
    ).toBe(204);
    expect(count()).toBe(0);
  });

  it("answers 404 for a story that is not published and 400 for a bad body", async () => {
    const { db, count } = database();
    const base = { headers: APP, ip: "198.51.100.7", db, now: NOW };
    expect(
      await decideMediaReport({
        ...base,
        body: body({ item_id: "b".repeat(64) }),
      })
    ).toBe(404);
    expect(await decideMediaReport({ ...base, body: "{" })).toBe(400);
    expect(count()).toBe(0);
  });
});

describe("listMediaReports", () => {
  it("groups readers per picture, with the story's title", async () => {
    const { db } = database();
    for (const ip of ["198.51.100.7", "203.0.113.9"]) {
      await decideMediaReport({
        headers: APP,
        ip,
        body: body(),
        db,
        now: Date.now(),
      });
    }
    const { days, reports } = await listMediaReports(
      { DB: db } as never,
      undefined
    );
    expect(days).toBe(7);
    expect(reports).toEqual([
      expect.objectContaining({
        item_id: ITEM,
        kind: "image",
        media_url: PICTURE,
        reports: 2,
        title: "A story",
      }),
    ]);
  });
});

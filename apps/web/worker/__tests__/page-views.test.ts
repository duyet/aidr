import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { pageViewsFrom } from "../../src/lib/audience-queries.js";
import { decidePageView, PAGE_VIEWS_SQL } from "../pageview.js";
import { decideRead, READ_ROW_CAP } from "../reads.js";

const ITEM = "a".repeat(64);
const IP = "198.51.100.7";
const DAY = "2026-10-16";
const BROWSER =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

function d1(db: DatabaseSync): D1Database {
  return {
    prepare(sql: string) {
      let args: unknown[] = [];
      const stmt = {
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
          const { changes } = db.prepare(sql).run(...(args as never[]));
          return { success: true, meta: { changes: Number(changes) } };
        },
      };
      return stmt;
    },
  } as unknown as D1Database;
}

function seed() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(
    "CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT, duplicate_of TEXT)"
  );
  raw.exec(
    readFileSync(
      new URL("../../migrations/0065_item_reads.sql", import.meta.url),
      "utf8"
    )
  );
  raw.exec(
    readFileSync(
      new URL("../../migrations/0123_item_opens.sql", import.meta.url),
      "utf8"
    )
  );
  raw.prepare("INSERT INTO items VALUES (?, 'published', NULL)").run(ITEM);
  return { raw, db: d1(raw) };
}

function classes(raw: DatabaseSync, itemId: string) {
  return raw
    .prepare(
      "SELECT class, opens FROM item_open_classes WHERE item_id = ? ORDER BY class"
    )
    .all(itemId);
}

function views(raw: DatabaseSync, itemId: string) {
  const row = raw
    .prepare("SELECT opens FROM item_opens WHERE item_id = ?")
    .get(itemId) as { opens: number } | undefined;
  return row?.opens ?? 0;
}

function pages(raw: DatabaseSync) {
  return raw
    .prepare(
      "SELECT page_type, class, count FROM page_views ORDER BY page_type, class"
    )
    .all();
}

const readBody = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ item_id: ITEM, kind: "open", channel: "web", ...extra });

describe("story open classes", () => {
  it("keeps a web load unsure, then moves that one open to human without a second read", async () => {
    const { raw, db } = seed();
    const base = {
      ua: BROWSER,
      fetchSite: "same-origin" as const,
      ip: IP,
      limiter: undefined,
      db,
      day: DAY,
    };
    expect(
      await decideRead({ ...base, body: readBody({ signal: "load" }) })
    ).toBe(204);
    expect(views(raw, ITEM)).toBe(0);
    expect(classes(raw, ITEM)).toEqual([{ class: "unsure", opens: 1 }]);
    expect(
      await decideRead({ ...base, body: readBody({ signal: "upgrade" }) })
    ).toBe(204);
    expect(views(raw, ITEM)).toBe(1);
    expect(classes(raw, ITEM)).toEqual([
      { class: "human", opens: 1 },
      { class: "unsure", opens: 0 },
    ]);
    expect(
      raw.prepare("SELECT count FROM item_reads WHERE item_id = ?").get(ITEM)
    ).toEqual({ count: 1 });
    expect(
      await decideRead({ ...base, body: readBody({ signal: "upgrade" }) })
    ).toBe(204);
    expect(views(raw, ITEM)).toBe(1);
  });

  it("counts an app or extension open as human, and a web open with no signal as unsure", async () => {
    const { raw, db } = seed();
    const base = {
      ua: BROWSER,
      fetchSite: "same-origin" as const,
      ip: IP,
      limiter: undefined,
      db,
      day: DAY,
    };
    await decideRead({ ...base, body: readBody() });
    await decideRead({
      ...base,
      ua: "AIDR-iOS/0.1.0 (build 12; iOS 26.5)",
      fetchSite: null,
      body: readBody({ channel: "ios" }),
    });
    await decideRead({
      ...base,
      fetchSite: "cross-site",
      origin: `chrome-extension://${"abcdefghijklmnop".repeat(2)}`,
      body: readBody({ channel: "extension" }),
    });
    expect(views(raw, ITEM)).toBe(2);
    expect(classes(raw, ITEM)).toEqual([
      { class: "human", opens: 2 },
      { class: "unsure", opens: 1 },
    ]);
  });

  it("drops a cross-site website beacon and records no class", async () => {
    const { raw, db } = seed();
    expect(
      await decideRead({
        ua: BROWSER,
        fetchSite: "cross-site",
        origin: "https://evil.example",
        ip: IP,
        limiter: undefined,
        body: readBody({ signal: "act" }),
        db,
        day: DAY,
      })
    ).toBe(204);
    expect(classes(raw, ITEM)).toEqual([]);
    expect(views(raw, ITEM)).toBe(0);
  });

  it("counts a bot user agent, webdriver, and a verified bot, and not a missing cf", async () => {
    const { raw, db } = seed();
    const base = {
      fetchSite: "same-origin" as const,
      ip: IP,
      limiter: undefined,
      db,
      day: DAY,
    };
    await decideRead({
      ...base,
      ua: "Mozilla/5.0 (compatible; Googlebot/2.1)",
      body: readBody({ signal: "act" }),
    });
    await decideRead({
      ...base,
      ua: BROWSER,
      cf: undefined,
      body: readBody({ signal: "act", webdriver: true }),
    });
    await decideRead({
      ...base,
      ua: BROWSER,
      cf: { botManagement: { verifiedBot: true } },
      body: readBody({ signal: "act" }),
    });
    await decideRead({
      ...base,
      ua: BROWSER,
      cf: {},
      body: readBody({ signal: "act" }),
    });
    await decideRead({
      ...base,
      ua: BROWSER,
      cf: { botManagement: { verifiedBot: false } },
      body: readBody({ channel: "ios" }),
    });
    expect(views(raw, ITEM)).toBe(2);
    expect(classes(raw, ITEM)).toEqual([
      { class: "bot", opens: 3 },
      { class: "human", opens: 2 },
    ]);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM item_reads").get()).toEqual({
      n: 2,
    });
  });
});

describe("page view classes", () => {
  const view = (
    db: D1Database,
    body: Record<string, unknown>,
    extra: { ua?: string | null; fetchSite?: string | null; cf?: unknown } = {}
  ) =>
    decidePageView({
      ua: extra.ua === undefined ? BROWSER : extra.ua,
      fetchSite:
        extra.fetchSite === undefined ? "same-origin" : extra.fetchSite,
      cf: extra.cf,
      ip: IP,
      limiter: undefined,
      body: JSON.stringify(body),
      db,
      day: DAY,
    });

  it("puts one page in one class when the act follows the load, and the next page is its own", async () => {
    const { raw, db } = seed();
    expect(await view(db, { path: "/", signal: "load" })).toBe(204);
    expect(await view(db, { path: "/", signal: "upgrade" })).toBe(204);
    expect(await view(db, { path: "/", signal: "upgrade" })).toBe(204);
    expect(await view(db, { path: "/about", signal: "act" })).toBe(204);
    expect(pages(raw)).toEqual([
      { page_type: "about", class: "human", count: 1 },
      { page_type: "home", class: "human", count: 1 },
      { page_type: "home", class: "unsure", count: 0 },
    ]);
  });

  it("does not let a first action steal an unsure view that was already stored", async () => {
    const { raw, db } = seed();
    raw
      .prepare(
        "INSERT INTO page_views (date, page_type, class, count) VALUES (?, 'home', 'unsure', 4)"
      )
      .run(DAY);
    await view(db, { path: "/", signal: "act" });
    expect(pages(raw)).toEqual([
      { page_type: "home", class: "human", count: 1 },
      { page_type: "home", class: "unsure", count: 4 },
    ]);
  });

  it("counts webdriver and a bot agent as bot, and a missing cf as a person", async () => {
    const { raw, db } = seed();
    await view(db, { path: "/data", signal: "act", webdriver: true });
    await view(db, { path: "/data", signal: "upgrade" }, { ua: "curl/8.4.0" });
    await view(db, { path: "/data", signal: "load" }, { ua: "" });
    await view(
      db,
      { path: "/subscribe", signal: "act" },
      { cf: { botManagement: { verifiedBot: true } } }
    );
    await view(db, { path: "/about", signal: "act" }, { cf: undefined });
    await view(
      db,
      { path: "/calendar", signal: "load" },
      { cf: { botManagement: {} } }
    );
    expect(pages(raw)).toEqual([
      { page_type: "about", class: "human", count: 1 },
      { page_type: "calendar", class: "unsure", count: 1 },
      { page_type: "data", class: "bot", count: 2 },
      { page_type: "subscribe", class: "bot", count: 1 },
    ]);
  });

  it("drops a cross-site page view", async () => {
    const { raw, db } = seed();
    expect(
      await view(db, { path: "/", signal: "act" }, { fetchSite: "cross-site" })
    ).toBe(204);
    expect(pages(raw)).toEqual([]);
  });

  it("stops a page row at the cap", async () => {
    const { raw, db } = seed();
    raw
      .prepare(
        "INSERT INTO page_views (date, page_type, class, count) VALUES (?, 'home', 'human', ?)"
      )
      .run(DAY, READ_ROW_CAP);
    await view(db, { path: "/", signal: "act" });
    expect(pages(raw)).toEqual([
      { page_type: "home", class: "human", count: READ_ROW_CAP },
    ]);
  });

  it("sums the last 28 days by class for the audience card", () => {
    const { raw } = seed();
    raw.exec(`INSERT INTO page_views (date, page_type, class, count) VALUES
      (date('now'), 'home', 'human', 3),
      (date('now'), 'story', 'human', 2),
      (date('now'), 'home', 'bot', 1),
      (date('now'), 'home', 'unsure', 4),
      (date('now', '-40 days'), 'home', 'human', 9)`);
    const stored = raw.prepare(PAGE_VIEWS_SQL).all() as {
      date: string;
      class: string;
      count: number;
    }[];
    expect(pageViewsFrom(stored)).toMatchObject({
      human: 5,
      bot: 1,
      unsure: 4,
    });
    expect(pageViewsFrom(stored).days).toHaveLength(1);
  });
});

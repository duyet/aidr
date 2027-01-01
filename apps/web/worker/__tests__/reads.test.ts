import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  decideRead,
  isBotUserAgent,
  parseReadBeacon,
  READ_COUNT_COLUMN,
  READ_DAY_CAP,
  READ_ROW_CAP,
  READER_READ_HALF,
  READER_READ_MAX_BOOST,
  readFactor,
  recordRead,
} from "../reads.js";

const ITEM = "a".repeat(64);
const MERGED = "b".repeat(64);
const MISSING = "c".repeat(64);
const OTHER = "d".repeat(64);
const IP = "198.51.100.7";
const DAY = "2026-10-16";
const BROWSER =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const MIGRATION = readFileSync(
  new URL("../../migrations/0065_item_reads.sql", import.meta.url),
  "utf8"
);
const OPENS = readFileSync(
  new URL("../../migrations/0123_item_opens.sql", import.meta.url),
  "utf8"
);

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
    async batch(statements: Array<{ run: () => Promise<unknown> }>) {
      const results: unknown[] = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
  } as unknown as D1Database;
}

function seed() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(
    "CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT, duplicate_of TEXT)"
  );
  raw.exec(
    "CREATE INDEX idx_items_merged_members ON items (duplicate_of) WHERE status = 'merged'"
  );
  raw.exec(MIGRATION);
  raw.exec(OPENS);
  raw.prepare("INSERT INTO items VALUES (?, 'published', NULL)").run(ITEM);
  raw.prepare("INSERT INTO items VALUES (?, 'merged', NULL)").run(MERGED);
  return { raw, db: d1(raw) };
}

function readRows(raw: DatabaseSync) {
  return raw
    .prepare("SELECT item_id, day, channel, kind, count FROM item_reads")
    .all();
}

const beacon = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({ item_id: ITEM, kind: "open", channel: "web", ...overrides });

function fakeLimiter(limit = 1): RateLimit & { keys: string[] } {
  const seen = new Map<string, number>();
  const keys: string[] = [];
  return {
    keys,
    async limit({ key }) {
      keys.push(key);
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return { success: n <= limit };
    },
  };
}

const decide = (
  db: D1Database,
  input: Partial<Parameters<typeof decideRead>[0]> = {}
) =>
  decideRead({
    ua: BROWSER,
    fetchSite: "same-origin",
    ip: IP,
    limiter: undefined,
    body: beacon(),
    day: DAY,
    db,
    ...input,
  });

describe("POST /api/read decision", () => {
  it.each([
    ["Googlebot", "Mozilla/5.0 (compatible; Googlebot/2.1)"],
    ["Facebook preview", "facebookexternalhit/1.1"],
    ["headless Chrome", "Mozilla/5.0 HeadlessChrome/130.0"],
    ["empty", ""],
    ["missing", null],
  ])(
    "the %s user agent is answered 204 and writes no row (defect: crawlers inflate reads)",
    async (_, ua) => {
      const { raw, db } = seed();
      expect(await decide(db, { ua })).toBe(204);
      expect(readRows(raw)).toEqual([]);
    }
  );

  it("a browser beacon counts one open for that story, day and channel", async () => {
    const { raw, db } = seed();
    const status = await decide(db, { body: beacon({ channel: "telegram" }) });
    expect(status).toBe(204);
    expect(readRows(raw)).toEqual([
      { item_id: ITEM, day: DAY, channel: "telegram", kind: "open", count: 1 },
    ]);
  });

  it("a beacon fired from another site writes no row (defect: any page can inflate a story)", async () => {
    const { raw, db } = seed();
    expect(await decide(db, { fetchSite: "cross-site" })).toBe(204);
    expect(
      await decide(db, {
        fetchSite: "cross-site",
        origin: "https://evil.example",
        body: beacon({ channel: "extension" }),
      })
    ).toBe(204);
    expect(readRows(raw)).toEqual([]);
  });

  it("counts an open from the Chrome extension page (defect: cross-site dropped every extension beacon)", async () => {
    const { raw, db } = seed();
    const origin = `chrome-extension://${"abcdefghijklmnop".repeat(2)}`;
    expect(
      await decide(db, {
        fetchSite: "cross-site",
        origin,
        body: beacon({ channel: "extension" }),
      })
    ).toBe(204);
    expect(readRows(raw)).toEqual([
      {
        item_id: ITEM,
        day: DAY,
        channel: "extension",
        kind: "open",
        count: 1,
      },
    ]);
  });

  it("does not count a non-extension beacon just because the origin is an extension", async () => {
    const { raw, db } = seed();
    const origin = `chrome-extension://${"abcdefghijklmnop".repeat(2)}`;
    expect(
      await decide(db, {
        fetchSite: "cross-site",
        origin,
        body: beacon({ channel: "web" }),
      })
    ).toBe(204);
    expect(
      await decide(db, {
        fetchSite: "cross-site",
        origin: "chrome-extension://not-an-extension-id",
        body: beacon({ channel: "extension" }),
      })
    ).toBe(204);
    expect(readRows(raw)).toEqual([]);
  });

  it("counts an open from the iPhone app and does not treat its user agent as a bot", async () => {
    const { raw, db } = seed();
    const ua = "AIDR-iOS/0.1.0 (build 12; iOS 26.5)";
    expect(isBotUserAgent(ua)).toBe(false);
    expect(
      await decide(db, {
        ua,
        fetchSite: null,
        body: beacon({ channel: "ios" }),
      })
    ).toBe(204);
    expect(readRows(raw)).toEqual([
      { item_id: ITEM, day: DAY, channel: "ios", kind: "open", count: 1 },
    ]);
  });

  it("a body that is not JSON or not a beacon is a 400 and writes nothing", async () => {
    const { raw, db } = seed();
    for (const body of ["not json", "null", beacon({ kind: "scroll" })]) {
      expect(await decide(db, { fetchSite: null, body })).toBe(400);
    }
    expect(readRows(raw)).toEqual([]);
  });

  it("an id that is not a published story is a 404 and writes nothing", async () => {
    const { raw, db } = seed();
    expect(await decide(db, { body: beacon({ item_id: MISSING }) })).toBe(404);
    expect(readRows(raw)).toEqual([]);
  });

  it("99 beacons from one IP for one story count once (defect: a script maxes a story's reads)", async () => {
    const { raw, db } = seed();
    const limiter = fakeLimiter();
    for (let i = 0; i < 99; i++) {
      expect(await decide(db, { limiter })).toBe(204);
    }
    expect(readRows(raw)).toEqual([
      { item_id: ITEM, day: DAY, channel: "web", kind: "open", count: 1 },
    ]);
  });

  it("the limit is per story and kind, so a reader's next story still counts (defect: the key drops the item)", async () => {
    const raw = seed().raw;
    raw.prepare("INSERT INTO items VALUES (?, 'published', NULL)").run(OTHER);
    const db = d1(raw);
    const limiter = fakeLimiter();
    await decide(db, { limiter });
    await decide(db, { limiter, body: beacon({ kind: "outbound" }) });
    await decide(db, { limiter, body: beacon({ item_id: OTHER }) });
    await decide(db, { limiter, ip: "203.0.113.9" });
    expect(
      raw
        .prepare(
          "SELECT item_id, kind, SUM(count) AS n FROM item_reads GROUP BY 1, 2 ORDER BY 1, 2"
        )
        .all()
    ).toEqual([
      { item_id: ITEM, kind: "open", n: 2 },
      { item_id: ITEM, kind: "outbound", n: 1 },
      { item_id: OTHER, kind: "open", n: 1 },
    ]);
  });

  it("with the limiter bound, a request with no client IP writes nothing (defect: a missing header bypasses the limit)", async () => {
    const { raw, db } = seed();
    const limiter = fakeLimiter();
    expect(await decide(db, { limiter, ip: null })).toBe(204);
    expect(readRows(raw)).toEqual([]);
    expect(limiter.keys).toEqual([]);
  });
});

describe("recordRead", () => {
  it("counts nothing for an unknown or merged id (defect: reads pile onto ids the feed never shows)", async () => {
    const { raw, db } = seed();
    for (const itemId of [MISSING, MERGED]) {
      expect(
        await recordRead(db, { itemId, kind: "open", channel: "web" }, DAY)
      ).toBe("unknown_item");
    }
    expect(raw.prepare("SELECT COUNT(*) AS n FROM item_reads").get()).toEqual({
      n: 0,
    });
  });

  it("stops at READ_ROW_CAP and reports capped (defect: one script inflates a row without bound)", async () => {
    const { raw, db } = seed();
    const read = { itemId: ITEM, kind: "outbound", channel: "web" } as const;
    for (let i = 0; i < READ_ROW_CAP; i++) {
      expect(await recordRead(db, read, DAY)).toBe("counted");
    }
    expect(await recordRead(db, read, DAY)).toBe("capped");
    expect(readRows(raw)).toEqual([
      {
        item_id: ITEM,
        day: DAY,
        channel: "web",
        kind: "outbound",
        count: READ_ROW_CAP,
      },
    ]);
    expect(
      await recordRead(db, { ...read, kind: "open" }, DAY),
      "the cap is per row, not per story"
    ).toBe("counted");
  });
});

describe("parseReadBeacon", () => {
  it("accepts a story id, a known kind and a known channel", () => {
    expect(
      parseReadBeacon({ item_id: ITEM, kind: "outbound", channel: "email" })
    ).toEqual({
      itemId: ITEM,
      kind: "outbound",
      channel: "email",
      signal: null,
      webdriver: false,
    });
    expect(
      parseReadBeacon({ item_id: ITEM, kind: "open", channel: "ios" })
    ).toEqual({
      itemId: ITEM,
      kind: "open",
      channel: "ios",
      signal: null,
      webdriver: false,
    });
  });

  it.each([
    ["a bad kind", { item_id: ITEM, kind: "hover", channel: "web" }],
    ["a bad channel", { item_id: ITEM, kind: "open", channel: "twitter" }],
    [
      "a bad signal",
      { item_id: ITEM, kind: "open", channel: "web", signal: "human" },
    ],
    ["a non-hex id", { item_id: "not-a-story", kind: "open", channel: "web" }],
    ["a numeric id", { item_id: 123, kind: "open", channel: "web" }],
    ["null", null],
  ])("rejects %s (defect: free text reaches the table)", (_, raw) => {
    expect(parseReadBeacon(raw)).toBeNull();
  });
});

describe("isBotUserAgent", () => {
  it("lets a desktop browser through", () => {
    expect(isBotUserAgent(BROWSER)).toBe(false);
  });

  it.each(["curl/8.4.0", "python-requests/2.31", "Lighthouse", "Slurp"])(
    "flags %s",
    (ua) => {
      expect(isBotUserAgent(ua)).toBe(true);
    }
  );
});

describe("readFactor", () => {
  it("is exactly 1 with no reads (defect: a new story is penalised or boosted)", () => {
    expect(readFactor(0)).toBe(1);
    expect(readFactor(undefined)).toBe(1);
    expect(readFactor(Number.NaN)).toBe(1);
  });

  it("tops out at x1.03 for the most opens the join counts, so a one-IP drip moves a story a few places (defect: a 24h drip lifted #62 into the top 30)", () => {
    expect(readFactor(2 * READ_DAY_CAP)).toBeCloseTo(1.03, 6);
  });

  it("stays below 1 + READER_READ_MAX_BOOST however many counts arrive", () => {
    expect(readFactor(1e9)).toBeLessThan(1 + READER_READ_MAX_BOOST);
    expect(readFactor(READER_READ_HALF)).toBeCloseTo(
      1 + READER_READ_MAX_BOOST / 2
    );
  });
});

describe("READ_COUNT_COLUMN", () => {
  function readCount(raw: DatabaseSync, id: string) {
    return (
      raw
        .prepare(`SELECT ${READ_COUNT_COLUMN} FROM items i WHERE i.id = ?`)
        .get(id) as { read_count: number }
    ).read_count;
  }

  it("counts opens today and yesterday UTC only (defect: old reads keep lifting a story)", () => {
    const { raw } = seed();
    raw.exec(`INSERT INTO item_reads VALUES
        ('${ITEM}', date('now'), 'web', 'open', 7),
        ('${ITEM}', date('now', '-1 day'), 'web', 'open', 5),
        ('${ITEM}', date('now', '-3 days'), 'web', 'open', 1000)`);
    expect(readCount(raw, ITEM)).toBe(12);
  });

  it("ignores outbound clicks (defect: a second beacon kind doubles one IP's drip)", () => {
    const { raw } = seed();
    raw.exec(`INSERT INTO item_reads VALUES
        ('${ITEM}', date('now'), 'web', 'open', 3),
        ('${ITEM}', date('now'), 'web', 'outbound', 50)`);
    expect(readCount(raw, ITEM)).toBe(3);
  });

  it("caps each day at READ_DAY_CAP across channels (defect: one IP dripping all day sets the factor)", () => {
    const { raw } = seed();
    raw.exec(`INSERT INTO item_reads VALUES
        ('${ITEM}', date('now'), 'web', 'open', ${READ_DAY_CAP}),
        ('${ITEM}', date('now'), 'telegram', 'open', 900),
        ('${ITEM}', date('now', '-1 day'), 'web', 'open', 30)`);
    expect(readCount(raw, ITEM)).toBe(READ_DAY_CAP + 30);
  });

  it("folds reads on an id that was later merged into its canonical (defect: a merge drops the reads)", () => {
    const { raw } = seed();
    raw.exec(`UPDATE items SET duplicate_of = '${ITEM}' WHERE id = '${MERGED}';
      INSERT INTO item_reads VALUES
        ('${ITEM}', date('now'), 'web', 'open', 3),
        ('${MERGED}', date('now'), 'email', 'open', 4)`);
    expect(readCount(raw, ITEM)).toBe(7);
  });

  it("caps a story and its merged ids together (defect: each merged id brings its own day cap)", () => {
    const { raw } = seed();
    raw.exec(`UPDATE items SET duplicate_of = '${ITEM}' WHERE id = '${MERGED}';
      INSERT INTO item_reads VALUES
        ('${ITEM}', date('now'), 'web', 'open', ${READ_DAY_CAP}),
        ('${MERGED}', date('now'), 'web', 'open', ${READ_DAY_CAP})`);
    expect(readCount(raw, ITEM)).toBe(READ_DAY_CAP);
  });

  it("looks up each row's reads by primary key (defect: a grouped join scanned all of today's reads per feed row, ~175k rows read per homepage query)", () => {
    const { raw } = seed();
    const plan = (
      raw
        .prepare(
          `EXPLAIN QUERY PLAN SELECT ${READ_COUNT_COLUMN} FROM items i WHERE i.id = ?`
        )
        .all(ITEM) as { detail: string }[]
    ).map((r) => r.detail);
    expect(plan).toContain(
      "SEARCH r USING INDEX sqlite_autoindex_item_reads_1 (item_id=?)"
    );
    expect(plan.join("\n")).toMatch(
      /SEARCH m USING (COVERING )?INDEX idx_items_merged_members \(duplicate_of=\?\)/
    );
    expect(plan.join("\n")).not.toMatch(
      /SCAN (r|item_reads)\b|idx_item_reads_day/
    );
  });
});

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  decideReaderReport,
  decideReaderReports,
  listReaderReports,
  MAX_NOTES_PER_READER_PER_DAY,
  MAX_REPORT_BODY_BYTES,
  MAX_REPORTS_PER_READER_PER_DAY,
  parseReaderReport,
  pruneReaderReports,
} from "../reader-reports.js";

const ITEM = "a".repeat(64);
const PICTURE = "https://example.com/picture.jpg";
const NOW = Date.UTC(2026, 11, 12, 5);
const DAY = 24 * 60 * 60 * 1000;

function migration(name: string) {
  return readFileSync(
    new URL(`../../migrations/${name}`, import.meta.url),
    "utf8"
  );
}

function raw() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT, title TEXT, url TEXT)"
  );
  db.exec(migration("0087_media_reports.sql"));
  db.exec(migration("0092_explain_related.sql"));
  db.prepare("INSERT INTO items VALUES (?, 'published', 'A story', ?)").run(
    ITEM,
    "https://example.com/story"
  );
  return db;
}

function wrap(sqlite: DatabaseSync) {
  const statement = (sql: string, args: never[] = []) => ({
    bind: (...next: never[]) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => ({
      meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) },
    }),
  });
  return { prepare: (sql: string) => statement(sql) } as never;
}

function database() {
  const sqlite = raw();
  sqlite.exec(migration("0094_reader_reports.sql"));
  const rows = () =>
    sqlite.prepare("SELECT * FROM reader_reports ORDER BY id").all() as Record<
      string,
      unknown
    >[];
  return { sqlite, db: wrap(sqlite), rows };
}

const APP = new Headers({ "X-AIDR-Client": "ios/0.1.24+348" });
const WEB = new Headers({
  "Sec-Fetch-Site": "same-origin",
  Origin: "https://aidr.today",
});

function v2(over: Record<string, unknown> = {}) {
  return JSON.stringify({
    v: 2,
    target: "summary",
    reason: "wrong_fact",
    item_id: ITEM,
    lang: "en",
    length: "short",
    prompt_version: 2,
    ...over,
  });
}

const oldMedia = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ item_id: ITEM, kind: "image", url: PICTURE, ...over });

const oldExplain = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    item_id: ITEM,
    kind: "explain",
    lang: "vi",
    explain_kind: "why",
    provenance: "on_device",
    ...over,
  });

const feedback = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    v: 2,
    target: "feedback",
    reason: "idea",
    note: "More sources",
    ...over,
  });

describe("parseReaderReport", () => {
  it("takes a v2 summary report with its length and prompt version", () => {
    expect(parseReaderReport(v2())).toMatchObject({
      target: "summary",
      reason: "wrong_fact",
      itemId: ITEM,
      lang: "en",
      length: "short",
      promptVersion: 2,
      note: null,
    });
  });

  it("maps the old media body to picture and video targets", () => {
    expect(parseReaderReport(oldMedia())).toMatchObject({
      target: "picture",
      reason: "wrong_picture",
      mediaUrl: PICTURE,
    });
    expect(parseReaderReport(oldMedia({ kind: "video" }))).toMatchObject({
      target: "video",
      reason: "broken",
    });
  });

  it("maps the old Explain body to the explain target", () => {
    expect(parseReaderReport(oldExplain())).toMatchObject({
      target: "explain",
      reason: "wrong",
      lang: "vi",
      explainKind: "why",
      provenance: "on_device",
    });
  });

  it.each([
    ["not JSON", "{"],
    ["an array", "[]"],
    ["a v that is not 2", v2({ v: 3 })],
    ["an unknown target", v2({ target: "story" })],
    ["a reason from another target", v2({ reason: "paywall" })],
    ["an id that is not a story id", v2({ item_id: "../x" })],
    ["a missing required lang", v2({ lang: undefined })],
    [
      "a length on a picture report",
      v2({ target: "picture", reason: "broken", length: "short" }),
    ],
    ["a key no target takes", v2({ answer: "The model said" })],
    [
      "an English translation report",
      v2({ target: "translation", reason: "bad_translation", lang: "en" }),
    ],
    [
      "a javascript: media URL",
      v2({
        target: "picture",
        reason: "broken",
        lang: undefined,
        length: undefined,
        prompt_version: undefined,
        media_url: "javascript:alert(1)",
      }),
    ],
    ["a note on a summary report", v2({ note: "hello" })],
    ["a note over 500 characters", feedback({ note: "x".repeat(501) })],
    ["an old media body with a bad kind", oldMedia({ kind: "audio" })],
    [
      "an old Explain body with answer text (privacy rule C6)",
      oldExplain({ answer: "x" }),
    ],
    [
      "an old Explain body with another kind",
      oldExplain({ explain_kind: "story" }),
    ],
  ])("refuses %s", (_name, body) => {
    expect(parseReaderReport(body)).toBeNull();
  });

  it("keeps a feedback note, trimmed, and treats a blank one as none", () => {
    expect(parseReaderReport(feedback({ note: "  hi  " }))?.note).toBe("hi");
    expect(parseReaderReport(feedback({ note: "   " }))?.note).toBeNull();
    expect(
      parseReaderReport(feedback({ note: "x".repeat(500) }))?.note
    ).toHaveLength(500);
  });

  it("lets feedback name no story", () => {
    expect(parseReaderReport(feedback())).toMatchObject({
      itemId: null,
      target: "feedback",
    });
  });
});

describe("decideReaderReport", () => {
  const input = (db: never, over: Record<string, unknown> = {}) => ({
    headers: APP,
    ip: "198.51.100.7",
    body: v2(),
    db,
    now: NOW,
    ...over,
  });

  it("stores one row per reader and thing: a second tap adds nothing (defect: one reader inflates a report)", async () => {
    const { db, rows } = database();
    expect(await decideReaderReport(input(db))).toBe(204);
    expect(await decideReaderReport(input(db))).toBe(204);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      item_id: ITEM,
      target: "summary",
      length: "short",
      prompt_version: 2,
      client: "ios",
      app_version: "0.1.24+348",
      status: "new",
    });
  });

  it("never stores the raw IP", async () => {
    const { db, rows } = database();
    await decideReaderReport(input(db));
    expect(JSON.stringify(rows())).not.toContain("198.51.100.7");
  });

  it("answers an old media body and an old Explain body with 204 and stores both", async () => {
    const { db, rows } = database();
    expect(await decideReaderReport(input(db, { body: oldMedia() }))).toBe(204);
    expect(await decideReaderReport(input(db, { body: oldExplain() }))).toBe(
      204
    );
    expect(rows().map((r) => r.target)).toEqual(["picture", "explain"]);
  });

  it("takes a same-origin browser post and marks the row web", async () => {
    const { db, rows } = database();
    expect(await decideReaderReport(input(db, { headers: WEB }))).toBe(204);
    expect(rows()[0]).toMatchObject({ client: "web", app_version: null });
  });

  it("refuses a cross-site browser post and stores nothing", async () => {
    const { db, rows } = database();
    const cross = new Headers({
      "Sec-Fetch-Site": "cross-site",
      Origin: "https://evil.example",
    });
    expect(await decideReaderReport(input(db, { headers: cross }))).toBe(403);
    expect(rows()).toHaveLength(0);
  });

  it("keeps the client gate ahead of the size cap", async () => {
    const { db } = database();
    const body = "x".repeat(MAX_REPORT_BODY_BYTES + 1);
    const cross = new Headers({
      "Sec-Fetch-Site": "cross-site",
      Origin: "https://evil.example",
    });
    expect(await decideReaderReport(input(db, { headers: cross, body }))).toBe(
      403
    );
    expect(
      await decideReaderReport(input(db, { headers: new Headers(), body }))
    ).toBe(204);
    expect(await decideReaderReport(input(db, { body }))).toBe(413);
  });

  it("refuses a same-origin header from another Origin", async () => {
    const { db, rows } = database();
    const spoof = new Headers({
      "Sec-Fetch-Site": "same-origin",
      Origin: "https://evil.example",
    });
    expect(await decideReaderReport(input(db, { headers: spoof }))).toBe(204);
    expect(rows()).toHaveLength(0);
  });

  it("ignores a client that is neither the app nor the site, and a request with no IP", async () => {
    const { db, rows } = database();
    expect(
      await decideReaderReport(input(db, { headers: new Headers() }))
    ).toBe(204);
    expect(await decideReaderReport(input(db, { ip: null }))).toBe(204);
    expect(rows()).toHaveLength(0);
  });

  it("answers 400 for a bad body, 404 for an unpublished story, 413 over the size cap", async () => {
    const { db, rows } = database();
    expect(await decideReaderReport(input(db, { body: "{" }))).toBe(400);
    expect(
      await decideReaderReport(
        input(db, { body: v2({ item_id: "b".repeat(64) }) })
      )
    ).toBe(404);
    expect(
      await decideReaderReport(
        input(db, { body: feedback({ pad: "x".repeat(5000) }) })
      )
    ).toBe(413);
    expect(rows()).toHaveLength(0);
  });

  it("answers 400 for a note on a target that takes none", async () => {
    const { db, rows } = database();
    expect(
      await decideReaderReport(input(db, { body: v2({ note: "typed words" }) }))
    ).toBe(400);
    expect(rows()).toHaveLength(0);
  });

  it("stores feedback with no story and keeps its note", async () => {
    const { db, rows } = database();
    expect(
      await decideReaderReport(input(db, { headers: WEB, body: feedback() }))
    ).toBe(204);
    expect(rows()[0]).toMatchObject({
      item_id: null,
      target: "feedback",
      note: "More sources",
    });
  });

  it("answers 429 on the 4th note in a day and still takes a report with no note", async () => {
    const { db, rows } = database();
    for (let i = 0; i < MAX_NOTES_PER_READER_PER_DAY; i++) {
      expect(
        await decideReaderReport(
          input(db, { body: feedback({ note: `note ${i}` }) })
        )
      ).toBe(204);
    }
    expect(
      await decideReaderReport(
        input(db, { body: feedback({ note: "one more" }) })
      )
    ).toBe(429);
    expect(
      await decideReaderReport(
        input(db, { body: feedback({ note: undefined, reason: "bug" }) })
      )
    ).toBe(204);
    expect(rows()).toHaveLength(MAX_NOTES_PER_READER_PER_DAY + 1);
  });

  it("counts a note only inside the last day", async () => {
    const { db } = database();
    for (let i = 0; i < MAX_NOTES_PER_READER_PER_DAY; i++) {
      await decideReaderReport(
        input(db, { body: feedback({ note: `n${i}` }), now: NOW - 2 * DAY })
      );
    }
    expect(await decideReaderReport(input(db, { body: feedback() }))).toBe(204);
  });

  it("answers 429 over the daily cap for a new report and 204 for a repeat; another reader is not blocked", async () => {
    const { db, sqlite } = database();
    const ids: string[] = [];
    for (let i = 0; i < MAX_REPORTS_PER_READER_PER_DAY; i++) {
      const id = i.toString(16).padStart(64, "0");
      ids.push(id);
      sqlite
        .prepare("INSERT INTO items VALUES (?, 'published', 't', 'u')")
        .run(id);
      expect(
        await decideReaderReport(input(db, { body: v2({ item_id: id }) }))
      ).toBe(204);
    }
    expect(await decideReaderReport(input(db, { body: v2() }))).toBe(429);
    expect(
      await decideReaderReport(input(db, { body: v2({ item_id: ids[0] }) }))
    ).toBe(204);
    expect(await decideReaderReport(input(db, { ip: "203.0.113.9" }))).toBe(
      204
    );
  });
});

describe("migration 0094", () => {
  it("copies media and Explain rows, mapping image to picture and video to video, and keeps every old row", () => {
    const sqlite = raw();
    const media = sqlite.prepare(
      "INSERT INTO media_reports (item_id, kind, media_url, ip_hash, app_version, created_at) VALUES (?, ?, ?, ?, '0.1.1', ?)"
    );
    media.run(ITEM, "image", PICTURE, "h1", 10);
    media.run(ITEM, "video", "https://example.com/v.mp4", "h1", 11);
    const explain = sqlite.prepare(
      "INSERT INTO explain_reports (item_id, lang, kind, provenance, ip_hash, app_version, created_at) VALUES (?, ?, ?, ?, ?, '0.1.1', ?)"
    );
    explain.run(ITEM, "vi", "why", "prepared", "h2", 12);
    explain.run(ITEM, "vi", "why", "on_device", "h2", 13);
    sqlite.exec(migration("0094_reader_reports.sql"));
    const rows = sqlite
      .prepare(
        "SELECT target, reason, media_url, explain_kind, provenance, reporter, client FROM reader_reports ORDER BY created_at"
      )
      .all();
    expect(rows).toEqual([
      {
        target: "picture",
        reason: "wrong_picture",
        media_url: PICTURE,
        explain_kind: null,
        provenance: null,
        reporter: "h1",
        client: "ios",
      },
      {
        target: "video",
        reason: "broken",
        media_url: "https://example.com/v.mp4",
        explain_kind: null,
        provenance: null,
        reporter: "h1",
        client: "ios",
      },
      {
        target: "explain",
        reason: "wrong",
        media_url: null,
        explain_kind: "why",
        provenance: "prepared",
        reporter: "h2",
        client: "ios",
      },
      {
        target: "explain",
        reason: "wrong",
        media_url: null,
        explain_kind: "why",
        provenance: "on_device",
        reporter: "h2",
        client: "ios",
      },
    ]);
    sqlite.exec(migration("0094_reader_reports.sql"));
    expect(
      sqlite.prepare("SELECT COUNT(*) AS n FROM reader_reports").get()
    ).toEqual({ n: 4 });
  });
});

describe("listReaderReports and decideReaderReports", () => {
  async function fill() {
    const ctx = database();
    for (const ip of ["198.51.100.7", "203.0.113.9"]) {
      await decideReaderReport({
        headers: APP,
        ip,
        body: oldMedia(),
        db: ctx.db,
        now: Date.now(),
      });
    }
    await decideReaderReport({
      headers: WEB,
      ip: "198.51.100.7",
      body: feedback({ note: "A bug" }),
      db: ctx.db,
      now: Date.now(),
    });
    return ctx;
  }

  it("groups readers per story and target, with the story's title, ids and the newest notes", async () => {
    const { db } = await fill();
    const { days, reports } = await listReaderReports({ DB: db } as never);
    expect(days).toBe(7);
    expect(reports).toHaveLength(2);
    expect(reports).toContainEqual(
      expect.objectContaining({
        item_id: ITEM,
        target: "picture",
        reporters: 2,
        reports: 2,
        reasons: ["wrong_picture"],
        media_urls: [PICTURE],
        title: "A story",
        notes: [],
      })
    );
    expect(reports).toContainEqual(
      expect.objectContaining({
        item_id: null,
        target: "feedback",
        notes: ["A bug"],
      })
    );
  });

  it("filters by target and status", async () => {
    const { db } = await fill();
    const env = { DB: db } as never;
    const { reports } = await listReaderReports(env, { target: "feedback" });
    expect(reports.map((r) => r.target)).toEqual(["feedback"]);
    expect((await listReaderReports(env, { status: "filed" })).reports).toEqual(
      []
    );
  });

  it("never lists the raw IP", async () => {
    const { db } = await fill();
    const { reports } = await listReaderReports({ DB: db } as never);
    expect(JSON.stringify(reports)).not.toContain("198.51.100.7");
  });

  it("marks rows acted, and filed with an issue number", async () => {
    const { db, rows } = await fill();
    const env = { DB: db } as never;
    const ids = rows().map((r) => r.id as number);
    expect(
      await decideReaderReports(env, { ids: [ids[0]], status: "acted" })
    ).toEqual({ updated: 1 });
    expect(
      await decideReaderReports(env, {
        ids: [ids[1]],
        status: "filed",
        issue: 41,
      })
    ).toEqual({ updated: 1 });
    expect(rows().map((r) => [r.status, r.issue])).toEqual([
      ["acted", null],
      ["filed", 41],
      ["new", null],
    ]);
  });

  it.each([
    ["no ids", { ids: [], status: "acted" }],
    ["a non-integer id", { ids: [1.5], status: "acted" }],
    ["an unknown status", { ids: [1], status: "new" }],
    ["filed without an issue", { ids: [1], status: "filed" }],
    ["no body", null],
  ])("refuses %s", async (_name, body) => {
    const { db } = database();
    expect(await decideReaderReports({ DB: db } as never, body)).toMatchObject({
      status: 400,
    });
  });
});

describe("pruneReaderReports", () => {
  it("nulls a note after 90 days and deletes a report after 365, keeping newer rows", async () => {
    const { db, sqlite, rows } = database();
    const insert = sqlite.prepare(
      "INSERT INTO reader_reports (target, reason, note, client, reporter, created_at) VALUES ('feedback', 'idea', ?, 'web', 'r', ?)"
    );
    insert.run("fresh", NOW - 10 * DAY);
    insert.run("stale", NOW - 100 * DAY);
    insert.run("gone", NOW - 400 * DAY);
    await pruneReaderReports(db, NOW);
    expect(rows().map((r) => r.note)).toEqual(["fresh", null]);
  });

  it("does not throw when the table is missing", async () => {
    await expect(pruneReaderReports(wrap(raw()), NOW)).resolves.toBeUndefined();
  });
});

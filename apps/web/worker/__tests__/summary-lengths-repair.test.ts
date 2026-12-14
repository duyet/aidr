import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { regenerateSummary } from "../summary-lengths/regenerate.js";
import {
  planReportRepairs,
  REPAIR_DAILY_CAP,
  reportedTranslationIds,
} from "../summary-lengths/repair.js";
import type { Env } from "../types.js";

const NOW = Date.UTC(2026, 11, 14, 5);
const HOUR = 3_600_000;
const id = (n: number) => String(n).padStart(64, "0");

function migration(name: string) {
  return readFileSync(
    new URL(`../../migrations/${name}`, import.meta.url),
    "utf8"
  );
}

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    `CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT, title TEXT, url TEXT,
       source_lang TEXT DEFAULT 'en', summary_en_revision INTEGER, rank_score REAL DEFAULT 5)`
  );
  for (const name of [
    "0075_translation_rechecks.sql",
    "0087_media_reports.sql",
    "0092_explain_related.sql",
    "0093_story_summaries.sql",
    "0094_reader_reports.sql",
  ]) {
    sqlite.exec(migration(name));
  }
  const statement = (sql: string, args: never[] = []) => ({
    bind: (...next: never[]) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => {
      const r = sqlite.prepare(sql).run(...args);
      return { meta: { changes: Number(r.changes) } };
    },
  });
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (list: { run: () => Promise<unknown> }[]) => {
      for (const s of list) await s.run();
    },
  };
  const env = { DB: db } as unknown as Env;
  const story = (n: number, lang = "en") =>
    sqlite
      .prepare(
        "INSERT INTO items (id, status, source_lang, summary_en_revision) VALUES (?, 'published', ?, 3)"
      )
      .run(id(n), lang);
  const report = (
    n: number,
    reporter: string,
    over: Record<string, unknown> = {}
  ) => {
    const r = {
      lang: "en",
      length: "medium",
      target: "summary",
      reason: "wrong_fact",
      createdAt: NOW - HOUR,
      ...over,
    };
    sqlite
      .prepare(
        `INSERT INTO reader_reports (item_id, lang, target, reason, length, client, reporter, created_at)
         VALUES (?, ?, ?, ?, ?, 'web', ?, ?)`
      )
      .run(id(n), r.lang, r.target, r.reason, r.length, reporter, r.createdAt);
  };
  const version = (
    n: number,
    over: { lang?: string; length?: string; repaired?: number | null } = {}
  ) =>
    sqlite
      .prepare(
        `INSERT INTO story_summaries (item_id, lang, length, body, input_hash, prompt_version, created_at, repaired_at)
         VALUES (?, ?, ?, 'text.', 'h', 1, ?, ?)`
      )
      .run(
        id(n),
        over.lang ?? "en",
        over.length ?? "medium",
        NOW - 5 * HOUR,
        over.repaired ?? null
      );
  const statuses = () =>
    (
      sqlite.prepare("SELECT status FROM reader_reports ORDER BY id").all() as {
        status: string;
      }[]
    ).map((r) => r.status);
  return { sqlite, env, story, report, version, statuses };
}

describe("planReportRepairs", () => {
  it("does nothing for one reporter, and counts a repeat reporter once", async () => {
    const t = setup();
    t.story(1);
    t.version(1);
    t.report(1, "a");
    expect(await planReportRepairs(t.env, NOW)).toEqual([]);
    expect(t.statuses()).toEqual(["new"]);
  });

  it("rewrites a medium version once for two reporters, with the reasons as fix", async () => {
    const t = setup();
    t.story(1);
    t.version(1);
    t.report(1, "a", { reason: "wrong_number" });
    t.report(1, "b", { reason: "too_long" });
    const plan = await planReportRepairs(t.env, NOW);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      itemId: id(1),
      lang: "en",
      length: "medium",
    });
    expect(plan[0].fix).toEqual([
      expect.stringContaining("wrong number"),
      expect.stringContaining("too long"),
    ]);
  });

  it("ignores reports older than 48 hours", async () => {
    const t = setup();
    t.story(1);
    t.version(1);
    t.report(1, "a", { createdAt: NOW - 49 * HOUR });
    t.report(1, "b", { createdAt: NOW - 49 * HOUR });
    expect(await planReportRepairs(t.env, NOW)).toEqual([]);
  });

  it("does not rewrite a version twice", async () => {
    const t = setup();
    t.story(1);
    t.version(1, { repaired: NOW - 2 * HOUR });
    t.report(1, "a");
    t.report(1, "b");
    expect(await planReportRepairs(t.env, NOW)).toEqual([]);
  });

  it("hides a rewritten version when two more readers report it, and escalates", async () => {
    const t = setup();
    t.story(1);
    t.version(1, { repaired: NOW - 3 * HOUR });
    t.report(1, "a", { createdAt: NOW - 2 * HOUR });
    t.report(1, "b", { createdAt: NOW - 1 * HOUR });
    expect(await planReportRepairs(t.env, NOW)).toEqual([]);
    const row = t.sqlite
      .prepare("SELECT hidden_at FROM story_summaries")
      .get() as { hidden_at: number | null };
    expect(row.hidden_at).toBe(NOW);
    expect(t.statuses()).toEqual(["escalated", "escalated"]);
  });

  it("does not hide on reports from before the rewrite", async () => {
    const t = setup();
    t.story(1);
    t.version(1, { repaired: NOW - HOUR });
    t.report(1, "a", { createdAt: NOW - 3 * HOUR });
    t.report(1, "b", { createdAt: NOW - 2 * HOUR });
    await planReportRepairs(t.env, NOW);
    const row = t.sqlite
      .prepare("SELECT hidden_at FROM story_summaries")
      .get() as { hidden_at: number | null };
    expect(row.hidden_at).toBeNull();
  });

  it("sends an English short back to the writer once, then escalates the next report", async () => {
    const t = setup();
    t.story(1);
    t.report(1, "a", { length: null });
    t.report(1, "b", { length: "short" });
    expect(await planReportRepairs(t.env, NOW)).toEqual([]);
    const item = t.sqlite
      .prepare("SELECT summary_en_revision AS r, rank_score FROM items")
      .get() as { r: number | null; rank_score: number };
    expect(item.r).toBeNull();
    expect(item.rank_score).toBe(5);
    expect(t.statuses()).toEqual(["acted", "acted"]);

    t.report(1, "c", { length: "short" });
    await planReportRepairs(t.env, NOW + HOUR);
    expect(t.statuses()).toEqual(["acted", "acted", "escalated"]);
  });

  it("leaves a reported Vietnamese short to the recheck, then marks it acted", async () => {
    const t = setup();
    t.story(1);
    t.report(1, "a", {
      lang: "vi",
      length: null,
      target: "translation",
      reason: "bad_translation",
    });
    t.report(1, "b", {
      lang: "vi",
      length: null,
      target: "translation",
      reason: "english_left",
    });
    expect(await planReportRepairs(t.env, NOW)).toEqual([]);
    expect(t.statuses()).toEqual(["new", "new"]);
    expect([...(await reportedTranslationIds(t.env.DB, NOW))]).toEqual([id(1)]);

    t.sqlite
      .prepare("INSERT INTO translation_rechecks VALUES (?, ?)")
      .run(id(1), Math.floor(NOW / 1000));
    await planReportRepairs(t.env, NOW);
    expect(t.statuses()).toEqual(["acted", "acted"]);
  });

  it("escalates a Vietnamese short already rechecked before the reports", async () => {
    const t = setup();
    t.story(1);
    t.sqlite
      .prepare("INSERT INTO translation_rechecks VALUES (?, ?)")
      .run(id(1), Math.floor((NOW - 30 * HOUR) / 1000));
    t.report(1, "a", { lang: "vi", length: null, target: "translation" });
    t.report(1, "b", { lang: "vi", length: null, target: "translation" });
    await planReportRepairs(t.env, NOW);
    expect(t.statuses()).toEqual(["escalated", "escalated"]);
  });

  it("makes at most 20 repairs a day, and the 21st waits", async () => {
    const t = setup();
    for (let n = 1; n <= REPAIR_DAILY_CAP + 1; n++) {
      t.story(n);
      t.version(n);
      t.report(n, "a");
      t.report(n, "b");
    }
    expect(await planReportRepairs(t.env, NOW)).toHaveLength(REPAIR_DAILY_CAP);
    // rows rewritten earlier today use the cap too
    const left = setup();
    for (let n = 1; n <= REPAIR_DAILY_CAP; n++) {
      left.story(n);
      left.version(n, { repaired: NOW - HOUR });
    }
    left.story(99);
    left.version(99);
    left.report(99, "a");
    left.report(99, "b");
    expect(await planReportRepairs(left.env, NOW)).toEqual([]);
    // a day later the cap is free again and the waiting report goes through
    expect(await planReportRepairs(left.env, NOW + 25 * HOUR)).toHaveLength(1);
  });
});

describe("regenerateSummary", () => {
  it("refuses a bad body, a missing version, a second rewrite and a full day", async () => {
    const t = setup();
    t.story(1);
    t.version(1);
    expect(await regenerateSummary(t.env, { item_id: "x" })).toMatchObject({
      status: 400,
    });
    expect(
      await regenerateSummary(t.env, {
        item_id: id(1),
        lang: "en",
        length: "short",
      })
    ).toMatchObject({ status: 400 });
    expect(
      await regenerateSummary(t.env, {
        item_id: id(1),
        lang: "vi",
        length: "medium",
      })
    ).toMatchObject({ status: 404 });

    t.story(2);
    t.version(2, { repaired: Date.now() - HOUR });
    expect(
      await regenerateSummary(t.env, {
        item_id: id(2),
        lang: "en",
        length: "medium",
      })
    ).toMatchObject({ status: 409 });

    for (let n = 10; n < 10 + REPAIR_DAILY_CAP; n++) {
      t.story(n);
      t.version(n, { repaired: Date.now() - HOUR });
    }
    expect(
      await regenerateSummary(t.env, {
        item_id: id(1),
        lang: "en",
        length: "medium",
      })
    ).toMatchObject({ status: 429 });
  });
});

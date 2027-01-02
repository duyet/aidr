import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { archiveDateOfSec } from "../../src/lib/day-archive.js";
import { stripItemDetail } from "../../src/lib/feed-fn.js";
import {
  getDayArchive,
  getFeed,
  getItemsByIds,
} from "../../src/lib/feed-queries.js";
import { dayFeedParams, homepageFeedUrl } from "../../src/lib/homepage-feed.js";
import { handleFeedXmlRequest } from "../../src/lib/rss.js";
import { getStory } from "../../src/lib/story-queries.js";
import type { FeedResponse } from "../../src/lib/types.js";
import { Route as FeedRoute } from "../../src/routes/api/feed.js";
import { READ_DAY_CAP } from "../reads.js";

const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../migrations"
);

class SqliteD1 {
  constructor(readonly db: DatabaseSync) {}

  prepare(sql: string) {
    const statement = this.db.prepare(sql);
    let args: never[] = [];
    const prepared = {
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

  async batch(statements: Array<{ all: () => Promise<unknown> }>) {
    const results: unknown[] = [];
    for (const statement of statements) results.push(await statement.all());
    return results as Array<{ results: unknown[] }>;
  }
}

const publishedAt = Math.floor(Date.now() / 1000) - 600;

const storyId = (n: number) => (n + 1).toString(16).padStart(8, "0").repeat(8);

let sqlite: DatabaseSync;
let db: D1Database;

function addStory(id: string, sourceId: string, rankScore: number) {
  sqlite
    .prepare(
      `INSERT INTO items (id, source_id, url, title, published_at, fetched_at,
         points, comments, rank_score, status, tags, source_lang, category)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 'published', '[]', 'en', 'Models')`
    )
    .run(
      id,
      sourceId,
      `https://news.test/${id.slice(0, 8)}`,
      `Story ${id.slice(0, 8)}`,
      publishedAt,
      publishedAt,
      rankScore
    );
}

function seedDay(n: number): string[] {
  const ids = Array.from({ length: n }, (_, i) => storyId(i));
  for (const [i, id] of ids.entries()) {
    addStory(id, `src-${i}`, 10 - i * 0.01);
  }
  return ids;
}

function maxOpens(id: string) {
  sqlite.exec(`INSERT INTO item_reads VALUES
    ('${id}', date('now'), 'web', 'open', ${READ_DAY_CAP}),
    ('${id}', date('now', '-1 day'), 'web', 'open', ${READ_DAY_CAP})`);
}

const homepageOrder = async () =>
  (await getFeed(db, { readOrder: true })).days.flatMap((d) =>
    d.items.map((i) => i.id)
  );

type Get = (args: { request: Request; context: unknown }) => Promise<Response>;
const getApiFeed = async (url: string): Promise<FeedResponse> => {
  const get = (
    FeedRoute.options.server as unknown as {
      handlers: { GET: Get };
    }
  ).handlers.GET;
  const res = await get({
    request: new Request(new URL(url, "https://aidr.today")),
    context: { env: { DB: db } },
  });
  expect(res.status).toBe(200);
  return (await res.json()) as FeedResponse;
};

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(path.join(migrationsDir, name), "utf8"));
  }
  db = new SqliteD1(sqlite) as unknown as D1Database;
});

afterEach(() => {
  sqlite.close();
});

describe("reads reorder the homepage within a day", () => {
  it("a story 1% behind with the most countable opens passes the lead, and the count never ships", async () => {
    const [lead, wellRead] = [storyId(0), storyId(1)];
    addStory(lead, "hn", 5);
    addStory(wellRead, "techcrunch-ai", 4.95);
    maxOpens(wellRead);
    expect(await homepageOrder()).toEqual([wellRead, lead]);
    expect(
      JSON.stringify(await getFeed(db, { readOrder: true }))
    ).not.toContain("read_count");
  });

  it("outbound clicks order nothing (defect: a second beacon kind doubles one IP's drip)", async () => {
    const [lead, clicked] = [storyId(0), storyId(1)];
    addStory(lead, "hn", 5);
    addStory(clicked, "techcrunch-ai", 4.95);
    sqlite.exec(`INSERT INTO item_reads VALUES
      ('${clicked}', date('now'), 'web', 'outbound', 2000)`);
    expect(await homepageOrder()).toEqual([lead, clicked]);
  });

  it("the homepage's /api/feed calls return the SSR order (defect: a refresh or Load more reshuffles the day)", async () => {
    const ids = seedDay(40);
    maxOpens(ids[35]);
    const ssr = await homepageOrder();
    expect(ssr.indexOf(ids[35])).toBeLessThan(35);
    const date = archiveDateOfSec(publishedAt);
    if (!date) throw new Error("no archive date");
    for (const url of [
      homepageFeedUrl({ days: "3" }, "en"),
      homepageFeedUrl(dayFeedParams(date), "en"),
    ]) {
      const feed = await getApiFeed(url);
      expect(feed.days.flatMap((d) => d.items.map((i) => i.id))).toEqual(ssr);
    }
  });
});

describe("reads never reach a published surface or the API's numbers", () => {
  it("RSS keeps its first 100 stories when #101 has the most countable opens (defect: reads pick what subscribers get)", async () => {
    const ids = seedDay(120);
    const rssIds = async () => {
      const res = await handleFeedXmlRequest(
        new Request("https://aidr.today/feed.xml?lang=en"),
        db
      );
      return [
        ...(await res.text()).matchAll(/<guid[^>]*>[^<]*\/([0-9a-f]{8})\?/g),
      ].map((m) => m[1]);
    };
    const before = await rssIds();
    expect(before).toHaveLength(100);
    expect(before).not.toContain(ids[100].slice(0, 8));
    maxOpens(ids[100]);
    expect(await rssIds()).toEqual(before);
  });

  it("the homepage TL;DR fallback keeps its 16 stories when #17 is well read (defect: reads write the digest box)", async () => {
    const ids = seedDay(20);
    const bullets = async () =>
      (await getFeed(db, { readOrder: true })).tldr?.bullets_en.map(
        (b) => b.item_ids
      );
    const before = await bullets();
    expect(before).toHaveLength(16);
    maxOpens(ids[16]);
    expect(await bullets()).toEqual(before);
  });

  it("the per-source cap keeps the same story when a capped family's runner-up is well read (defect: reads pick which story the API serves)", async () => {
    const [top, runnerUp, ...others] = [0, 1, 2, 3, 4, 5].map(storyId);
    addStory(top, "fam-a", 5);
    addStory(runnerUp, "fam-a", 4.95);
    for (const [i, id] of others.entries()) {
      addStory(id, `fam-${i}`, 3 - i * 0.1);
    }
    maxOpens(runnerUp);
    for (const url of [
      "/api/feed?lang=en",
      homepageFeedUrl({ days: "3" }, "en"),
    ]) {
      const served = (await getApiFeed(url)).days.flatMap((d) =>
        d.items.map((i) => i.id)
      );
      expect(served).toContain(top);
      expect(served).not.toContain(runnerUp);
    }
  });

  it("/api/feed rank_score is the stored score, with or without order=reads (defect: the API leaks each story's read factor)", async () => {
    const ids = seedDay(5);
    maxOpens(ids[3]);
    for (const url of [
      "/api/feed?lang=en",
      homepageFeedUrl({ days: "3" }, "en"),
    ]) {
      const scores = Object.fromEntries(
        (await getApiFeed(url)).days
          .flatMap((d) => d.items)
          .map((i) => [i.id, i.rank_score])
      );
      expect(scores).toEqual(
        Object.fromEntries(ids.map((id, i) => [id, 10 - i * 0.01]))
      );
    }
  });

  it("plain /api/feed keeps stored order (defect: the extension and webmcp reorder by reads)", async () => {
    const ids = seedDay(5);
    maxOpens(ids[1]);
    const feed = await getApiFeed("/api/feed?lang=en");
    expect(feed.days.flatMap((d) => d.items.map((i) => i.id))).toEqual(ids);
  });

  it("the day archive keeps stored order (defect: reads reach the Telegram day card painted from it)", async () => {
    const [lead, wellRead] = [storyId(0), storyId(1)];
    addStory(lead, "hn", 5);
    addStory(wellRead, "techcrunch-ai", 4.95);
    maxOpens(wellRead);
    const date = archiveDateOfSec(publishedAt);
    if (!date) throw new Error("no archive date");
    const archive = await getDayArchive(db, date);
    expect(archive.day?.items.map((i) => i.id)).toEqual([lead, wellRead]);
  });
});

describe("the collapsed homepage feed computes has_detail in SQL", () => {
  interface Seed {
    summary: string | null;
    summaryEn?: { text: string; current: boolean };
    summaryVi?: string;
    sources?: number;
  }

  const cases: Array<[string, Seed, boolean]> = [
    [
      "a NULL summary with nothing else has no detail (defect: NULL counted as text)",
      { summary: null },
      false,
    ],
    [
      "an empty summary has no detail (defect: '' counted as text)",
      { summary: "" },
      false,
    ],
    [
      "a summary has detail (defect: the summary term dropped)",
      { summary: "x" },
      true,
    ],
    [
      "a current summary_en has detail (defect: enSummarySql ignored)",
      { summary: null, summaryEn: { text: "en", current: true } },
      true,
    ],
    [
      "a current empty summary_en over a raw tagline has no detail (defect: the no-text mark fell back to the tagline)",
      { summary: "Raw tagline", summaryEn: { text: "", current: true } },
      false,
    ],
    [
      "a stale summary_en over an empty summary has no detail (defect: stale translation counted)",
      { summary: "", summaryEn: { text: "en", current: false } },
      false,
    ],
    [
      "a VI-only summary has detail (defect: the VI summary term dropped)",
      { summary: null, summaryVi: "vi summary" },
      true,
    ],
    [
      "an empty VI summary has no detail (defect: '' VI counted as text)",
      { summary: null, summaryVi: "" },
      false,
    ],
    [
      "sources alone have detail (defect: the item_sources EXISTS term dropped)",
      { summary: null, sources: 3 },
      true,
    ],
    [
      "a whitespace summary has detail, as stripItemDetail treats it (defect: SQL trims where JS does not)",
      { summary: " " },
      true,
    ],
  ];

  function seedCase(seed: Seed, n: number) {
    const id = storyId(n);
    addStory(id, `src-${n}`, 10 - n * 0.01);
    sqlite
      .prepare("UPDATE items SET summary = ? WHERE id = ?")
      .run(seed.summary, id);
    if (seed.summaryEn) {
      const { r } = sqlite
        .prepare("SELECT source_revision AS r FROM items WHERE id = ?")
        .get(id) as { r: number };
      sqlite
        .prepare(
          "UPDATE items SET summary_en = ?, summary_en_revision = ? WHERE id = ?"
        )
        .run(seed.summaryEn.text, seed.summaryEn.current ? r : r + 7, id);
    }
    if (seed.summaryVi !== undefined) {
      sqlite
        .prepare(
          "INSERT INTO translations (item_id, lang, title, summary) VALUES (?, 'vi', ?, ?)"
        )
        .run(id, `VI ${id.slice(0, 8)}`, seed.summaryVi);
    }
    for (let p = 0; p < (seed.sources ?? 0); p++) {
      sqlite
        .prepare(
          "INSERT INTO item_sources (item_id, position, kind, url) VALUES (?, ?, 'support', ?)"
        )
        .run(id, p, `https://s.test/${n}/${p}`);
    }
    return id;
  }

  it.each(cases)("%s", async (_name, seed, expected) => {
    const id = seedCase(seed, 0);
    const collapsed = await getFeed(db, { readOrder: true, detail: false });
    const item = collapsed.days
      .flatMap((d) => d.items)
      .find((i) => i.id === id);
    expect(item?.lazyDetail).toBe(expected);
  });

  it("collapsed output equals the full output stripped, with the same trending (defect: SQL and stripItemDetail disagree)", async () => {
    for (const [n, [, seed]] of cases.entries()) seedCase(seed, n);
    const full = await getFeed(db, { readOrder: true });
    const collapsed = await getFeed(db, { readOrder: true, detail: false });
    const stripped = full.days.map((d) => ({
      ...d,
      items: d.items.map(stripItemDetail),
    }));
    expect(collapsed.days).toEqual(stripped);
    expect(JSON.stringify(collapsed.days)).toBe(JSON.stringify(stripped));
    expect(collapsed.trending).toEqual(full.trending);
    expect(
      collapsed.days.flatMap((d) => d.items).map((i) => i.lazyDetail)
    ).toEqual(cases.map(([, , expected]) => expected));
  });
});

describe("source_lang rides on every feed row", () => {
  it("is the stored language on full, collapsed and by-id reads", async () => {
    const [en, vi] = [storyId(0), storyId(1)];
    addStory(en, "hn", 5);
    addStory(vi, "vnexpress", 4);
    sqlite.prepare("UPDATE items SET source_lang = 'vi' WHERE id = ?").run(vi);

    const langs = (items: { id: string; source_lang: string }[]) =>
      Object.fromEntries(items.map((i) => [i.id, i.source_lang]));
    const expected = { [en]: "en", [vi]: "vi" };

    const full = await getFeed(db, { readOrder: true });
    const collapsed = await getFeed(db, { readOrder: true, detail: false });
    expect(langs(full.days.flatMap((d) => d.items))).toEqual(expected);
    expect(langs(collapsed.days.flatMap((d) => d.items))).toEqual(expected);
    expect(langs(await getItemsByIds(db, [en, vi]))).toEqual(expected);
  });
});

describe("a Vietnamese-source story reads in English from its stored en translation", () => {
  const viStory = storyId(0);
  const enStory = storyId(1);

  function seed(en: { title: string; summary: string | null } | null) {
    addStory(viStory, "vnexpress", 5);
    sqlite
      .prepare(
        "UPDATE items SET source_lang = 'vi', title = 'Tiêu đề gốc', summary = 'Tóm tắt gốc.' WHERE id = ?"
      )
      .run(viStory);
    if (en) {
      sqlite
        .prepare(
          "INSERT INTO translations (item_id, lang, title, summary) VALUES (?, 'en', ?, ?)"
        )
        .run(viStory, en.title, en.summary);
    }
  }

  const read = async () => {
    const full = (await getFeed(db, { readOrder: true })).days.flatMap(
      (d) => d.items
    );
    const collapsed = (
      await getFeed(db, { readOrder: true, detail: false })
    ).days.flatMap((d) => d.items);
    return {
      feed: full.find((i) => i.id === viStory),
      collapsed: collapsed.find((i) => i.id === viStory),
      byId: (await getItemsByIds(db, [viStory]))[0],
      story: await getStory(db, viStory),
    };
  };

  it("gives English readers the English title and summary and keeps the original in the Vietnamese slot (defect: English readers saw Vietnamese)", async () => {
    seed({ title: "English title", summary: "English summary." });
    const { feed, collapsed, byId, story } = await read();
    for (const item of [feed, byId, story]) {
      expect(item).toMatchObject({
        title: "English title",
        summary: "English summary.",
        title_vi: "Tiêu đề gốc",
        summary_vi: "Tóm tắt gốc.",
      });
    }
    expect(collapsed).toMatchObject({
      title: "English title",
      title_vi: "Tiêu đề gốc",
      lazyDetail: true,
    });
  });

  it("never fills an empty English summary from the Vietnamese original", async () => {
    seed({ title: "English title", summary: null });
    const { feed, story } = await read();
    for (const item of [feed, story]) {
      expect(item?.title).toBe("English title");
      expect(item?.summary).toBe("");
    }
  });

  it("keeps the plain columns when there is no English translation yet, and for English-source stories", async () => {
    seed(null);
    addStory(enStory, "hn", 4);
    sqlite
      .prepare(
        "INSERT INTO translations (item_id, lang, title, summary) VALUES (?, 'en', 'Ignored', 'Ignored.')"
      )
      .run(enStory);
    const { feed } = await read();
    expect(feed).toMatchObject({ title: "Tiêu đề gốc", title_vi: null });
    const plain = (await getItemsByIds(db, [enStory]))[0];
    expect(plain.title).toBe(`Story ${enStory.slice(0, 8)}`);
  });
});

describe("the day video rides on its day in /api/feed", () => {
  it("carries each language's video on its own day, and nulls on a day without one", async () => {
    const today = archiveDateOfSec(publishedAt);
    const yesterday = archiveDateOfSec(publishedAt - 86400);
    if (!today || !yesterday) throw new Error("no archive date");
    addStory(storyId(0), "hn", 5);
    sqlite
      .prepare(
        `INSERT INTO items (id, source_id, url, title, published_at, fetched_at,
           points, comments, rank_score, status, tags, source_lang, category)
         VALUES (?, 'src-y', 'https://news.test/y', 'Yesterday', ?, ?, 0, 0, 1, 'published', '[]', 'en', 'Models')`
      )
      .run(storyId(1), publishedAt - 86400, publishedAt - 86400);
    sqlite
      .prepare(
        `INSERT INTO day_videos (date, youtube_id, short_id, title, youtube_id_vi,
           created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0)`
      )
      .run(today, "fYgTeIlk29s", "Vt8vV-f8kCA", "AI;DR today", "Qw3rTyUi0pA");

    const feed = await getApiFeed("/api/feed?days=3");
    const byDate = new Map(feed.days.map((d) => [d.date, d]));
    expect(byDate.get(today)?.videos).toEqual({
      en: {
        youtube_id: "fYgTeIlk29s",
        short_id: "Vt8vV-f8kCA",
        title: "AI;DR today",
      },
      vi: { youtube_id: "Qw3rTyUi0pA", short_id: null, title: null },
    });
    expect(byDate.get(today)?.items.map((i) => i.id)).toEqual([storyId(0)]);
    expect(byDate.get(yesterday)?.videos).toEqual({ en: null, vi: null });
  });
});

describe("a TL;DR bullet keeps its picture when its story is outside the listed window", () => {
  const IMG = "https://cdn.example.com/older-story.jpg";

  function seedCited() {
    const [older, recent] = [storyId(40), storyId(41)];
    addStory(older, "src-older", 5);
    addStory(recent, "src-recent", 6);
    sqlite
      .prepare("UPDATE items SET published_at = ?, image_url = ? WHERE id = ?")
      .run(Math.floor(Date.now() / 1000) - 25 * 3600, IMG, older);
    const bullets = JSON.stringify([
      { text: "Cites the older story", item_ids: [older] },
      { text: "Cites the recent story", item_ids: [recent] },
    ]);
    sqlite
      .prepare(
        "INSERT INTO tldr_snapshots (date, bullets_en, bullets_vi, created_at) VALUES (?, ?, ?, ?)"
      )
      .run(archiveDateOfSec(publishedAt), bullets, bullets, 1);
    return { older, recent };
  }

  it("?days=1 reads a cited story older than a day by id (defect: row 2 of the live edition lost its picture)", async () => {
    const { older, recent } = seedCited();
    const feed = await getApiFeed("/api/feed?days=1");
    expect(feed.days.flatMap((d) => d.items.map((i) => i.id))).toEqual([
      recent,
    ]);
    expect(feed.tldr?.bullets_en[0]).toMatchObject({
      item_ids: [older],
      image_url: IMG,
      image_item_id: older,
    });
    expect(feed.tldr?.bullets_vi[0]?.image_item_id).toBe(older);
  });

  it("a story the window lists but that has no picture is not read again", async () => {
    const { recent } = seedCited();
    const seen: string[] = [];
    const spy = {
      prepare: (sql: string) => {
        seen.push(sql);
        return (db as unknown as { prepare: (s: string) => unknown }).prepare(
          sql
        );
      },
      batch: (stmts: never[]) =>
        (db as unknown as { batch: (s: never[]) => unknown }).batch(stmts),
    } as unknown as D1Database;
    const feed = await getFeed(spy, { days: 1 });
    expect(feed.tldr?.bullets_en[1]?.item_ids).toEqual([recent]);
    expect(feed.tldr?.bullets_en[1]?.image_url).toBeUndefined();
    const lookups = seen.filter((sql) => sql.includes("+status"));
    expect(lookups).toHaveLength(1);
  });

  it("the day archive resolves the same way", async () => {
    const { older } = seedCited();
    const date = archiveDateOfSec(publishedAt) as string;
    const archive = await getDayArchive(db, date);
    expect(archive.tldr?.bullets_en[0]?.image_item_id).toBe(older);
  });
});

describe("the brief's cards in the feed", () => {
  const [carded, bare] = [storyId(0), storyId(1)];

  beforeEach(() => {
    addStory(carded, "hn", 5);
    addStory(bare, "techcrunch-ai", 4);
    const bullets = JSON.stringify([
      { text: "One", item_ids: [carded, "ffffffff"] },
      { text: "Hai là một tin", item_ids: [bare] },
      "a bare string bullet",
    ]);
    sqlite
      .prepare(
        "INSERT INTO tldr_snapshots (date, bullets_en, bullets_vi, created_at) VALUES ('2027-01-02', ?, ?, 1)"
      )
      .run(bullets, bullets);
    const card = sqlite.prepare(
      `INSERT INTO story_cards (item_id, lang, headline, summary, more, facts, prompt_version, created_at)
       VALUES (?, ?, ?, 'S.', NULL, ?, 1, 1)`
    );
    card.run(carded, "en", "English", '[{"value":"60","label":"points"}]');
    card.run(carded, "vi", "Tiếng Việt", "[]");
    card.run(bare, "en", null, null);
    const source = sqlite.prepare(
      "INSERT INTO item_sources (item_id, position, kind, author, posted_at, url) VALUES (?, ?, 'x', ?, ?, ?)"
    );
    source.run(bare, 0, "late", 200, "https://news.test/late");
    source.run(bare, 1, "early", 100, "javascript:alert(1)");
    for (let i = 2; i < 25; i++) source.run(bare, i, null, null, null);
  });

  const en = {
    headline: "English",
    summary: "S.",
    more: null,
    facts: [{ value: "60", label: "points" }],
  };
  const vi = { ...en, headline: "Tiếng Việt", facts: [] };

  it("sends the asked language only, and both when none is asked", async () => {
    const text = async (url: string) =>
      (await getApiFeed(url)).briefCards?.[carded]?.text;
    expect(await text("/api/feed?lang=en")).toEqual({ en });
    expect(await text("/api/feed?lang=vi")).toEqual({ vi });
    expect(await text("/api/feed")).toEqual({ en, vi });
  });

  it("sends the sources of a lead with no card, oldest first, 20 at most", async () => {
    const { briefCards } = await getApiFeed("/api/feed?lang=en");
    expect(Object.keys(briefCards ?? {}).sort()).toEqual([carded, bare].sort());
    expect(briefCards?.[bare].text).toEqual({});
    expect(briefCards?.[bare].sources).toHaveLength(20);
    expect(briefCards?.[bare].sources.slice(0, 2)).toEqual([
      { kind: "x", author: "early", url: null },
      { kind: "x", author: "late", url: "https://news.test/late" },
    ]);
  });

  it("leaves them out of a search, a history read, an older day and a feed that did not ask", async () => {
    for (const url of [
      "/api/feed?lang=en&q=Story",
      "/api/feed?lang=en&history=1",
      `/api/feed?lang=en&before=${archiveDateOfSec(publishedAt + 86_400)}`,
    ]) {
      expect(await getApiFeed(url), url).not.toHaveProperty("briefCards");
    }
    expect(await getFeed(db)).not.toHaveProperty("briefCards");
  });

  it("gives the day page the card headline, and a story with no card its title", async () => {
    const date = archiveDateOfSec(publishedAt) as string;
    sqlite.prepare("UPDATE tldr_snapshots SET date = ?").run(date);
    const { headlines } = await getDayArchive(db, date);
    const title = sqlite
      .prepare("SELECT title FROM items WHERE id = ?")
      .get(bare)?.title;
    expect(headlines.en).toEqual(["English", title]);
    expect(headlines.vi).toEqual(["Tiếng Việt"]);
  });

  it("changes nothing else in the feed, sources included", async () => {
    for (const detail of [true, false]) {
      const plain = await getFeed(db, { detail });
      const { briefCards, ...rest } = await getFeed(db, {
        detail,
        briefCards: "en",
      });
      expect(briefCards).toBeDefined();
      expect(rest).toEqual({ ...plain, updatedAt: expect.any(Number) });
    }
  });
});

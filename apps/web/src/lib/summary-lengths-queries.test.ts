/**
 * What the API reads for the summary versions (ALGORITHM.md §9c): the feed's
 * LEFT JOIN against a real D1 (a hidden row never costs a story its place),
 * the story's own batch statement, and the feed's byte budget with every
 * story carrying both very short versions.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  boundFeedResponse,
  FEED_RESPONSE_MAX_BYTES,
  itemSelectSql,
} from "./feed-queries";
import { getStory } from "./story-queries";
import type { FeedItem, FeedResponse } from "./types";

function statements(sql: string): string[] {
  return sql
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "summary-lengths-queries-d1",
    workers: [
      {
        config: {
          name: "summary-lengths-queries-d1",
          compatibilityDate: "2026-09-25",
          manifest: {
            mainModule: "main.mjs",
            modules: {
              "main.mjs": {
                type: "esm",
                contents: "export default { fetch: () => new Response('ok') };",
              },
            },
          },
          env: { DB: { type: "d1" } },
        },
      },
    ],
  });
  db = await mf.getD1Database("DB");
  const dir = path.resolve(import.meta.dirname, "../../migrations");
  for (const name of [
    "0001_init.sql",
    "0003_llm_tokens.sql",
    "0006_item_content.sql",
    "0024_item_media_manifest.sql",
    "0049_item_votes.sql",
    "0055_items_summary_en.sql",
    "0093_story_summaries.sql",
  ])
    for (const sql of statements(readFileSync(path.join(dir, name), "utf8")))
      await db.prepare(sql).run();
  await db
    .prepare(
      "ALTER TABLE items ADD COLUMN source_lang TEXT NOT NULL DEFAULT 'en'"
    )
    .run();
  await db
    .prepare(
      "ALTER TABLE items ADD COLUMN source_revision INTEGER NOT NULL DEFAULT 0"
    )
    .run();
});

afterAll(async () => {
  await mf.dispose();
});

beforeEach(async () => {
  await db.batch([
    db.prepare("DELETE FROM story_summaries"),
    db.prepare("DELETE FROM translations"),
    db.prepare("DELETE FROM items"),
  ]);
  for (const id of ["with", "hidden", "none"]) {
    await db
      .prepare(
        `INSERT INTO items (id, source_id, url, title, summary, published_at, fetched_at, status)
         VALUES (?, 'hn', ?, ?, 'raw', 1, 1, 'published')`
      )
      .bind(id, `https://example.com/${id}`, `Story ${id}`)
      .run();
  }
});

async function addSummary(
  id: string,
  lang: "en" | "vi",
  length: "very_short" | "medium",
  body: string | null,
  hiddenAt: number | null = null
) {
  await db
    .prepare(
      `INSERT INTO story_summaries (item_id, lang, length, body, input_hash, prompt_version, created_at, hidden_at)
       VALUES (?, ?, ?, ?, 'h', 3, 1, ?)`
    )
    .bind(id, lang, length, body, hiddenAt)
    .run();
}

async function feedRows(lengths: boolean) {
  const { results } = await db
    .prepare(
      `${itemSelectSql({ reads: false, detail: true, lengths })} ORDER BY i.id`
    )
    .all<Record<string, unknown>>();
  return results;
}

describe("feed select with the very short versions", () => {
  it("sends a visible version, keeps a hidden row's story, and leaves a story with no rows in", async () => {
    await addSummary("with", "en", "very_short", "Short EN.");
    await addSummary("with", "vi", "very_short", "Ngắn VI.");
    await addSummary("hidden", "en", "very_short", "Hidden EN.", 5);
    await addSummary("hidden", "vi", "very_short", "Hiện VI.");
    const rows = await feedRows(true);
    const byId = Object.fromEntries(rows.map((r) => [r.id as string, r]));
    expect(Object.keys(byId).sort()).toEqual(["hidden", "none", "with"]);
    expect(byId.with.summary_very_short).toBe("Short EN.");
    expect(byId.with.summary_very_short_vi).toBe("Ngắn VI.");
    expect(byId.with.summary_lengths_v).toBe(3);
    expect(byId.hidden.summary_very_short).toBeNull();
    expect(byId.hidden.summary_very_short_vi).toBe("Hiện VI.");
    expect(byId.none.summary_very_short).toBeNull();
    expect(byId.none.summary_lengths_v).toBeNull();
  });

  it("never carries a rejected row's NULL body as text", async () => {
    await addSummary("with", "en", "very_short", null);
    const row = (await feedRows(true)).find((r) => r.id === "with");
    expect(row?.summary_very_short).toBeNull();
  });

  it("sends no new key and reads no new table with the flag off", async () => {
    const sql = itemSelectSql({ reads: false, detail: true });
    expect(sql).not.toContain("story_summaries");
    const keys = new Set(
      (await feedRows(false)).flatMap((r) => Object.keys(r))
    );
    expect(keys.has("summary_very_short")).toBe(false);
    expect(keys.has("summary_lengths_v")).toBe(false);
  });

  it("keeps the key order of a full row in a collapsed one", () => {
    const keys = (sql: string) =>
      [...sql.matchAll(/AS (\w+)/g)].map((m) => m[1]);
    const full = keys(
      itemSelectSql({ reads: false, detail: true, lengths: true })
    );
    const collapsed = keys(
      itemSelectSql({ reads: false, detail: false, lengths: true })
    );
    expect(collapsed).toContain("summary_very_short");
    const lengths = (aliases: string[]) =>
      aliases.filter((alias) => alias.startsWith("summary_"));
    expect(lengths(collapsed)).toEqual(lengths(full));
  });
});

type Row = Record<string, unknown>;

function storyDb(summaryRows: Row[]) {
  const item: Row = {
    id: "abcdef12deadbeefabcdef12deadbeefabcdef12deadbeefabcdef12deadbeef",
    url: "https://example.com/post",
    title: "A story",
    published_at: 1_700_000_000,
    image_url: null,
    media_manifest: null,
  };
  const seen: string[] = [];
  const reader = {
    prepare: (sql: string) => ({
      sql,
      bind() {
        return this;
      },
    }),
    async batch(stmts: { sql: string }[]) {
      seen.push(...stmts.map((s) => s.sql));
      return stmts.map((s) =>
        s.sql.includes("FROM story_summaries")
          ? { results: summaryRows }
          : s.sql.includes("item_sources")
            ? { results: [] }
            : s.sql.includes("item_content_log")
              ? { results: [] }
              : { results: [item] }
      );
    },
  } as unknown as Parameters<typeof getStory>[0];
  return { reader, seen, id: item.id as string };
}

describe("getStory with the summary versions", () => {
  it("carries the four versions and the prompt version, null where a language has none", async () => {
    const { id } = storyDb([]);
    const rows = [
      {
        item_id: "",
        lang: "en",
        length: "very_short",
        body: "VS",
        prompt_version: 1,
      },
      {
        item_id: "",
        lang: "en",
        length: "medium",
        body: "MD",
        prompt_version: 1,
      },
    ];
    const withId = storyDb(rows.map((r) => ({ ...r, item_id: id })));
    const story = await getStory(withId.reader, "abcdef12", {
      summaryLengths: true,
    });
    expect(story).toMatchObject({
      summary_very_short: "VS",
      summary_medium: "MD",
      summary_very_short_vi: null,
      summary_medium_vi: null,
      summary_lengths_v: 1,
    });
  });

  it("asks for no versions and sends no key with the flag off", async () => {
    const { reader, seen } = storyDb([]);
    const story = await getStory(reader, "abcdef12", {});
    expect(seen.some((sql) => sql.includes("story_summaries"))).toBe(false);
    expect(story).not.toBeNull();
    expect("summary_very_short" in (story as FeedItem)).toBe(false);
  });

  it("reads only visible rows with a body", () => {
    const source = readFileSync(
      path.resolve(import.meta.dirname, "story-queries.ts"),
      "utf8"
    );
    expect(source).toMatch(/body IS NOT NULL AND hidden_at IS NULL/);
  });
});

describe("feed byte budget", () => {
  it("keeps 312 stories with both very short versions under the cap", () => {
    const items: FeedItem[] = Array.from({ length: 312 }, (_, i) => ({
      id: `${i.toString(16).padStart(8, "0")}${"a".repeat(56)}`,
      url: `https://example.com/news/${i}/a-fairly-long-article-slug-here`,
      title: "A realistic story title that runs about seventy characters long",
      title_vi:
        "Một tiêu đề tiếng Việt thực tế dài khoảng tám mươi ký tự cho tin",
      summary: "s".repeat(200),
      summary_vi: "v".repeat(230),
      summary_very_short: "a".repeat(90),
      summary_very_short_vi: "b".repeat(105),
      summary_lengths_v: 1,
      category: "Models",
      published_at: 1_700_000_000 + i,
      points: 10,
      comments: 5,
      rank_score: 1.5,
      source_id: "source",
      source_lang: "en",
      tags: ["ai", "models", "release"],
      sources: Array.from({ length: 3 }, (_, j) => ({
        kind: "source",
        author: "author",
        posted_at: 1,
        quote: "q".repeat(200),
        url: `https://source.example/${i}/${j}`,
      })),
      llm_tokens: 0,
      image_url: `https://img.example/${i}.jpg`,
      vote_net: 0,
    }));
    const feed: FeedResponse = {
      tldr: null,
      days: [{ date: "2026-12-12", items, categoryCounts: { Models: 312 } }],
      categories: [{ name: "Models", count: 312 }],
      trending: [],
      totalStories: 312,
      updatedAt: 1,
      lastFetchedAt: 1,
      hasMore: false,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(feed)).length;
    expect(bytes).toBeLessThan(FEED_RESPONSE_MAX_BYTES);
    const bounded = boundFeedResponse(feed);
    expect(bounded.days[0].items).toHaveLength(312);
    expect(bounded.days[0].items[0].summary_very_short_vi).toBe(
      "b".repeat(105)
    );
  });
});

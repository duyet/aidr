import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getItemsByIds, itemSelectSql } from "../../src/lib/feed-queries.js";
import { STORIES_BY_ID_SQL } from "../../src/lib/public-queries.js";
import { getStory, idPrefixBinds } from "../../src/lib/story-queries.js";
import { IMAGES_SQL } from "../../src/lib/tldr-image-lookup.js";
import { MERGED_OFFICIAL_SQL } from "../ingest/dedupe.js";
import { VOTE_NET_LOOKUP_I } from "../ranking.js";

const migrationsDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../migrations"
);

function db() {
  const raw = new DatabaseSync(":memory:");
  for (const file of readdirSync(migrationsDir).sort()) {
    if (file.endsWith(".sql")) {
      raw.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
    }
  }
  return raw;
}

function plan(sql: string, args: readonly unknown[] = []): string {
  return (
    db()
      .prepare(`EXPLAIN QUERY PLAN ${sql.replace("{placeholders}", "?,?,?")}`)
      .all(...(args as never[])) as { detail: string }[]
  )
    .map((r) => r.detail)
    .join("\n");
}

const VOTE_LOOKUP =
  "SEARCH v USING INDEX sqlite_autoindex_item_votes_1 (item_id=?)";

function expectVoteLookup(queryPlan: string) {
  expect(queryPlan).toContain(VOTE_LOOKUP);
  expect(queryPlan).not.toMatch(/SCAN item_votes/);
  expect(queryPlan).not.toContain("MATERIALIZE vote_sum");
}

async function itemsByIdsSql(): Promise<string> {
  let seen = "";
  const recorder = {
    prepare(sql: string) {
      seen = sql;
      return { bind: () => ({ all: async () => ({ results: [] }) }) };
    },
  } as unknown as D1Database;
  await getItemsByIds(recorder, ["a"]);
  return seen;
}

describe("lookups by story id", () => {
  it.each([
    ["feed items by id", itemsByIdsSql],
    ["public digest stories", async () => STORIES_BY_ID_SQL],
    ["public digest images", async () => IMAGES_SQL],
    ["merged official rows", async () => MERGED_OFFICIAL_SQL],
  ])("seek the primary key for %s", async (_name, sql) => {
    const p = plan(await sql());
    expect(p).toContain("sqlite_autoindex_items_1 (id=?)");
    expect(p).not.toContain("idx_items_status");
  });
});

describe("vote net on a public read", () => {
  it("looks up one story's votes by primary key (defect: grouping item_votes scanned every vote on each homepage and story read)", async () => {
    const home = `${itemSelectSql({ reads: true, detail: false, views: true })} AND i.published_at >= ? AND i.published_at < ? ORDER BY i.published_at DESC LIMIT 500`;
    expectVoteLookup(plan(home, [0, 1]));
    expectVoteLookup(plan(await itemsByIdsSql(), ["[]"]));

    const seen: string[] = [];
    const stmt = {
      bind() {
        return stmt;
      },
      async all() {
        return { results: [] };
      },
    };
    await getStory(
      {
        prepare(sql: string) {
          seen.push(sql);
          return stmt;
        },
        async batch(statements: { all(): Promise<unknown> }[]) {
          return Promise.all(statements.map((statement) => statement.all()));
        },
      } as never,
      "abcdef12"
    );
    const voteSql = seen.filter((sql) => sql.includes("item_votes"));
    expect(voteSql).toHaveLength(1);
    expectVoteLookup(plan(voteSql[0] ?? "", idPrefixBinds("abcdef12")));
  });

  it("sums only that story's votes", () => {
    const raw = db();
    const id = "a".repeat(64);
    const other = "b".repeat(64);
    const insert = raw.prepare(
      `INSERT INTO items (id, source_id, url, title, published_at, fetched_at, rank_score, status)
       VALUES (?, 'hn', ?, ?, 1, 1, 1, 'published')`
    );
    insert.run(id, "https://example.com/a", "A");
    insert.run(other, "https://example.com/b", "B");
    const vote = raw.prepare(
      "INSERT INTO item_votes (item_id, user_id, value, updated_at) VALUES (?, ?, ?, 1)"
    );
    vote.run(id, "u1", 1);
    vote.run(id, "u2", -1);
    vote.run(id, "u3", 1);
    for (let i = 0; i < 40; i++) vote.run(other, `o${i}`, 1);
    const row = raw
      .prepare(`SELECT ${VOTE_NET_LOOKUP_I} FROM items i WHERE i.id = ?`)
      .get(id) as { vote_net: number };
    expect(row.vote_net).toBe(1);
  });
});

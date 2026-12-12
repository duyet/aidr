import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getItemsByIds } from "../../src/lib/feed-queries.js";
import { STORIES_BY_ID_SQL } from "../../src/lib/public-queries.js";
import { IMAGES_SQL } from "../../src/lib/tldr-image-lookup.js";
import { MERGED_OFFICIAL_SQL } from "../ingest/dedupe.js";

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

function plan(sql: string): string {
  return (
    db()
      .prepare(`EXPLAIN QUERY PLAN ${sql.replace("{placeholders}", "?,?,?")}`)
      .all() as { detail: string }[]
  )
    .map((r) => r.detail)
    .join("\n");
}

/** The SQL `getItemsByIds` really sends. */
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
  // With `status = ...` indexable, SQLite walked every published (or merged)
  // story through a status index to find a handful of ids: about 11,000 rows
  // read per call in D1, a third of all D1 query time.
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

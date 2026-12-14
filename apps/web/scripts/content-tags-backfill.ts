#!/usr/bin/env tsx
/**
 * Backfill item_tags for published stories (plans/content-tags-2026-12.md).
 *
 * Usage (from apps/web):
 *   pnpm exec tsx scripts/content-tags-backfill.ts [--days 30] [--out <file.sql>]
 *   pnpm exec tsx scripts/content-tags-backfill.ts --days 30 --apply   (owner only)
 *
 * Reads published stories of the last --days from production D1 (SELECT
 * only), derives their tags with the same `deriveFacets` ingest uses (rules
 * and registries; old rows have no scorer answers) and writes the
 * statements `itemTagStatements` would run to --out. It prints coverage per
 * facet. Nothing is written to D1 unless --apply is passed; --apply runs the
 * file with `wrangler d1 execute DB --remote --file`. The statements are
 * idempotent, so a second apply changes 0 rows.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { FACETS } from "../src/lib/tag-facets";
import {
  DELETE_STALE_ITEM_TAGS_SQL,
  ingestDay,
  rowsJson,
  UPSERT_ITEM_TAGS_SQL,
} from "../worker/item-tags";
import { deriveFacets } from "../worker/tag-facets";
import { wranglerSelect } from "./cf-d1";

interface Args {
  days: number;
  out: string;
  apply: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    days: 30,
    out: "content-tags-backfill.sql",
    apply: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--days") args.days = Number(argv[++i]);
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--apply") args.apply = true;
    else throw new Error(`unknown argument ${a}`);
  }
  if (!Number.isInteger(args.days) || args.days < 1) {
    throw new Error("--days must be a positive integer");
  }
  return args;
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

function literal(sql: string, values: string[]): string {
  return sql.replace(/\?(\d)/g, (_, n: string) => quote(values[Number(n) - 1]));
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const since = Math.floor(Date.now() / 1000) - args.days * 86_400;
  const rows = wranglerSelect(
    `SELECT id, source_id, url, title, category, tags, fetched_at
     FROM items WHERE status = 'published' AND fetched_at >= ${since}`
  );
  const statements: string[] = [];
  const covered = new Map<string, number>();
  for (const row of rows) {
    const id = String(row.id);
    const tags = deriveFacets({
      title: String(row.title ?? ""),
      sourceId: String(row.source_id),
      url: String(row.url ?? ""),
      category: row.category ? String(row.category) : null,
      labels: JSON.parse(String(row.tags ?? "[]")) as string[],
    });
    const json = rowsJson(tags);
    statements.push(
      `${literal(DELETE_STALE_ITEM_TAGS_SQL, [id, json])};`,
      `${literal(UPSERT_ITEM_TAGS_SQL, [id, ingestDay(Number(row.fetched_at)), json])};`
    );
    for (const facet of new Set(tags.map((t) => t.facet))) {
      covered.set(facet, (covered.get(facet) ?? 0) + 1);
    }
  }
  writeFileSync(args.out, `${statements.join("\n")}\n`);
  console.log(
    `${rows.length} published stories in ${args.days} days -> ${args.out} (${statements.length} statements)`
  );
  for (const facet of FACETS) {
    const n = covered.get(facet) ?? 0;
    console.log(
      `  ${facet.padEnd(9)} ${String(n).padStart(5)}  ${((100 * n) / Math.max(1, rows.length)).toFixed(1)}%`
    );
  }
  if (!args.apply) {
    console.log(
      "dry run: nothing written. The remote apply (--apply) is an owner step."
    );
    return;
  }
  execFileSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", "DB", "--remote", "--file", args.out],
    { stdio: "inherit" }
  );
}

main();

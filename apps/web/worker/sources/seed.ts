/**
 * Runtime seed for the `sources` table.
 *
 * The SQL is derived from the list in `./catalog.ts`, the same list
 * `migrations/0027_source_registry.sql` is generated from, so ingest can seed
 * before migrations are applied and a registry source cannot reach one and
 * miss the other. `worker/__tests__/source-catalog.test.ts` asserts the two
 * agree byte for byte.
 */
import { buildSourceSeedSql } from "./catalog.js";

export const VENDOR_BLOG_SEED_SQL = `${buildSourceSeedSql().trim()}\n`;

/** The Worker isolate is long-lived, so without this flag the upsert would
 *  re-run on every ingest: idempotent, but a needless write. */
let seeded = false;

export async function ensureVendorBlogSources(db: D1Database): Promise<void> {
  if (seeded) return;
  await db.prepare(VENDOR_BLOG_SEED_SQL.trim()).run();
  seeded = true;
}

/** Test helper — Worker isolate is long-lived; tests share the module. */
export function resetVendorBlogSeedCache(): void {
  seeded = false;
}

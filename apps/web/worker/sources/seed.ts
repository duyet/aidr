import { buildSourceSeedSql } from "./catalog.js";

export const VENDOR_BLOG_SEED_SQL = `${buildSourceSeedSql().trim()}\n`;

let seeded = false;

export async function ensureVendorBlogSources(db: D1Database): Promise<void> {
  if (seeded) return;
  await db.prepare(VENDOR_BLOG_SEED_SQL.trim()).run();
  seeded = true;
}

export function resetVendorBlogSeedCache(): void {
  seeded = false;
}

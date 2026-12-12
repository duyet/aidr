import { describe, expect, it } from "vitest";
import { parseSourceInsertRows, SOURCE_REGISTRY } from "../sources/catalog.js";
import {
  ensureVendorBlogSources,
  resetVendorBlogSeedCache,
  VENDOR_BLOG_SEED_SQL,
} from "../sources/seed.js";

describe("ensureVendorBlogSources", () => {
  it("carries every registry row, including the ones this issue added", () => {
    for (const spec of SOURCE_REGISTRY) {
      expect(VENDOR_BLOG_SEED_SQL).toContain(`'${spec.id}'`);
    }
    expect(VENDOR_BLOG_SEED_SQL).toContain("'vnexpress-tech'");
    expect(VENDOR_BLOG_SEED_SQL).toContain("'techcrunch-ai'");
    expect(VENDOR_BLOG_SEED_SQL).toContain("'arstechnica-ai'");
  });

  it("runs the seed SQL once", async () => {
    resetVendorBlogSeedCache();
    let runs = 0;
    const db = {
      prepare(sql: string) {
        expect(sql).toContain("INSERT INTO sources");
        return {
          run: async () => {
            runs += 1;
          },
        };
      },
    } as unknown as D1Database;
    await ensureVendorBlogSources(db);
    await ensureVendorBlogSources(db);
    expect(runs).toBe(1);
  });

  it("is safe to run against a database that already has the rows", () => {
    expect(VENDOR_BLOG_SEED_SQL).toContain("ON CONFLICT(id) DO UPDATE SET");
    const conflict = VENDOR_BLOG_SEED_SQL.slice(
      VENDOR_BLOG_SEED_SQL.indexOf("ON CONFLICT")
    );
    expect(conflict).toContain("name = excluded.name");
    expect(conflict).toContain("type = excluded.type");
    expect(conflict).toContain("config = excluded.config");
    expect(conflict).not.toMatch(/enabled\s*=/);
  });

  it("seeds each registry row with its own enabled flag", () => {
    const seeded = parseSourceInsertRows(VENDOR_BLOG_SEED_SQL);
    expect(seeded).toHaveLength(SOURCE_REGISTRY.length);
    for (const row of seeded) {
      const spec = SOURCE_REGISTRY.find((s) => s.id === row.id);
      expect(row.enabled, row.id).toBe(spec?.enabled);
    }
  });
});

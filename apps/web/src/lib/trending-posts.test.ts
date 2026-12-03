import { afterEach, describe, expect, it, vi } from "vitest";
import type { DbReader } from "./db";
import { getTrendingPosts } from "./trending-posts";

const NOW = 1_800_000_000_000;

function fakeDb(rows: unknown[] | Error) {
  const binds: unknown[][] = [];
  const sqls: string[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...args: unknown[]) => {
        sqls.push(sql);
        binds.push(args);
        return {
          all: async () => {
            if (rows instanceof Error) throw rows;
            return { results: rows };
          },
        };
      },
    }),
  } as unknown as DbReader;
  return { db, binds, sqls };
}

afterEach(() => vi.restoreAllMocks());

describe("getTrendingPosts", () => {
  it("maps each channel to its own language, in seconds, newest first", async () => {
    const { db } = fakeDb([
      { channel: "telegram-en", item_id: "a", posted_at: NOW - 1_000 },
      { channel: "telegram", item_id: "b", posted_at: NOW - 2_000 },
      { channel: "facebook-en", item_id: "c", posted_at: NOW - 3_000 },
    ]);
    expect(await getTrendingPosts(db, NOW)).toEqual([
      { id: "a", lang: "en", posted_at: (NOW - 1_000) / 1000 },
      { id: "b", lang: "vi", posted_at: (NOW - 2_000) / 1000 },
    ]);
  });

  it("asks only for trending rows of the last 48 hours, never digests", async () => {
    const { db, binds, sqls } = fakeDb([]);
    await getTrendingPosts(db, NOW);
    expect(sqls[0]).toContain("NOT LIKE 'digest:%'");
    expect(sqls[0]).toContain("JOIN items");
    expect(binds[0]).toEqual([NOW - 48 * 3600 * 1000]);
  });

  it("caps each language at 20 without one language crowding out the other", async () => {
    const rows = [
      ...Array.from({ length: 30 }, (_, i) => ({
        channel: "telegram-en",
        item_id: `en-${i}`,
        posted_at: NOW - i,
      })),
      { channel: "telegram", item_id: "vi-0", posted_at: NOW - 50 },
    ];
    const posts = await getTrendingPosts(fakeDb(rows).db, NOW);
    expect(posts.filter((p) => p.lang === "en")).toHaveLength(20);
    expect(posts.filter((p) => p.lang === "vi")).toHaveLength(1);
  });

  it("logs and returns [] when the query fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const posts = await getTrendingPosts(
      fakeDb(new Error("no such table: notifications")).db,
      NOW
    );
    expect(posts).toEqual([]);
    expect(error).toHaveBeenCalled();
  });
});

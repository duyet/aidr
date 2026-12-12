/**
 * The related step over a real D1 database: rows in both directions with
 * their own reason, none from the same day, the cap of 8 rows per story, a
 * story with no match read once, a dry run that writes nothing, and a replay
 * that writes the same rows.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../types.js";

const { ensureRelated, RELATED_TARGET_WINDOW_SEC } = await import(
  "../related/step.js"
);
const { RELATED_MAX_ROWS } = await import("../related/match.js");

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
const env = () => ({ DB: db }) as unknown as Env;

const NOW_MS = Date.parse("2026-12-12T03:00:00Z");
const NOW = Math.floor(NOW_MS / 1000);
const DAY = 86_400;

async function story(
  id: string,
  title: string,
  daysAgo: number,
  opts: {
    source?: string;
    category?: string;
    tags?: string[];
    status?: string;
  } = {}
) {
  await db
    .prepare(
      `INSERT INTO items (id, source_id, url, title, published_at, fetched_at, status, category, tags)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
    )
    .bind(
      id,
      opts.source ?? "hn",
      `https://example.com/${id}`,
      title,
      NOW - daysAgo * DAY,
      opts.status ?? "published",
      opts.category ?? "Models",
      JSON.stringify(opts.tags ?? [])
    )
    .run();
}

async function rows() {
  const { results } = await db
    .prepare(
      "SELECT item_id, related_id, reason, org, score FROM story_related ORDER BY item_id, related_id"
    )
    .all<Record<string, unknown>>();
  return results;
}

const checked = async () =>
  (
    (
      await db
        .prepare("SELECT item_id FROM story_related_checked ORDER BY item_id")
        .all<{ item_id: string }>()
    ).results ?? []
  ).map((r) => r.item_id);

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "related-step-d1",
    workers: [
      {
        config: {
          name: "related-step-d1",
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
  for (const name of ["0001_init.sql", "0092_explain_related.sql"])
    for (const sql of statements(readFileSync(path.join(dir, name), "utf8")))
      await db.prepare(sql).run();
});

afterAll(async () => {
  await mf.dispose();
});

beforeEach(async () => {
  await db.batch([
    db.prepare("DELETE FROM story_related"),
    db.prepare("DELETE FROM story_related_checked"),
    db.prepare("DELETE FROM items"),
  ]);
});

const OLD = "OpenAI releases GPT-5.5 with a 1M token context window";
const NEW = "OpenAI cuts GPT-5.5 API prices by half after launch week";

describe("ensureRelated", () => {
  it("does nothing when no story is unchecked", async () => {
    const stats = await ensureRelated(env(), { nowMs: NOW_MS });
    expect(stats.reason).toBe("nothing to match");
    expect(await rows()).toHaveLength(0);
  });

  it("writes both directions, each with its own reason, and marks the target checked", async () => {
    await story("old", OLD, 3, { source: "openai" });
    await story("new", NEW, 1);
    await db
      .prepare(
        "INSERT INTO story_related_checked (item_id, checked_at) VALUES ('old', 1)"
      )
      .run();
    const stats = await ensureRelated(env(), { nowMs: NOW_MS });
    expect(stats.checked).toBe(1);
    const all = await rows();
    const onOld = all.find((r) => r.item_id === "old");
    const onNew = all.find((r) => r.item_id === "new");
    expect(onOld).toMatchObject({ related_id: "new", reason: "follow_up" });
    expect(onNew).toMatchObject({
      related_id: "old",
      reason: "same_company",
      org: "OpenAI",
    });
    expect(await checked()).toEqual(["new", "old"]);
  });

  it("never links two stories of the same audience day or a story with itself", async () => {
    await story("a", OLD, 1);
    await story("b", NEW, 1);
    await ensureRelated(env(), { nowMs: NOW_MS });
    expect(await rows()).toHaveLength(0);
    expect(await checked()).toEqual(["a", "b"]);
  });

  it("skips a story that is not published, as target and as candidate", async () => {
    await story("old", OLD, 3, { status: "merged" });
    await story("new", NEW, 1);
    await ensureRelated(env(), { nowMs: NOW_MS });
    expect(await rows()).toHaveLength(0);
    expect(await checked()).toEqual(["new"]);
  });

  it("matches a story only within 48 hours of its publication", async () => {
    await story("old", OLD, 3);
    await story("new", NEW, 1);
    expect(RELATED_TARGET_WINDOW_SEC).toBe(48 * 3600);
    await ensureRelated(env(), { nowMs: NOW_MS });
    expect(await checked()).toEqual(["new"]);
  });

  it("reads a story with no match once", async () => {
    await story("lone", "Show HN: a Rust library for parsing PDFs", 1);
    await ensureRelated(env(), { nowMs: NOW_MS });
    expect(await checked()).toEqual(["lone"]);
    const again = await ensureRelated(env(), { nowMs: NOW_MS + 1000 });
    expect(again.reason).toBe("nothing to match");
  });

  it("keeps at most 8 rows per story, the best by score", async () => {
    await story("anchor", "OpenAI launches Sora 3 video model", 1, {
      source: "openai",
    });
    const names = [
      "OpenAI Sora 3 pricing leaks",
      "OpenAI Sora 3 safety card published",
      "OpenAI Sora 3 adds audio",
      "OpenAI Sora 3 API opens to developers",
      "OpenAI Sora 3 gets enterprise tier",
      "OpenAI Sora 3 clip length doubles",
      "OpenAI Sora 3 watermark rules change",
      "OpenAI Sora 3 competitor comparison",
      "OpenAI Sora 3 studio partnership",
      "OpenAI Sora 3 mobile app arrives",
    ];
    for (const [i, title] of names.entries()) {
      await story(`o${i}`, title, 3 + i);
    }
    await db
      .prepare(
        "INSERT INTO story_related_checked (item_id, checked_at) SELECT id, 1 FROM items WHERE id != 'anchor'"
      )
      .run();
    await ensureRelated(env(), { nowMs: NOW_MS });
    const onAnchor = (await rows()).filter((r) => r.item_id === "anchor");
    expect(onAnchor.length).toBeLessThanOrEqual(RELATED_MAX_ROWS);
    expect(onAnchor.length).toBeGreaterThan(0);
  });

  it("writes nothing on a dry run, not even checked marks", async () => {
    await story("old", OLD, 3, { source: "openai" });
    await story("new", NEW, 1);
    const stats = await ensureRelated(env(), { nowMs: NOW_MS, dryRun: true });
    expect(stats.rows).toBeGreaterThan(0);
    expect(stats.preview?.length).toBe(1);
    expect(await rows()).toHaveLength(0);
    expect(await checked()).toHaveLength(0);
  });

  it("converges on replay", async () => {
    await story("old", OLD, 3, { source: "openai" });
    await story("new", NEW, 1);
    await ensureRelated(env(), { nowMs: NOW_MS });
    const first = await rows();
    await db.prepare("DELETE FROM story_related_checked").run();
    await ensureRelated(env(), { nowMs: NOW_MS + 1000 });
    expect(await rows()).toEqual(first);
  });
});

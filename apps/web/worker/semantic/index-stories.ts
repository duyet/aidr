import { chunk } from "../chunk.js";
import type { Env } from "../types.js";
import {
  EMBEDDING_MODEL,
  type SemanticConfig,
  semanticConfig,
} from "./config.js";
import { embedTexts, storyText, withTimeout } from "./embed.js";
import { pruneUsage, reserveUsage } from "./usage.js";

const INDEX_PER_RUN = 100;
const PRUNE_PER_RUN = 500;
const DELETE_CHUNK = 100;
const EMBED_TIMEOUT_MS = 30_000;
const INDEX_TIMEOUT_MS = 20_000;
const FRESH_SEC = 72 * 3600;

export interface SemanticIndexStats {
  indexed: number;
  pruned: number;
  reason: string;
}

/**
 * Stories published after this second belong in the index: the retention
 * window, cut shorter when it holds more than `maxVectors` stories. What is
 * stored is a subset of this window, so it cannot pass the limit.
 */
async function windowStart(
  db: D1Database,
  config: SemanticConfig,
  nowSec: number
): Promise<number> {
  const retention = nowSec - config.retentionDays * 86_400;
  const row = await db
    .prepare(
      `SELECT published_at FROM items WHERE status = 'published'
        ORDER BY published_at DESC LIMIT 1 OFFSET ?`
    )
    .bind(config.maxVectors)
    .first<{ published_at: number }>();
  return Math.max(retention, row?.published_at ?? 0);
}

async function prune(
  env: Env,
  index: Vectorize,
  since: number
): Promise<{ pruned: number; done: boolean }> {
  const { results } = await env.DB.prepare(
    `SELECT v.item_id FROM story_vectors v
       LEFT JOIN items i ON i.id = v.item_id
      WHERE v.published_at <= ? OR i.id IS NULL OR i.status != 'published'
      LIMIT ?`
  )
    .bind(since, PRUNE_PER_RUN)
    .all<{ item_id: string }>();
  const ids = (results ?? []).map((r) => r.item_id);
  // Vectors first: a failure leaves the rows, and the next run tries again.
  for (const part of chunk(ids, DELETE_CHUNK)) {
    await withTimeout(
      index.deleteByIds(part),
      INDEX_TIMEOUT_MS,
      "vector delete"
    );
    const list = JSON.stringify(part);
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM story_vectors WHERE item_id IN (SELECT value FROM json_each(?))"
      ).bind(list),
      env.DB.prepare(
        "DELETE FROM story_similar WHERE item_id IN (SELECT value FROM json_each(?))"
      ).bind(list),
    ]);
  }
  return { pruned: ids.length, done: ids.length < PRUNE_PER_RUN };
}

interface Row {
  id: string;
  title: string;
  summary: string | null;
  published_at: number;
}

/**
 * Embeds published stories that are not in the index yet, newest first, so
 * the same step keeps up with new stories and backfills old ones. Backfill
 * may use half of the day's texts; the rest stays for ingest and search.
 */
export async function indexStories(
  env: Env,
  nowMs: number
): Promise<SemanticIndexStats> {
  const config = semanticConfig(env);
  const index = env.STORY_VECTORS;
  const stats: SemanticIndexStats = { indexed: 0, pruned: 0, reason: "" };
  if (!config.index) return { ...stats, reason: "flag off" };
  if (!env.AI || !index) {
    return { ...stats, reason: "AI or Vectorize binding missing" };
  }
  const nowSec = Math.floor(nowMs / 1000);
  await pruneUsage(env.DB, nowMs);
  const since = await windowStart(env.DB, config, nowSec);
  const removed = await prune(env, index, since);
  stats.pruned = removed.pruned;
  if (!removed.done) return { ...stats, reason: "pruning old vectors first" };

  const { results } = await env.DB.prepare(
    `SELECT i.id, i.title, i.summary, i.published_at FROM items i
       LEFT JOIN story_vectors v ON v.item_id = i.id AND v.model = ?
      WHERE i.status = 'published' AND i.published_at > ? AND v.item_id IS NULL
      ORDER BY i.published_at DESC LIMIT ?`
  )
    .bind(EMBEDDING_MODEL, since, INDEX_PER_RUN)
    .all<Row>();
  const rows = results ?? [];
  const fresh = rows.filter((r) => r.published_at >= nowSec - FRESH_SEC);
  const older = rows.slice(fresh.length);
  const groups: [Row[], number][] = [
    [fresh, config.dailyTexts],
    [older, Math.floor(config.dailyTexts / 2)],
  ];
  for (const [group, cap] of groups) {
    if (group.length === 0) continue;
    if (!(await reserveUsage(env.DB, "texts", group.length, cap, nowMs))) {
      stats.reason = "daily text cap reached";
      continue;
    }
    const vectors = await embedTexts(
      env,
      group.map((r) => storyText(r.title, r.summary)),
      EMBED_TIMEOUT_MS
    );
    await withTimeout(
      index.upsert(
        group.map((r, at) => ({
          id: r.id,
          values: vectors[at],
          metadata: { published_at: r.published_at },
        }))
      ),
      INDEX_TIMEOUT_MS,
      "vector upsert"
    );
    const insert = env.DB.prepare(
      `INSERT INTO story_vectors (item_id, published_at, model, embedded_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET
         published_at = excluded.published_at, model = excluded.model,
         embedded_at = excluded.embedded_at`
    );
    await env.DB.batch(
      group.map((r) =>
        insert.bind(r.id, r.published_at, EMBEDDING_MODEL, nowSec)
      )
    );
    stats.indexed += group.length;
  }
  stats.reason ||= rows.length === 0 ? "index up to date" : "";
  return stats;
}

import { chunk } from "../chunk.js";
import { mapWithConcurrency } from "../concurrency.js";
import { isTitleNearDuplicate } from "../dedupe.js";
import { semanticConfig } from "../semantic/config.js";
import { VECTOR_SETTLE_SEC } from "../semantic/dedupe.js";
import { withTimeout } from "../semantic/embed.js";
import { reserveUsage } from "../semantic/usage.js";
import type { Env } from "../types.js";
import { audienceDay } from "./match.js";
import { RELATED_TARGET_WINDOW_SEC } from "./step.js";

const MAX_TARGETS = 40;
const TOP_K = 20;
const MAX_PER_STORY = 5;
const QUERY_TIMEOUT_MS = 10_000;
const CONCURRENCY = 5;

interface Story {
  id: string;
  title: string;
  published_at: number;
}

/**
 * Embedding matches for stories the word and company rules miss. Same guards
 * as `matchRelated`: never the same audience day, never a near-duplicate
 * headline. A score at the duplicate threshold is a missed merge, not a
 * related story, so it is left out too.
 */
export function similarPairs(
  story: Story,
  candidates: readonly (Story & { score: number })[],
  bounds: { min: number; below: number }
): { id: string; score: number }[] {
  return candidates
    .filter(
      (c) =>
        c.id !== story.id &&
        c.score >= bounds.min &&
        c.score < bounds.below &&
        audienceDay(c.published_at) !== audienceDay(story.published_at) &&
        !isTitleNearDuplicate(story.title, c.title)
    )
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, MAX_PER_STORY)
    .map(({ id, score }) => ({ id, score: Math.round(score * 1000) / 1000 }));
}

export async function ensureSimilar(
  env: Env,
  nowMs: number
): Promise<{ checked: number; rows: number; reason: string }> {
  const config = semanticConfig(env);
  const index = env.STORY_VECTORS;
  if (config.related === "off")
    return { checked: 0, rows: 0, reason: "flag off" };
  if (!index)
    return { checked: 0, rows: 0, reason: "Vectorize binding missing" };
  const nowSec = Math.floor(nowMs / 1000);
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.title, i.published_at
       FROM story_vectors v JOIN items i ON i.id = v.item_id
      WHERE v.published_at >= ? AND v.related_at IS NULL
        AND v.embedded_at <= ? AND i.status = 'published'
      ORDER BY v.published_at DESC LIMIT ?`
  )
    .bind(
      nowSec - RELATED_TARGET_WINDOW_SEC,
      nowSec - VECTOR_SETTLE_SEC,
      MAX_TARGETS
    )
    .all<Story>();
  const targets = results ?? [];
  if (targets.length === 0)
    return { checked: 0, rows: 0, reason: "nothing to match" };
  if (
    !(await reserveUsage(
      env.DB,
      "queries",
      targets.length,
      config.dailyQueries,
      nowMs
    ))
  ) {
    return { checked: 0, rows: 0, reason: "daily query cap reached" };
  }
  const found = await mapWithConcurrency(targets, CONCURRENCY, async (t) => {
    const { matches } = await withTimeout(
      index.queryById(t.id, { topK: TOP_K, returnValues: true }),
      QUERY_TIMEOUT_MS,
      "vector query"
    );
    return matches;
  });
  const ids = [...new Set(found.flat().map((m) => m.id))];
  const stories = new Map<string, Story>();
  for (const part of chunk(ids, 90)) {
    const { results: rows } = await env.DB.prepare(
      `SELECT id, title, published_at FROM items
        WHERE +status = 'published' AND id IN (${part.map(() => "?").join(",")})`
    )
      .bind(...part)
      .all<Story>();
    for (const row of rows ?? []) stories.set(row.id, row);
  }

  const upsert = env.DB.prepare(
    `INSERT INTO story_similar (item_id, related_id, score, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(item_id, related_id) DO UPDATE SET score = excluded.score`
  );
  const mark = env.DB.prepare(
    "UPDATE story_vectors SET related_at = ? WHERE item_id = ?"
  );
  const statements: D1PreparedStatement[] = [];
  for (const [at, target] of targets.entries()) {
    const candidates = found[at].flatMap(({ id, score }) => {
      const story = stories.get(id);
      return story ? [{ ...story, score }] : [];
    });
    for (const { id, score } of similarPairs(target, candidates, {
      min: config.relatedMin,
      below: config.duplicateMin,
    })) {
      statements.push(
        upsert.bind(target.id, id, score, nowSec),
        upsert.bind(id, target.id, score, nowSec)
      );
    }
  }
  const rows = statements.length;
  statements.push(...targets.map((t) => mark.bind(nowSec, t.id)));
  for (const batch of chunk(statements, 50)) await env.DB.batch(batch);
  return {
    checked: targets.length,
    rows,
    reason: `${targets.length} stories matched, ${rows} rows${config.related === "shadow" ? ", not served" : ""}`,
  };
}

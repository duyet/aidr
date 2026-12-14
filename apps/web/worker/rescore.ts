import { purgeStoryHtml } from "../src/lib/global-html-cache.js";
import { RELEVANCE_THRESHOLD } from "./ingest/context.js";
import { parseTagsJson } from "./ingest/write-plan.js";
import { facetTagStatements } from "./item-tags.js";
import { scoreItems } from "./llm/score.js";
import { type RankableRow, rankScoreForRow } from "./ranking.js";
import { ruleKind } from "./tag-facets.js";
import { toEpochSeconds } from "./time.js";
import { learningDayKey, recordTopicDaily } from "./topic-learning.js";
import {
  normalizeTopicName,
  normalizeTopics,
  type ScoredStoryTags,
} from "./topics.js";
import type { Env } from "./types.js";

interface RescoreRow extends RankableRow {
  id: string;
  title: string;
  summary: string | null;
  tags: string | null;
  fetched_at: number;
}

export async function rescoreItems(
  env: Env,
  rows: readonly RescoreRow[]
): Promise<{ scored: number; tokens: number }> {
  if (rows.length === 0) return { scored: 0, tokens: 0 };

  const results = await scoreItems(
    env,
    rows.map((row, i) => ({
      i,
      id: row.id,
      title: row.title,
      summary: row.summary ?? undefined,
      source: row.source_id,
    }))
  );

  const storiesById = new Map<string, ScoredStoryTags>();
  const scored: { row: RescoreRow; result: (typeof results)[number] }[] = [];
  for (const result of results) {
    const row = rows[result.i];
    if (!row) continue;
    scored.push({ row, result });
    storiesById.set(row.id, {
      tags: result.tags,
      title: row.title,
      sourceId: row.source_id,
    });
  }

  const nowMs = Date.now();
  const canonicalTags = await normalizeTopics(env, storiesById, nowMs);
  await recordAddedTags(
    env.DB,
    scored.map(({ row }) => row),
    canonicalTags
  );

  let tokens = 0;
  const statements = scored.flatMap(({ row, result }) => {
    tokens += result.tokens;
    const tags = canonicalTags.get(row.id) ?? result.tags;
    const category = result.category || null;
    const update = env.DB.prepare(
      `UPDATE items SET
         llm_relevance = ?, llm_importance = ?, llm_quality = ?,
         category = ?, tags = ?, rank_score = ?,
         status = CASE WHEN status = 'published' AND ? < ?
           THEN 'rejected' ELSE status END
       WHERE id = ?`
    ).bind(
      result.relevance,
      result.importance,
      result.quality,
      category,
      JSON.stringify(tags),
      rankScoreForRow(row, nowMs, {
        ...result,
        kind: ruleKind({ title: row.title, sourceId: row.source_id, category }),
      }),
      result.relevance,
      RELEVANCE_THRESHOLD,
      row.id
    );
    return [
      update,
      ...facetTagStatements(env.DB, row.id, toEpochSeconds(row.fetched_at), {
        title: row.title,
        sourceId: row.source_id,
        url: row.signal_url ?? "",
        category,
        labels: tags,
        scorer: result.facets,
      }),
    ];
  });
  if (statements.length > 0) await env.DB.batch(statements);
  await purgeStoryHtml(
    env,
    scored.map(({ row }) => row.id)
  );
  return { scored: scored.length, tokens };
}

async function recordAddedTags(
  db: D1Database,
  rows: readonly RescoreRow[],
  canonicalTags: ReadonlyMap<string, string[]>
): Promise<void> {
  const countsByDay = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const counted = new Set(parseTagsJson(row.tags).map(normalizeTopicName));
    const added = new Set(
      (canonicalTags.get(row.id) ?? [])
        .map(normalizeTopicName)
        .filter((name) => name && !counted.has(name))
    );
    if (added.size === 0) continue;
    const day = learningDayKey(toEpochSeconds(row.fetched_at) * 1000);
    const counts = countsByDay.get(day) ?? new Map<string, number>();
    for (const name of added) counts.set(name, (counts.get(name) ?? 0) + 1);
    countsByDay.set(day, counts);
  }
  try {
    for (const [day, counts] of countsByDay) {
      await recordTopicDaily(
        db,
        [...counts].map(([topic, count]) => ({ topic, count })),
        day
      );
    }
  } catch (error) {
    console.error("rescore: recording added tags failed:", error);
  }
}

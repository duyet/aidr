/**
 * The `related` ingest step (ALGORITHM.md §10g, tables `story_related` and
 * `story_related_checked`, migration 0092). Writes the "More on this" rows
 * of a story: other days' stories that follow up on it, share its field or
 * come from the same company. No LLM. The API reads the best 4 rows whose
 * story is still published.
 */
import { chunk } from "../chunk.js";
import type { Env } from "../types.js";
import {
  matchRelated,
  RELATED_MAX_ROWS,
  type RelatedCandidate,
  type RelatedReason,
} from "./match.js";

/** A story is matched once, within this long of being published. */
export const RELATED_TARGET_WINDOW_SEC = 48 * 3600;
/** The stories a target is compared with. */
export const RELATED_CANDIDATE_WINDOW_SEC = 14 * 86_400;
export const RELATED_MAX_TARGETS = 200;
const BATCH_SIZE = 50;

interface StoryRow {
  id: string;
  title: string;
  source_id: string;
  url: string;
  category: string | null;
  tags: string | null;
  published_at: number;
}

export interface RelatedRow {
  itemId: string;
  relatedId: string;
  reason: RelatedReason;
  org: string | null;
  score: number;
}

export interface RelatedRunStats {
  /** Stories matched this run. */
  checked: number;
  /** Rows written (both directions). */
  rows: number;
  reason: string;
  /** Dry run only: each target and how many rows it got. */
  preview?: { item_id: string; rows: number }[];
}

function parseTags(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const tags = JSON.parse(raw) as unknown;
    return Array.isArray(tags)
      ? tags.filter((t): t is string => typeof t === "string")
      : [];
  } catch {
    return [];
  }
}

function toCandidate(row: StoryRow): RelatedCandidate {
  return {
    id: row.id,
    title: row.title,
    sourceId: row.source_id,
    url: row.url,
    category: row.category,
    tags: parseTags(row.tags),
    publishedAt: row.published_at,
  };
}

/** Rows for `targets` against `candidates`, both directions, at most
 *  `RELATED_MAX_ROWS` per story, best first. Pure. */
export function buildRelatedRows(
  targets: readonly RelatedCandidate[],
  candidates: readonly RelatedCandidate[]
): RelatedRow[] {
  const byItem = new Map<string, Map<string, RelatedRow>>();
  const put = (
    item: RelatedCandidate,
    other: RelatedCandidate,
    m: NonNullable<ReturnType<typeof matchRelated>>
  ) => {
    const rows = byItem.get(item.id) ?? new Map<string, RelatedRow>();
    byItem.set(item.id, rows);
    rows.set(other.id, {
      itemId: item.id,
      relatedId: other.id,
      reason: m.reason,
      org: m.org,
      score: m.score,
    });
  };
  for (const t of targets) {
    for (const c of candidates) {
      const forward = matchRelated(t, c);
      if (forward) put(t, c, forward);
      const back = matchRelated(c, t);
      if (back) put(c, t, back);
    }
  }
  const out: RelatedRow[] = [];
  for (const rows of byItem.values()) {
    const best = [...rows.values()]
      .sort(
        (x, y) => y.score - x.score || x.relatedId.localeCompare(y.relatedId)
      )
      .slice(0, RELATED_MAX_ROWS);
    out.push(...best);
  }
  return out;
}

async function loadTargets(env: Env, nowSec: number): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT i.id FROM items i
       LEFT JOIN story_related_checked c ON c.item_id = i.id
      WHERE i.status = 'published' AND i.published_at >= ? AND c.item_id IS NULL
      ORDER BY i.published_at DESC
      LIMIT ?`
  )
    .bind(nowSec - RELATED_TARGET_WINDOW_SEC, RELATED_MAX_TARGETS)
    .all<{ id: string }>();
  return (results ?? []).map((r) => r.id);
}

async function loadCandidates(
  env: Env,
  nowSec: number
): Promise<RelatedCandidate[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, title, source_id, url, category, tags, published_at
       FROM items
      WHERE status = 'published' AND published_at >= ?`
  )
    .bind(nowSec - RELATED_CANDIDATE_WINDOW_SEC)
    .all<StoryRow>();
  return (results ?? []).map(toCandidate);
}

/** The `related` step. A run with no unchecked story is one D1 read. A
 *  dry run builds the rows and writes nothing. Converges on replay: rows
 *  are upserted by (story, related story), the cap is re-applied per
 *  story, and a story is marked checked only after its rows are in. */
export async function ensureRelated(
  env: Env,
  opts: { dryRun?: boolean; nowMs?: number } = {}
): Promise<RelatedRunStats> {
  const nowMs = opts.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const dryRun = opts.dryRun === true;
  const targetIds = await loadTargets(env, nowSec);
  if (targetIds.length === 0) {
    return { checked: 0, rows: 0, reason: "nothing to match" };
  }
  const candidates = await loadCandidates(env, nowSec);
  const wanted = new Set(targetIds);
  const targets = candidates.filter((c) => wanted.has(c.id));
  const rows = buildRelatedRows(targets, candidates);

  const stats: RelatedRunStats = {
    checked: targets.length,
    rows: rows.length,
    reason: "",
  };
  if (dryRun) {
    stats.preview = targets.map((t) => ({
      item_id: t.id,
      rows: rows.filter((r) => r.itemId === t.id).length,
    }));
    stats.reason = `dry run: ${targets.length} stories, ${rows.length} rows`;
    return stats;
  }

  const upsert = env.DB.prepare(
    `INSERT INTO story_related (item_id, related_id, reason, org, score, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(item_id, related_id) DO UPDATE SET
       reason = excluded.reason, org = excluded.org, score = excluded.score`
  );
  const prune = env.DB.prepare(
    `DELETE FROM story_related WHERE item_id = ?1 AND related_id NOT IN (
       SELECT related_id FROM story_related WHERE item_id = ?1
        ORDER BY score DESC, related_id LIMIT ?2)`
  );
  const mark = env.DB.prepare(
    "INSERT OR IGNORE INTO story_related_checked (item_id, checked_at) VALUES (?, ?)"
  );
  const touched = [...new Set(rows.map((r) => r.itemId))];
  const statements = [
    ...rows.map((r) =>
      upsert.bind(r.itemId, r.relatedId, r.reason, r.org, r.score, nowMs)
    ),
    ...touched.map((id) => prune.bind(id, RELATED_MAX_ROWS)),
    // Last: a story marked checked has all its rows.
    ...targets.map((t) => mark.bind(t.id, nowMs)),
  ];
  for (const batch of chunk(statements, BATCH_SIZE)) {
    await env.DB.batch(batch);
  }
  stats.reason = `${targets.length} stories matched, ${rows.length} rows`;
  return stats;
}

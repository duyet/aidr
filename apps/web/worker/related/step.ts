import { chunk } from "../chunk.js";
import type { Env } from "../types.js";
import {
  matchRelated,
  RELATED_MAX_ROWS,
  type RelatedCandidate,
  type RelatedReason,
} from "./match.js";

export const RELATED_TARGET_WINDOW_SEC = 48 * 3600;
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
  checked: number;
  rows: number;
  reason: string;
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

type RelatedKey = Pick<RelatedRow, "itemId" | "relatedId">;

export interface RelatedWrites {
  upserts: RelatedRow[];
  deletes: RelatedKey[];
}

const beats = (a: RelatedRow, b: RelatedRow) =>
  a.score !== b.score ? a.score > b.score : a.relatedId < b.relatedId;

/**
 * What changes the table. Each touched story keeps its best `max` rows over
 * the stored ones and the new matches (score, then related id: the order of
 * the SQL it replaces). A match is written only if it makes that set and
 * differs from the stored row; a stored row is deleted only if it falls out.
 * A match that would be written and pruned in the same batch is never sent.
 */
export function planRelatedWrites(
  stored: readonly RelatedRow[],
  matched: readonly RelatedRow[],
  max: number
): RelatedWrites {
  const storedBy = new Map<string, Map<string, RelatedRow>>();
  for (const row of stored) {
    const rows = storedBy.get(row.itemId) ?? new Map<string, RelatedRow>();
    storedBy.set(row.itemId, rows);
    rows.set(row.relatedId, row);
  }
  const matchedBy = new Map<string, Map<string, RelatedRow>>();
  for (const row of matched) {
    const rows = matchedBy.get(row.itemId) ?? new Map<string, RelatedRow>();
    matchedBy.set(row.itemId, rows);
    rows.set(row.relatedId, row);
  }
  const plan: RelatedWrites = { upserts: [], deletes: [] };
  for (const [itemId, fresh] of matchedBy) {
    const had = storedBy.get(itemId) ?? new Map<string, RelatedRow>();
    const merged = new Map([...had, ...fresh]);
    const kept = [...merged.values()]
      .sort((a, b) => (beats(a, b) ? -1 : beats(b, a) ? 1 : 0))
      .slice(0, max);
    const keptIds = new Set(kept.map((row) => row.relatedId));
    for (const row of kept) {
      const next = fresh.get(row.relatedId);
      const old = had.get(row.relatedId);
      if (
        next &&
        (!old ||
          old.reason !== next.reason ||
          old.org !== next.org ||
          old.score !== next.score)
      ) {
        plan.upserts.push(next);
      }
    }
    for (const relatedId of had.keys()) {
      if (!keptIds.has(relatedId)) plan.deletes.push({ itemId, relatedId });
    }
  }
  return plan;
}

async function loadStored(
  env: Env,
  itemIds: readonly string[]
): Promise<RelatedRow[]> {
  const out: RelatedRow[] = [];
  for (const ids of chunk([...itemIds], 90)) {
    const { results } = await env.DB.prepare(
      `SELECT item_id, related_id, reason, org, score FROM story_related
        WHERE item_id IN (${ids.map(() => "?").join(",")})`
    )
      .bind(...ids)
      .all<{
        item_id: string;
        related_id: string;
        reason: RelatedReason;
        org: string | null;
        score: number;
      }>();
    for (const r of results ?? []) {
      out.push({
        itemId: r.item_id,
        relatedId: r.related_id,
        reason: r.reason,
        org: r.org,
        score: r.score,
      });
    }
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
  const remove = env.DB.prepare(
    "DELETE FROM story_related WHERE item_id = ? AND related_id = ?"
  );
  const mark = env.DB.prepare(
    "INSERT OR IGNORE INTO story_related_checked (item_id, checked_at) VALUES (?, ?)"
  );
  const touched = [...new Set(rows.map((r) => r.itemId))];
  const plan = planRelatedWrites(
    await loadStored(env, touched),
    rows,
    RELATED_MAX_ROWS
  );
  const statements = [
    ...plan.upserts.map((r) =>
      upsert.bind(r.itemId, r.relatedId, r.reason, r.org, r.score, nowMs)
    ),
    ...plan.deletes.map((d) => remove.bind(d.itemId, d.relatedId)),
    ...targets.map((t) => mark.bind(t.id, nowMs)),
  ];
  for (const batch of chunk(statements, BATCH_SIZE)) {
    await env.DB.batch(batch);
  }
  stats.reason = `${targets.length} stories matched, ${rows.length} rows`;
  return stats;
}

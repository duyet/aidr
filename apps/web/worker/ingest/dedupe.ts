import { chunk } from "../chunk.js";
import { isOfficialRewrite } from "../dedupe.js";
import { sha256Hex } from "../hash.js";
import { parseMediaManifest } from "../media.js";
import { recordStep } from "../run-stats.js";
import { officialSourceFor } from "../sources/catalog.js";
import { toEpochSeconds } from "../time.js";
import { safeStep } from "../workflow-step.js";
import {
  type IngestContext,
  type NewRow,
  RELEVANCE_THRESHOLD,
  type SourceRow,
} from "./context.js";
import type { FetchedSource } from "./fetch.js";
import { headlineOf } from "./merge.js";
import {
  WRITE_D1_MAX_STATEMENTS,
  WRITE_D1_MAX_STATEMENTS_PER_ROW,
} from "./write.js";

const DEDUPE_IN_CHUNK = 50;

export const MAX_NEW_ROWS_PER_RUN = Math.floor(
  WRITE_D1_MAX_STATEMENTS / WRITE_D1_MAX_STATEMENTS_PER_ROW
);

function shareAcrossSources(rows: readonly NewRow[], limit: number): NewRow[] {
  const bySource = new Map<string, NewRow[]>();
  for (const row of rows) {
    const queue = bySource.get(row.source.id) ?? [];
    queue.push(row);
    bySource.set(row.source.id, queue);
  }
  const queues = [...bySource.values()].map((queue) =>
    queue.sort((a, b) => b.item.publishedAt - a.item.publishedAt)
  );
  const out: NewRow[] = [];
  for (let i = 0; out.length < limit; i++) {
    const round = queues.filter((queue) => i < queue.length);
    if (round.length === 0) break;
    for (const queue of round) {
      if (out.length === limit) break;
      out.push(queue[i]);
    }
  }
  return out;
}

interface PendingNewRow {
  id: string;
  source_id: string;
  external_id: string | null;
  url: string;
  title: string;
  summary: string | null;
  published_at: number;
  points: number;
  comments: number;
  image_url: string | null;
  source_lang: "en" | "vi";
  media_manifest: string | null;
}

export function pendingRowToNewRow(
  row: PendingNewRow,
  sources: readonly SourceRow[]
): NewRow {
  const source = sources.find((s) => s.id === row.source_id) ?? {
    id: row.source_id,
    type: "unknown",
    config: "{}",
    enabled: 1,
  };
  return {
    id: row.id,
    source,
    item: {
      externalId: row.external_id ?? undefined,
      url: row.url,
      title: row.title,
      summary: row.summary ?? undefined,
      publishedAt: row.published_at,
      points: row.points,
      comments: row.comments,
      imageUrl: row.image_url ?? undefined,
      sourceLang: row.source_lang,
      mediaManifest: parseMediaManifest(
        row.media_manifest,
        row.image_url,
        row.url
      ),
    },
  };
}

export async function toCandidates(
  fetchedBySource: readonly FetchedSource[],
  nowMs: number = Date.now()
): Promise<NewRow[]> {
  const nowSec = Math.floor(nowMs / 1000);
  const candidates: NewRow[] = [];
  for (const { source, items } of fetchedBySource) {
    const hashed = await Promise.all(
      items.map(async (item) => ({
        id: await sha256Hex(item.url),
        source,
        item: {
          ...item,
          publishedAt: Math.min(toEpochSeconds(item.publishedAt), nowSec),
        },
      }))
    );
    candidates.push(...hashed);
  }
  return candidates;
}

function isOfficialRow(row: NewRow): boolean {
  return officialSourceFor(row.source.id, row.item.url) !== undefined;
}

function preferLaterRow(row: NewRow, earlier: NewRow): boolean {
  const rowOfficial = isOfficialRow(row);
  const earlierOfficial = isOfficialRow(earlier);
  if (rowOfficial !== earlierOfficial) return rowOfficial;
  const points = row.item.points ?? 0;
  const earlierPoints = earlier.item.points ?? 0;
  if (points !== earlierPoints) return points > earlierPoints;
  return (row.item.comments ?? 0) > (earlier.item.comments ?? 0);
}

export function collapseSameUrl(rows: readonly NewRow[]): NewRow[] {
  const kept = new Map<string, NewRow>();
  const order: string[] = [];
  for (const row of rows) {
    const earlier = kept.get(row.id);
    if (earlier === undefined) {
      kept.set(row.id, row);
      order.push(row.id);
      continue;
    }
    if (preferLaterRow(row, earlier)) kept.set(row.id, row);
  }
  const collapsed: NewRow[] = [];
  for (const id of order) {
    const row = kept.get(id);
    if (row) collapsed.push(row);
  }
  return collapsed;
}

export interface MergedOfficialRow extends PendingNewRow {
  llm_relevance: number | null;
  canonical_source_id: string;
  canonical_url: string;
  canonical_title: string;
  canonical_published_at: number;
}

export function officialReadmissions(
  rows: readonly MergedOfficialRow[]
): MergedOfficialRow[] {
  return rows.filter(
    (row) =>
      (row.llm_relevance ?? 1) >= RELEVANCE_THRESHOLD &&
      officialSourceFor(row.canonical_source_id, row.canonical_url) ===
        undefined &&
      isOfficialRewrite(
        headlineOf(row.source_id, row.url, row.title, row.published_at),
        headlineOf(
          row.canonical_source_id,
          row.canonical_url,
          row.canonical_title,
          row.canonical_published_at
        )
      )
  );
}

export const MERGED_OFFICIAL_SQL = `SELECT i.id, i.source_id, i.external_id, i.url, i.title, i.summary,
       i.published_at, i.points, i.comments, i.image_url,
       i.source_lang, i.media_manifest, i.llm_relevance,
       c.source_id AS canonical_source_id, c.url AS canonical_url,
       c.title AS canonical_title,
       c.published_at AS canonical_published_at
FROM items i JOIN items c ON c.id = i.duplicate_of
WHERE i.id IN ({placeholders}) AND +i.status = 'merged'
  AND +c.status = 'published'`;

async function readmitOfficialRows(
  db: D1Database,
  known: readonly NewRow[],
  sources: readonly SourceRow[]
): Promise<NewRow[]> {
  const official = known.filter((c) =>
    officialSourceFor(c.source.id, c.item.url)
  );
  const out: NewRow[] = [];
  for (const part of chunk(official, DEDUPE_IN_CHUNK)) {
    const placeholders = part.map(() => "?").join(",");
    const { results } = await db
      .prepare(MERGED_OFFICIAL_SQL.replace("{placeholders}", placeholders))
      .bind(...part.map((c) => c.id))
      .all<MergedOfficialRow>();
    for (const row of officialReadmissions(results ?? [])) {
      out.push(pendingRowToNewRow(row, sources));
    }
  }
  return out;
}

export async function dedupeNewRows(
  ctx: IngestContext,
  fetchedBySource: readonly FetchedSource[],
  sources: readonly SourceRow[],
  itemsFetched: number
): Promise<NewRow[]> {
  const { step, env, steps } = ctx;
  let deferred = 0;
  const newRows = await safeStep(
    step,
    "dedupe",
    [] as NewRow[],
    async () => {
      const candidates = collapseSameUrl(await toCandidates(fetchedBySource));

      const existingIds = new Set<string>();
      for (const part of chunk(candidates, DEDUPE_IN_CHUNK)) {
        const placeholders = part.map(() => "?").join(",");
        const { results } = await env.DB.prepare(
          `SELECT id FROM items WHERE id IN (${placeholders})`
        )
          .bind(...part.map((c) => c.id))
          .all<{ id: string }>();
        for (const row of results ?? []) existingIds.add(row.id);
      }

      const rows = candidates.filter((c) => !existingIds.has(c.id));
      for (const row of await readmitOfficialRows(
        env.DB,
        candidates.filter((c) => existingIds.has(c.id)),
        sources
      )) {
        if (rows.some((existing) => existing.id === row.id)) continue;
        rows.push(row);
      }

      const { results: pendingNew } = await env.DB.prepare(
        `SELECT id, source_id, external_id, url, title, summary,
                  published_at, points, comments, image_url, source_lang, media_manifest
           FROM items WHERE status = 'new'`
      ).all<PendingNewRow>();
      const pending = (pendingNew ?? []).map((row) =>
        pendingRowToNewRow(row, sources)
      );
      const fetchedBudget = Math.max(MAX_NEW_ROWS_PER_RUN - pending.length, 0);
      const kept = [
        ...shareAcrossSources(rows, fetchedBudget),
        ...pending,
      ].slice(0, MAX_NEW_ROWS_PER_RUN);
      deferred = rows.length + pending.length - kept.length;
      return kept;
    },
    { steps }
  );
  recordStep(
    steps,
    "dedupe",
    `${newRows.length} new`,
    [
      `${Math.max(itemsFetched - newRows.length - deferred, 0)} already in db`,
      deferred > 0 ? `${deferred} deferred to the next run` : null,
    ]
      .filter(Boolean)
      .join(", ")
  );
  return newRows;
}

import type { Kind } from "../src/lib/tag-facets.js";
import { sourceFamily } from "./source-diversity.js";
import { findSourceSpec } from "./sources/catalog.js";

export interface RankScoreInput {
  importance: number;
  quality: number;
  points: number;
  comments: number;
  publishedAt: number;
  now: number;
  sourceCount?: number;
  voteNet?: number;
  category: StoryCategory;
  /** The story's rule-derived content kind (`item_tags`, source `rule`). */
  kind?: string | null;
}

type Category = typeof import("./llm/categories.js")["CATEGORIES"][number];

type StoryCategory = Category | "";

export const STORY_KIND_WEIGHTS: Readonly<Record<Category, number>> = {
  Models: 1.2,
  Regulation: 1.2,
  "Open Source": 1.15,
  Agents: 1.15,
  Research: 1.1,
  Chips: 1.1,
  Tools: 1.1,
  Frameworks: 1.05,
  Products: 1,
  Infra: 1,
  Releases: 1,
  Data: 1,
  Industry: 0.9,
  Funding: 0.85,
};

export function storyCategory(raw: string | null | undefined): StoryCategory {
  return raw != null && Object.hasOwn(STORY_KIND_WEIGHTS, raw)
    ? (raw as Category)
    : "";
}

export function storyKindWeight(category: StoryCategory): number {
  return category === "" ? 1 : STORY_KIND_WEIGHTS[category];
}

/**
 * Kinds the category cannot see. Only rule-derived kinds count until the
 * scorer's kind is measured (plans/content-tags-2026-12.md, replay `T3`).
 */
export const FACET_KIND_WEIGHTS: Readonly<Partial<Record<Kind, number>>> = {
  opinion: 0.9,
  tutorial: 0.95,
  benchmark: 1.05,
};

export function facetKindWeight(kind: string | null | undefined): number {
  return kind != null && Object.hasOwn(FACET_KIND_WEIGHTS, kind)
    ? (FACET_KIND_WEIGHTS[kind as Kind] ?? 1)
    : 1;
}

export const SOURCE_RANK_WEIGHT = 0.12;
export const SOURCE_RANK_CAP = 8;

export function sourceBoost(sourceCount = 0): number {
  const extra = Math.min(Math.max(sourceCount, 1), SOURCE_RANK_CAP) - 1;
  return 1 + SOURCE_RANK_WEIGHT * extra;
}

export const IMPORTANCE_EXPONENT = 1.5;

export const DECAY_TIME_CONSTANT_HOURS = 36;
export const DECAY_RAMP_START_HOURS = 24;
export const DECAY_RAMP_TIME_CONSTANT_HOURS = 24;

export const QUALITY_FLOOR = 0.6;
export const QUALITY_WEIGHT = 0.4;

export const ENGAGEMENT_BOOST_CAP = 3.25;

export const LOW_IMPORTANCE_THRESHOLD = 4;
export const LOW_IMPORTANCE_ENGAGEMENT_CAP = 1.3;

export const BREAKING_IMPORTANCE = 8;
export const BREAKING_BOOST = 0.4;
export const BREAKING_TIME_CONSTANT_HOURS = 3;

export const READER_VOTE_GAIN = 0.2;
export const READER_VOTE_CAP = 6;

export function readerEngagement(points: number, comments: number): number {
  const signal = points + 0.5 * comments;
  if (!Number.isFinite(signal) || signal < 0) return 1;
  return 1 + Math.log10(1 + signal);
}

export function voteFactor(voteNet = 0): number {
  if (!Number.isFinite(voteNet)) return 1;
  const steps = READER_VOTE_GAIN * Math.min(READER_VOTE_CAP, Math.abs(voteNet));
  return voteNet >= 0 ? 1 + steps : 1 / (1 + steps);
}

function clampScore(value: number): number {
  return Number.isFinite(value) ? Math.min(10, Math.max(0, value)) : 0;
}

export function rankScoreWithoutBreaking({
  importance,
  quality,
  points,
  comments,
  publishedAt,
  now,
  sourceCount = 0,
  voteNet = 0,
  category,
  kind,
}: RankScoreInput): number {
  const ageHours = Math.max(0, (now - publishedAt) / (1000 * 60 * 60));
  importance = clampScore(importance);
  const qualityFactor =
    QUALITY_FLOOR + QUALITY_WEIGHT * (clampScore(quality) / 10);
  let decay = Math.exp(-ageHours / DECAY_TIME_CONSTANT_HOURS);
  if (ageHours > DECAY_RAMP_START_HOURS) {
    decay *= Math.exp(
      -(ageHours - DECAY_RAMP_START_HOURS) / DECAY_RAMP_TIME_CONSTANT_HOURS
    );
  }
  let engagement = readerEngagement(points, comments);
  if (importance < LOW_IMPORTANCE_THRESHOLD) {
    engagement = Math.min(engagement, LOW_IMPORTANCE_ENGAGEMENT_CAP);
  }
  const crowd = Math.min(
    engagement * sourceBoost(sourceCount),
    ENGAGEMENT_BOOST_CAP
  );
  const weight =
    importance ** IMPORTANCE_EXPONENT / 10 ** (IMPORTANCE_EXPONENT - 1);
  const score =
    weight *
    qualityFactor *
    decay *
    crowd *
    voteFactor(voteNet) *
    storyKindWeight(category) *
    facetKindWeight(kind);
  return Number.isFinite(score) ? score : 0;
}

export function rankScore(input: RankScoreInput): number {
  const ageHours = Math.max(
    0,
    (input.now - input.publishedAt) / (1000 * 60 * 60)
  );
  const breaking =
    clampScore(input.importance) >= BREAKING_IMPORTANCE
      ? 1 + BREAKING_BOOST * Math.exp(-ageHours / BREAKING_TIME_CONSTANT_HOURS)
      : 1;
  const score = rankScoreWithoutBreaking(input) * breaking;
  return Number.isFinite(score) ? score : 0;
}

export function hasReaderEngagement(sourceId: string): boolean {
  return findSourceSpec(sourceId)?.engagement === "reader";
}

export interface RankMember {
  sourceId: string;
  points: number;
  comments: number;
  url?: string;
}

export function rankSignals(
  members: readonly RankMember[]
): Required<Pick<RankScoreInput, "points" | "comments" | "sourceCount">> {
  const families = new Set(members.map((m) => sourceFamily(m.sourceId, m.url)));
  let points = 0;
  let comments = 0;
  for (const m of members) {
    if (!hasReaderEngagement(m.sourceId)) continue;
    points = Math.max(points, m.points ?? 0);
    comments = Math.max(comments, m.comments ?? 0);
  }
  return { points, comments, sourceCount: families.size };
}

const VOTE_NET_COLUMN = "COALESCE(vote_sum.vote_net, 0) AS vote_net";
const VOTE_NET_JOIN_ITEMS = `LEFT JOIN (
    SELECT item_id, SUM(value) AS vote_net
    FROM item_votes GROUP BY item_id
  ) AS vote_sum ON vote_sum.item_id = items.id`;
/**
 * Net for one `items i` row. Public reads use this instead of the grouped
 * join: that join scans every vote, and the primary key is (item_id, user_id).
 */
export const VOTE_NET_LOOKUP_I =
  "COALESCE((SELECT SUM(v.value) FROM item_votes v WHERE v.item_id = i.id), 0) AS vote_net";

export const RANK_KIND_COLUMN = `(SELECT t.value FROM item_tags t
    WHERE t.item_id = items.id AND t.facet = 'kind' AND t.source = 'rule') AS rank_kind`;

export const RANK_SIGNAL_COLUMNS = `source_id, points, comments, url AS signal_url, COALESCE(merged.members, '[]') AS merged_members, ${VOTE_NET_COLUMN}, ${RANK_KIND_COLUMN}`;
export const RANK_SIGNAL_JOIN = `LEFT JOIN (
    SELECT duplicate_of AS canonical_id,
           json_group_array(json_array(source_id, points, comments, url)) AS members
    FROM items WHERE status = 'merged' GROUP BY duplicate_of
  ) AS merged ON merged.canonical_id = items.id
  ${VOTE_NET_JOIN_ITEMS}`;

/**
 * The same columns without `RANK_SIGNAL_JOIN`, which reads every merged row
 * whatever the outer query returns. Use these when it returns a few hundred
 * rows or fewer; both give the same values.
 */
export const RANK_SIGNAL_COLUMNS_ONE = `source_id, points, comments, url AS signal_url,
  (SELECT json_group_array(json_array(m.source_id, m.points, m.comments, m.url))
     FROM items m WHERE m.duplicate_of = items.id AND m.status = 'merged') AS merged_members,
  COALESCE((SELECT SUM(v.value) FROM item_votes v WHERE v.item_id = items.id), 0) AS vote_net,
  ${RANK_KIND_COLUMN}`;

export interface RankSignalRow {
  source_id: string;
  points: number | null;
  comments: number | null;
  signal_url?: string | null;
  merged_members: string | null;
  vote_net?: number | null;
  rank_kind?: string | null;
}

export function rowRankSignals(row: RankSignalRow) {
  const merged: [string, number | null, number | null, (string | null)?][] =
    JSON.parse(row.merged_members ?? "[]");
  return {
    ...rankSignals([
      {
        sourceId: row.source_id,
        points: row.points ?? 0,
        comments: row.comments ?? 0,
        url: row.signal_url ?? undefined,
      },
      ...merged.map(([sourceId, points, comments, url]) => ({
        sourceId,
        points: points ?? 0,
        comments: comments ?? 0,
        url: url ?? undefined,
      })),
    ]),
    voteNet: row.vote_net ?? 0,
    kind: row.rank_kind ?? null,
  };
}

export interface RankableRow extends RankSignalRow {
  published_at: number;
  llm_importance?: number | null;
  llm_quality?: number | null;
  category?: string | null;
}

export function rankScoreForRow(
  row: RankableRow,
  nowMs: number,
  scores: {
    importance?: number;
    quality?: number;
    category?: string | null;
    kind?: string | null;
  } = {}
): number {
  return rankScore({
    importance: scores.importance ?? row.llm_importance ?? 5,
    quality: scores.quality ?? row.llm_quality ?? 5,
    publishedAt: row.published_at * 1000,
    now: nowMs,
    ...rowRankSignals(row),
    category: storyCategory(scores.category ?? row.category),
    kind: scores.kind !== undefined ? scores.kind : (row.rank_kind ?? null),
  });
}

export function buildRerankQuery(): string {
  return `SELECT id, published_at, llm_importance, llm_quality, category,
                 ${RANK_SIGNAL_COLUMNS_ONE}
          FROM items
          WHERE published_at >= ? AND status = 'published'`;
}

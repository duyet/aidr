/**
 * Paper trend score (DESIGN.md section 7). Pure: no fetch, no model call, no
 * clock, so a replay over stored rows gives the same answer as the live run.
 *
 *   signal = wU ln(1+upvotes) + wS ln(1+stars/50) + wX ln(1+xLikes/100)
 *          + wStory min(stories,3) + wImp importance
 *          + wModel min(newModels,3) + wTech min(newTechniques,3)
 *          + rankBonus(hfTrendingRank)
 *   score  = signal * 0.5 ^ (ageDays / halfLifeDays)
 *
 * A paper older than MAX_AGE_DAYS scores 0 and leaves the list. Inputs that
 * D1 does not hold yet (stars, x likes, new techniques) are optional and add
 * nothing when absent. The paper's id plays no part, so a paper with no arXiv
 * id scores like any other.
 */

import { isPaperItem } from "../../src/lib/paper";

/** A row of a story cluster: the published item or one item merged into it. */
export interface StoryMember {
  paperId: string;
  /** The published item the cluster rests on. */
  storyId: string;
  publishedAt: number;
  importance: number;
  sourceId: string;
  url: string;
}

/** The paper's own listing (hf-papers, arxiv-research, an arxiv.org or huggingface.co/papers URL). */
export function isPaperListing(m: { sourceId: string; url: string }): boolean {
  return (
    isPaperItem({ url: m.url, source_id: m.sourceId }) ||
    /^https?:\/\/huggingface\.co\/papers\//.test(m.url)
  );
}

/**
 * News stories per paper: clusters with at least one member from outside the
 * paper sources (news, blogs, social). The paper's own ingest item, and papers
 * merged into it, are not coverage.
 */
export function newsStories(
  members: readonly StoryMember[]
): {
  paperId: string;
  storyId: string;
  publishedAt: number;
  importance: number;
}[] {
  const out = new Map<
    string,
    {
      paperId: string;
      storyId: string;
      publishedAt: number;
      importance: number;
    }
  >();
  for (const m of members) {
    if (isPaperListing(m)) continue;
    out.set(m.paperId + "\u0000" + m.storyId, {
      paperId: m.paperId,
      storyId: m.storyId,
      publishedAt: m.publishedAt,
      importance: m.importance,
    });
  }
  return [...out.values()];
}

export interface TrendInputs {
  /** YYYY-MM-DD (UTC), the earliest day any source listed the paper. */
  listedOn: string;
  hfUpvotes: number;
  /** 1 to 100, only while the paper was on the trending list in the last 36 h. */
  hfTrendingRank?: number | null;
  githubStars?: number;
  /** Likes on posts by an author or the lab, summed. */
  xLikes?: number;
  /** News stories that link the paper, not its own listing (see newsStories). */
  storyCount?: number;
  /** The highest importance among them, 0 to 10. */
  storyImportance?: number;
  /** Linked model_releases rows from the last 14 days. */
  newModelCount?: number;
  /** paperswithcode.co methods linked to the paper that are new this fortnight. */
  newTechniqueCount?: number;
}

export type TrendReasonKind =
  | "upvotes"
  | "hf_rank"
  | "x_likes"
  | "models"
  | "techniques"
  | "stories"
  | "stars";
export interface TrendReason {
  kind: TrendReasonKind;
  /** The count a reader recognises (208 upvotes, 4 new models), not the weighted term. */
  value: number;
}
export interface TrendResult {
  score: number;
  /** The two largest terms, largest first. */
  reasons: TrendReason[];
  /** Every term before decay, for the replay. */
  terms: Record<TrendReasonKind | "importance", number>;
  decay: number;
  ageDays: number;
}

export interface TrendWeights {
  upvotes: number;
  stars: number;
  starsPer: number;
  xLikes: number;
  xLikesPer: number;
  story: number;
  storyCap: number;
  importance: number;
  model: number;
  modelCap: number;
  technique: number;
  techniqueCap: number;
  rankMax: number;
  rankZeroAt: number;
  halfLifeDays: number;
}

export const MAX_AGE_DAYS = 14;
const DAY_MS = 86_400_000;

export const TREND_WEIGHTS: TrendWeights = {
  upvotes: 1.0,
  stars: 0.6,
  starsPer: 50,
  xLikes: 0.8,
  xLikesPer: 100,
  story: 1.5,
  storyCap: 3,
  importance: 0.2,
  model: 1.2,
  modelCap: 3,
  technique: 0.8,
  techniqueCap: 3,
  rankMax: 2.0,
  rankZeroAt: 30,
  halfLifeDays: 7,
};

const nonNeg = (n: number | null | undefined): number =>
  typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;

/** 2.0 at rank 1, a straight line down to 0 at rank 30, 0 beyond or when unranked. */
export function rankBonus(
  rank: number | null | undefined,
  w: TrendWeights = TREND_WEIGHTS
): number {
  if (
    typeof rank !== "number" ||
    !Number.isFinite(rank) ||
    rank < 1 ||
    rank >= w.rankZeroAt
  )
    return 0;
  return (w.rankMax * (w.rankZeroAt - rank)) / (w.rankZeroAt - 1);
}

export function paperAgeDays(listedOn: string, now: number): number {
  const t = Date.parse(`${listedOn}T00:00:00Z`);
  if (!Number.isFinite(t)) return Number.POSITIVE_INFINITY;
  return Math.max(0, (now - t) / DAY_MS);
}

export function trendScore(
  i: TrendInputs,
  now: number,
  w: TrendWeights = TREND_WEIGHTS
): TrendResult {
  const upvotes = nonNeg(i.hfUpvotes);
  const stars = nonNeg(i.githubStars);
  const likes = nonNeg(i.xLikes);
  const stories = Math.min(Math.floor(nonNeg(i.storyCount)), w.storyCap);
  const models = Math.min(Math.floor(nonNeg(i.newModelCount)), w.modelCap);
  const techniques = Math.min(
    Math.floor(nonNeg(i.newTechniqueCount)),
    w.techniqueCap
  );
  const importance = stories > 0 ? Math.min(nonNeg(i.storyImportance), 10) : 0;
  const terms: TrendResult["terms"] = {
    upvotes: w.upvotes * Math.log1p(upvotes),
    stars: w.stars * Math.log1p(stars / w.starsPer),
    x_likes: w.xLikes * Math.log1p(likes / w.xLikesPer),
    stories: w.story * stories,
    importance: w.importance * importance,
    models: w.model * models,
    techniques: w.technique * techniques,
    hf_rank: rankBonus(i.hfTrendingRank, w),
  };
  const ageDays = paperAgeDays(i.listedOn, now);
  const decay = ageDays > MAX_AGE_DAYS ? 0 : 0.5 ** (ageDays / w.halfLifeDays);
  const signal = Object.values(terms).reduce((a, b) => a + b, 0);
  const raw: Record<TrendReasonKind, number> = {
    upvotes,
    stars,
    x_likes: likes,
    stories,
    models,
    techniques,
    hf_rank: i.hfTrendingRank ?? 0,
  };
  // A story's importance is part of the stories term, so it is not a reason of its own.
  const ranked = (Object.keys(raw) as TrendReasonKind[])
    .map((kind) => ({
      kind,
      value: raw[kind],
      size: kind === "stories" ? terms.stories + terms.importance : terms[kind],
    }))
    .filter((r) => r.size > 0)
    .sort((a, b) => b.size - a.size)
    .slice(0, 2)
    .map(({ kind, value }) => ({ kind, value }));
  return { score: signal * decay, reasons: ranked, terms, decay, ageDays };
}

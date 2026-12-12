/**
 * The pure matcher of the `related` step (ALGORITHM.md §10g): for one story
 * and one candidate from another day, is there a row on "More on this", and
 * with which reason and score. No D1, no LLM.
 */
import {
  evidenceTokens,
  isTitleNearDuplicate,
  normalizeTitleForDedupe,
  titleSimilarity,
} from "../dedupe.js";
import { officialSourceFor, SOURCE_REGISTRY } from "../sources/catalog.js";
import { AUDIENCE_UTC_OFFSET_SEC } from "../time.js";

export type RelatedReason = "follow_up" | "same_field" | "same_company";

/** What the matcher reads of one published story. `publishedAt` is seconds. */
export interface RelatedCandidate {
  id: string;
  title: string;
  sourceId: string;
  url: string;
  category: string | null;
  tags: readonly string[];
  publishedAt: number;
}

export interface RelatedMatch {
  reason: RelatedReason;
  /** The company name, only for same_company. */
  org: string | null;
  score: number;
}

/** The lowest score a pair keeps. Set from the gold file in match.test.ts:
 *  the lowest round value over the best unrelated pair (0.25: two shared
 *  tags in one category, nothing else). Two shared tags alone never keep a
 *  pair; they need some headline overlap too. */
export const RELATED_MIN_SCORE = 0.3;
/** Rows kept per story; the API serves the best 4. */
export const RELATED_MAX_ROWS = 8;

const SCORE_ORG = 0.4;
const SCORE_PER_EVIDENCE = 0.1;
const SCORE_PER_TAG = 0.1;
const SCORE_SAME_CATEGORY = 0.05;
const SCORE_TITLE_SIMILARITY = 0.5;
/** Shared evidence tokens for a follow_up: 2 when a company is shared (its
 *  name is one), 3 otherwise. 2 alone let "scale" and "chip" tie two unrelated
 *  chip stories. */
const FOLLOW_UP_MIN_EVIDENCE = 2;
const SAME_FIELD_MIN_TAGS = 2;

/** Organization names of the official sources, normalized for headline
 *  matching, with the spelling a reader sees. */
const KNOWN_ORGS: ReadonlyMap<string, string> = /* @__PURE__ */ (() => {
  const orgs = new Map<string, string>();
  for (const spec of SOURCE_REGISTRY) {
    for (const name of spec.official ?? []) {
      const key = normalizeTitleForDedupe(name);
      if (key && !orgs.has(key)) orgs.set(key, name);
    }
  }
  return orgs;
})();

/** The audience (ICT) day number of a time in seconds. */
export function audienceDay(seconds: number): number {
  return Math.floor((seconds + AUDIENCE_UTC_OFFSET_SEC) / 86_400);
}

/** What the matcher reads of one story, worked out once per object: a run
 *  compares a few hundred targets with ~1,700 candidates, and
 *  `officialSourceFor` alone costs ~70 µs a call. */
interface StoryFacts {
  /** Organizations it is the official source of or its headline names.
   *  Key = normalized name, value = the name a reader sees. */
  orgs: Map<string, string>;
  evidence: Set<string>;
  tags: Set<string>;
  day: number;
}

const factsCache = new WeakMap<RelatedCandidate, StoryFacts>();

function factsOf(story: RelatedCandidate): StoryFacts {
  let facts = factsCache.get(story);
  if (!facts) {
    const orgs = new Map<string, string>();
    for (const name of officialSourceFor(story.sourceId, story.url)?.official ??
      []) {
      const key = normalizeTitleForDedupe(name);
      if (key) orgs.set(key, name);
    }
    const text = ` ${normalizeTitleForDedupe(story.title)} `;
    for (const [key, name] of KNOWN_ORGS) {
      if (text.includes(` ${key} `)) orgs.set(key, name);
    }
    facts = {
      orgs,
      evidence: evidenceTokens(story.title),
      tags: new Set(story.tags),
      day: audienceDay(story.publishedAt),
    };
    factsCache.set(story, facts);
  }
  return facts;
}

function sharedCount(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n;
}

/**
 * The "More on this" row for `story` pointing at `other`, or null. The pair
 * is never a match when it is the same story, on the same audience day, or a
 * near-duplicate headline (a missed merge, not related news). Otherwise:
 *
 * - `follow_up`: `other` is newer and shares at least 2 evidence tokens when
 *   both name the same company (its name is one, so "OpenAI" plus one more
 *   word qualifies), else at least 3;
 * - `same_company`: both headlines name the same organization;
 * - `same_field`: same category and at least 2 shared tags.
 *
 * The score is the same in both directions; only the reason differs.
 */
export function matchRelated(
  story: RelatedCandidate,
  other: RelatedCandidate
): RelatedMatch | null {
  if (story.id === other.id) return null;
  const a = factsOf(story);
  const b = factsOf(other);
  if (a.day === b.day) return null;

  const sharedOrgs = [...a.orgs.keys()].filter((k) => b.orgs.has(k)).sort();
  const org =
    sharedOrgs.length > 0 ? (a.orgs.get(sharedOrgs[0]) ?? null) : null;
  const evidence = sharedCount(a.evidence, b.evidence);
  const sameCategory =
    story.category !== null &&
    story.category !== "" &&
    story.category === other.category;
  const tags = sharedCount(a.tags, b.tags);

  let reason: RelatedReason | null = null;
  if (
    other.publishedAt > story.publishedAt &&
    evidence >= (org ? FOLLOW_UP_MIN_EVIDENCE : FOLLOW_UP_MIN_EVIDENCE + 1)
  ) {
    reason = "follow_up";
  } else if (org) {
    reason = "same_company";
  } else if (sameCategory && tags >= SAME_FIELD_MIN_TAGS) {
    reason = "same_field";
  }
  if (!reason) return null;
  // The dearer checks last: most pairs have no reason at all.
  if (isTitleNearDuplicate(story.title, other.title)) return null;

  const score =
    (org ? SCORE_ORG : 0) +
    Math.min(evidence, 4) * SCORE_PER_EVIDENCE +
    Math.min(tags, 3) * SCORE_PER_TAG +
    (sameCategory ? SCORE_SAME_CATEGORY : 0) +
    titleSimilarity(story.title, other.title) * SCORE_TITLE_SIMILARITY;
  const rounded = Math.round(score * 1000) / 1000;
  if (rounded < RELATED_MIN_SCORE) return null;
  return {
    reason,
    org: reason === "same_company" ? org : null,
    score: rounded,
  };
}

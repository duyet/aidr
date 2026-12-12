import {
  evidenceTokens,
  isTitleNearDuplicate,
  normalizeTitleForDedupe,
  titleSimilarity,
} from "../dedupe.js";
import { officialSourceFor, SOURCE_REGISTRY } from "../sources/catalog.js";
import { AUDIENCE_UTC_OFFSET_SEC } from "../time.js";

export type RelatedReason = "follow_up" | "same_field" | "same_company";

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
  org: string | null;
  score: number;
}

export const RELATED_MIN_SCORE = 0.3;
export const RELATED_MAX_ROWS = 8;

const SCORE_ORG = 0.4;
const SCORE_PER_EVIDENCE = 0.1;
const SCORE_PER_TAG = 0.1;
const SCORE_SAME_CATEGORY = 0.05;
const SCORE_TITLE_SIMILARITY = 0.5;
const FOLLOW_UP_MIN_EVIDENCE = 2;
const SAME_FIELD_MIN_TAGS = 2;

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

export function audienceDay(seconds: number): number {
  return Math.floor((seconds + AUDIENCE_UTC_OFFSET_SEC) / 86_400);
}

interface StoryFacts {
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

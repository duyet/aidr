/**
 * Explain: short prepared answers ("Explain simply", "Why it matters", "Key
 * terms") the iPhone shows under a story's summary, and the rows of "More on
 * this". The types, limits and stored-text reader are shared by the Worker
 * step (`worker/explain/`), the story API and the review script. The parser
 * lives in `worker/explain/parse.ts` because it reads dedupe helpers.
 * See ALGORITHM.md §10f.
 */

export type ExplainKind = "simple" | "why" | "terms";
export const EXPLAIN_KINDS: readonly ExplainKind[] = ["simple", "why", "terms"];

export interface ExplainTerm {
  /** Appears in the story's own title or summary in that language. */
  term: string;
  /** A plain definition, no claim about the story. */
  definition: string;
}

/** One language. Written from that language's own title and summary. */
export interface StoryExplain {
  /** 2 to 4 short sentences, the story for a non-expert. */
  simple: string;
  /** 1 to 3 sentences, the consequence the story states. */
  why: string;
  /** 1 to 3 terms. */
  terms: ExplainTerm[];
}

export const EXPLAIN_PROMPT_VERSION = 1;
export const EXPLAIN_TERMS_MIN = 1;
export const EXPLAIN_TERMS_MAX = 3;

/** Vietnamese gets a quarter more, as PAPER_FIELD_MAX does. */
export const EXPLAIN_FIELD_MAX = {
  en: { simple: 420, why: 300, term: 40, definition: 160 },
  vi: { simple: 525, why: 375, term: 50, definition: 200 },
} as const;

export type ExplainRejectReason =
  | "shape"
  | "length"
  | "language"
  | "numbers"
  | "term_not_in_story"
  | "voice"
  | "copy";

export type ExplainVerdict =
  | { ok: true; value: StoryExplain }
  | { ok: false; reason: ExplainRejectReason };

/** A stored `story_explain.body` back to its shape; null when absent or not
 *  the shape (the step validated it on write). */
export function readStoredExplain(raw: string | null): StoryExplain | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoryExplain> | null;
    if (
      v &&
      typeof v.simple === "string" &&
      typeof v.why === "string" &&
      Array.isArray(v.terms) &&
      v.terms.every(
        (t) =>
          t &&
          typeof t === "object" &&
          typeof (t as ExplainTerm).term === "string" &&
          typeof (t as ExplainTerm).definition === "string"
      )
    ) {
      return { simple: v.simple, why: v.why, terms: v.terms as ExplainTerm[] };
    }
  } catch {
    // fall through
  }
  return null;
}

/** The `explain` key of the story JSON: one entry per language. */
export interface StoryExplainPair {
  en: StoryExplain | null;
  vi: StoryExplain | null;
}

export const RELATED_REASONS = [
  "follow_up",
  "same_field",
  "same_company",
] as const;
export type RelatedReason = (typeof RELATED_REASONS)[number];

/** Rows of "More on this" the story JSON carries. */
export const RELATED_SERVED = 4;

/** One row of More on this, as the story JSON sends it. */
export interface RelatedStory {
  id: string;
  title: string;
  title_vi: string | null;
  url: string;
  source_id: string;
  /** Seconds, like FeedItem. */
  published_at: number;
  category: string | null;
  reason: RelatedReason;
  /** Set only for same_company. */
  org: string | null;
}

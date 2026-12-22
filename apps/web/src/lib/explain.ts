export type ExplainKind = "simple" | "why" | "terms";
export const EXPLAIN_KINDS: readonly ExplainKind[] = ["simple", "why", "terms"];

export interface ExplainTerm {
  term: string;
  definition: string;
}

export interface StoryExplain {
  simple: string;
  why: string;
  terms: ExplainTerm[];
}

export const EXPLAIN_PROMPT_VERSION = 1;
export const EXPLAIN_TERMS_MIN = 1;
export const EXPLAIN_TERMS_MAX = 3;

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
  } catch {}
  return null;
}

export interface StoryExplainPair {
  en: StoryExplain | null;
  vi: StoryExplain | null;
}

export const RELATED_REASONS = [
  "follow_up",
  "same_field",
  "same_company",
  "similar",
] as const;
export type RelatedReason = (typeof RELATED_REASONS)[number];

export const RELATED_SERVED = 4;

export interface RelatedStory {
  id: string;
  title: string;
  title_vi: string | null;
  url: string;
  source_id: string;
  published_at: number;
  category: string | null;
  reason: RelatedReason;
  org: string | null;
}

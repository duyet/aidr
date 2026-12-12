/**
 * The one parser for a model's Explain answer (ALGORITHM.md §10f). The step
 * stores only what passes; each reject reason is a row in the review rubric.
 */
import {
  EXPLAIN_FIELD_MAX,
  EXPLAIN_TERMS_MAX,
  EXPLAIN_TERMS_MIN,
  type ExplainRejectReason,
  type ExplainTerm,
  type ExplainVerdict,
  type StoryExplain,
} from "../../src/lib/explain.js";
import { unsourcedNumbers } from "../../src/lib/paper.js";
import { foldDiacritics, titleSimilarity } from "../dedupe.js";
import { looksVietnamese } from "../tldr-lang.js";

/** `simple` this close to the summary is the summary again. */
export const EXPLAIN_COPY_SIMILARITY = 0.8;

export interface ExplainSource {
  title: string;
  summary: string;
  /** The English title and summary, for names and numbers in a Vietnamese answer. */
  reference?: { title: string; summary: string };
}

const FIRST_PERSON_EN =
  /\b(?:I|I'm|I've|I'd|I'll|me|my|myself|we|we're|we've|we'll|our|ours|ourselves)\b/i;
const FIRST_PERSON_VI = /(?<!\p{L})(?:tôi|chúng tôi|chúng ta)(?!\p{L})/iu;
const ADVICE_EN =
  /\b(?:you|readers?) (?:should|must|need to|ought to|had better)\b|\bI recommend\b/i;
const ADVICE_VI = /(?<!\p{L})(?:bạn (?:nên|cần|hãy)|hãy)(?!\p{L})/iu;
const URL_RE = /https?:\/\/|www\./i;
const EMOJI_RE = /\p{Extended_Pictographic}/u;

function flat(value: unknown, max: number): string | null | undefined {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length <= max ? text : undefined;
}

function fold(text: string): string {
  return foldDiacritics(text.toLowerCase());
}

function fail(reason: ExplainRejectReason): ExplainVerdict {
  return { ok: false, reason };
}

/**
 * A model answer as a `StoryExplain`, or the first reason it is rejected:
 * shape, length, language, a number the story never states, a term the story
 * does not contain, first person, a URL, an emoji or advice, or a `simple` that
 * is the summary again.
 */
export function parseStoryExplain(
  raw: unknown,
  lang: "en" | "vi",
  source: ExplainSource
): ExplainVerdict {
  if (!raw || typeof raw !== "object") return fail("shape");
  const r = raw as Record<string, unknown>;
  const max = EXPLAIN_FIELD_MAX[lang];

  // shape and length, in one pass so a too-long string is "length", not "shape".
  const simple = flat(r.simple, max.simple);
  const why = flat(r.why, max.why);
  if (simple === null || why === null) return fail("shape");
  if (!Array.isArray(r.terms)) return fail("shape");
  if (
    r.terms.length < EXPLAIN_TERMS_MIN ||
    r.terms.length > EXPLAIN_TERMS_MAX
  ) {
    return fail("shape");
  }
  let tooLong = simple === undefined || why === undefined;
  const terms: ExplainTerm[] = [];
  for (const t of r.terms) {
    if (!t || typeof t !== "object") return fail("shape");
    const rec = t as Record<string, unknown>;
    const term = flat(rec.term, max.term);
    const definition = flat(rec.definition, max.definition);
    if (term === null || definition === null) return fail("shape");
    if (term === undefined || definition === undefined) tooLong = true;
    else terms.push({ term, definition });
  }
  if (tooLong) return fail("length");
  const value: StoryExplain = {
    simple: simple as string,
    why: why as string,
    terms,
  };
  const prose = [value.simple, value.why, ...terms.map((t) => t.definition)];
  const all = [...prose, ...terms.map((t) => t.term)];

  if (lang === "vi") {
    if (!looksVietnamese(value.simple) || !looksVietnamese(value.why)) {
      return fail("language");
    }
  } else if (all.some(looksVietnamese)) {
    return fail("language");
  }

  const storyText = `${source.title}\n${source.summary}`;
  const known = source.reference
    ? `${storyText}\n${source.reference.title}\n${source.reference.summary}`
    : storyText;
  if (unsourcedNumbers(known, all.join("\n")).length > 0) {
    return fail("numbers");
  }

  const foldedStory = fold(storyText);
  if (terms.some((t) => !foldedStory.includes(fold(t.term)))) {
    return fail("term_not_in_story");
  }

  const text = all.join("\n");
  const first = lang === "vi" ? FIRST_PERSON_VI : FIRST_PERSON_EN;
  const advice = lang === "vi" ? ADVICE_VI : ADVICE_EN;
  if (
    first.test(text) ||
    advice.test(text) ||
    URL_RE.test(text) ||
    EMOJI_RE.test(text)
  ) {
    return fail("voice");
  }

  if (
    source.summary &&
    titleSimilarity(value.simple, source.summary) >= EXPLAIN_COPY_SIMILARITY
  ) {
    return fail("copy");
  }
  return { ok: true, value };
}

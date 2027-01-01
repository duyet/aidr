import { unsourcedNumbers } from "../../src/lib/paper.js";
import {
  type GeneratedLength,
  SUMMARY_LIMITS,
} from "../../src/lib/summary-length.js";
import { TEASER_PATTERNS } from "../en-summary.js";
import { splitSentences } from "../sentences.js";
import { repeatsHeadline, viEnRatioIssues } from "../summary-budget.js";
import { looksVietnamese } from "../tldr-lang.js";
import {
  type DraftCheck,
  draftIssuesByCheck,
} from "../translation-draft-check.js";
import type { KnowledgeRule } from "../translation-knowledge.js";

export const GENERATED_LENGTHS: readonly GeneratedLength[] = [
  "very_short",
  "medium",
];

/** The medium version must carry at least this many times the card summary's text. */
export const MEDIUM_MIN_RATIO = 1.4;

export type LengthRejectReason =
  | "empty"
  | "length"
  | "ratio"
  | "numbers"
  | "not_shorter"
  | "no_more_facts"
  | "repeat"
  | "teaser"
  | "language"
  | "unfinished"
  | "missing";

export type LengthVerdict =
  { ok: true; text: string } | { ok: false; reason: LengthRejectReason };

export interface LengthCheckInput {
  lang: "en" | "vi";
  length: GeneratedLength;
  text: string;
  title: string;
  /** The card summary of the same language. */
  short: string;
  /** English: the numbers' source (title and clipped text). Vietnamese: the
   * English text of the same length. */
  source: string;
  /** Vietnamese only: the English version of the same length. */
  english?: string;
  rules?: KnowledgeRule[];
}

export const NUMBER_CHECKS: readonly DraftCheck[] = [
  "magnitude",
  "version",
  "decimal",
  "dollar",
];

/** The first reason a version is rejected, or null when it passes. */
export function lengthRejection(
  input: LengthCheckInput
): LengthRejectReason | null {
  const { lang, length, title, short } = input;
  const text = input.text.trim();
  if (!text) return "empty";
  const limit = SUMMARY_LIMITS[lang][length];
  if (
    text.length > limit.max ||
    splitSentences(text).length > limit.maxSentences
  ) {
    return "length";
  }
  if (!/[.!?]["')\]]?$/.test(text)) return "unfinished";
  if (lang === "vi" && input.english) {
    if (viEnRatioIssues(text, input.english).length > 0) return "ratio";
  }
  if (unsourcedNumbers(`${input.source}\n${short}`, text).length > 0) {
    return "numbers";
  }
  if (length === "very_short" && text.length >= short.trim().length) {
    return "not_shorter";
  }
  if (
    length === "medium" &&
    text.length < MEDIUM_MIN_RATIO * short.trim().length
  ) {
    return "no_more_facts";
  }
  if (repeatsHeadline(title, text)) return "repeat";
  if (TEASER_PATTERNS.some((pattern) => pattern.test(text))) return "teaser";
  if (lang === "en" && looksVietnamese(text)) return "language";
  if (lang === "vi") {
    if (!looksVietnamese(text)) return "language";
    if (input.english) {
      const checks = draftIssuesByCheck(
        { title: "", summary: input.english },
        { title: "", summary: text },
        input.rules ?? [],
        false
      );
      for (const [check, issues] of Object.entries(checks)) {
        if (issues.length === 0) continue;
        if (NUMBER_CHECKS.includes(check as DraftCheck)) return "numbers";
        if (check !== "length" && check !== "repeat") return "language";
      }
    }
  }
  return null;
}

export type LengthAnswers = Map<
  number,
  Partial<Record<GeneratedLength, string>>
>;

export function resultRows(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as Record<string, unknown>;
  for (const key of ["results", "summaries", "items"]) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[];
  }
  return [];
}

/** Every answer the model gave for a requested index, once each. A length
 * that is not a string is no answer. */
export function parseLengthAnswers(
  raw: unknown,
  requested: ReadonlySet<number>
): LengthAnswers {
  const out: LengthAnswers = new Map();
  for (const entry of resultRows(raw)) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const i = Number(row.i);
    if (!requested.has(i) || out.has(i)) continue;
    const answer: Partial<Record<GeneratedLength, string>> = {};
    for (const length of GENERATED_LENGTHS) {
      const value = row[length];
      if (typeof value === "string") answer[length] = value.trim();
    }
    out.set(i, answer);
  }
  return out;
}

/** One verdict per wanted length, each judged alone, so one bad length never
 * rejects the other. */
export function lengthVerdicts(
  answer: Partial<Record<GeneratedLength, string>> | undefined,
  want: readonly GeneratedLength[],
  check: (length: GeneratedLength, text: string) => LengthRejectReason | null
): Partial<Record<GeneratedLength, LengthVerdict>> {
  const out: Partial<Record<GeneratedLength, LengthVerdict>> = {};
  for (const length of want) {
    const text = answer?.[length];
    if (text === undefined) {
      out[length] = { ok: false, reason: "missing" };
      continue;
    }
    const reason = check(length, text);
    out[length] = reason
      ? { ok: false, reason }
      : { ok: true, text: text.trim() };
  }
  return out;
}

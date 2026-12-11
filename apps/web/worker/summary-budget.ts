/**
 * Length and repetition budgets for the reader-facing card text, shared by
 * the English summary guard (en-summary.ts) and the Vietnamese draft check
 * (translation-draft-check.ts). A text over budget is rejected and written
 * again, never cut: a clipped sentence loses its last fact.
 */

import { stripTitleByline } from "../src/lib/plain-text.js";
import { withoutRestatedHeadline } from "./notify/headline-repeat.js";
import { splitSentences } from "./sentences.js";

/** One or two sentences on the card: the main fact, then the detail that
 * matters most. 140 and 160 in one sentence until 2026-12-11, which left no
 * room for the second fact. */
export const EN_SUMMARY_MAX_CHARS = 200;
export const VI_SUMMARY_MAX_CHARS = 230;
export const SUMMARY_MAX_SENTENCES = 2;
/** The Vietnamese summary may run a quarter longer than its English twin. */
export const MAX_VI_EN_LENGTH_RATIO = 1.25;
export const EN_TITLE_MAX_CHARS = 70;
export const VI_TITLE_MAX_CHARS = 80;

/** Over `max` characters, or more than two sentences. */
export function summarySizeIssues(summary: string, max: number): string[] {
  const text = summary.trim();
  const issues: string[] = [];
  if (text.length > max) {
    issues.push(
      `the summary is ${text.length} characters; write one or two sentences of at most ${max} in all`
    );
  }
  if (splitSentences(text).length > SUMMARY_MAX_SENTENCES) {
    issues.push("the summary has more than two sentences; write one or two");
  }
  return issues;
}

/** True when every clause of the summary only restates its headline. */
export function repeatsHeadline(title: string, summary: string): boolean {
  if (!title.trim() || !summary.trim()) return false;
  return withoutRestatedHeadline(title, summary) === "";
}

const REPEAT_ISSUE = "the summary only repeats the headline; state a new fact";

/** Size and repetition issues of an English card summary. */
export function cardSummaryIssues(
  summary: string,
  max: number,
  title: string
): string[] {
  return [
    ...summarySizeIssues(summary, max),
    ...(repeatsHeadline(title, summary) ? [REPEAT_ISSUE] : []),
  ];
}

export function repeatIssues(title: string, summary: string): string[] {
  return repeatsHeadline(title, summary) ? [REPEAT_ISSUE] : [];
}

export function headlineLengthIssues(title: string, max: number): string[] {
  const length = title.trim().length;
  return length > max
    ? [`the headline is ${length} characters; write at most ${max}`]
    : [];
}

/** A headline that still ends with a "(Name/Outlet)" credit. */
export function bylineIssues(title: string): string[] {
  const text = title.trim();
  return stripTitleByline(text) !== text
    ? ["the headline ends with a (Name/Outlet) credit; drop it"]
    : [];
}

/** The Vietnamese summary against the English card summary it translates. */
export function viEnRatioIssues(vi: string, en: string): string[] {
  const viLength = vi.trim().length;
  const enLength = en.trim().length;
  if (enLength === 0 || viLength / enLength <= MAX_VI_EN_LENGTH_RATIO) {
    return [];
  }
  return [
    `the summary is ${Math.round((viLength / enLength) * 100)}% of the English length; keep it within ${MAX_VI_EN_LENGTH_RATIO * 100}%`,
  ];
}

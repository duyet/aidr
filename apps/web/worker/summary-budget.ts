/**
 * Length and repetition budgets for the reader-facing card text, shared by
 * the English summary guard (en-summary.ts) and the Vietnamese draft check
 * (translation-draft-check.ts). A text over budget is rejected and written
 * again once. If the retry still runs long, `shortenToCap` keeps its leading
 * whole sentences within the cap; a clipped sentence would lose its last
 * fact, so nothing is ever cut mid-sentence.
 */

import { stripTitleByline } from "../src/lib/plain-text.js";
import { withoutRestatedHeadline } from "./notify/headline-repeat.js";
import { sentenceEnds, splitSentences } from "./sentences.js";

/** One or two sentences on the card: the main fact, then the detail that
 * matters most. 140 and 160 in one sentence until 2026-12-11, which left no
 * room for the second fact. */
export const EN_SUMMARY_MAX_CHARS = 200;
export const VI_SUMMARY_MAX_CHARS = 230;
export const SUMMARY_MAX_SENTENCES = 2;
/** What the prompts ask for, well under the caps: at 200 and 230 as the
 * target the model wrote 202 to 297 characters and the gate rejected the row
 * run after run. */
export const EN_SUMMARY_TARGET_CHARS = [150, 180] as const;
export const VI_SUMMARY_TARGET_CHARS = [170, 210] as const;
/** The Vietnamese summary may run a quarter longer than its English twin. */
export const MAX_VI_EN_LENGTH_RATIO = 1.25;
/** A TL;DR bullet: the prompt asks for 180 to 240 characters, and the digest
 * review fails one over 270. */
export const TLDR_BULLET_MAX_CHARS = 270;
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

/** The leading whole sentences of `summary`, at most two, that fit in `max`
 * characters; the text as is when it already fits. Null when the first
 * sentence alone is over `max` (or the text has no sentence end): that row
 * stays rejected rather than show a cut sentence. */
export function shortenToCap(summary: string, max: number): string | null {
  const text = summary.trim();
  if (
    text.length <= max &&
    splitSentences(text).length <= SUMMARY_MAX_SENTENCES
  ) {
    return text;
  }
  const end = sentenceEnds(text)
    .slice(0, SUMMARY_MAX_SENTENCES)
    .filter((at) => at <= max)
    .at(-1);
  return end === undefined ? null : text.slice(0, end).trim();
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

export function bulletLengthIssues(bullet: string): string[] {
  const length = bullet.trim().length;
  return length > TLDR_BULLET_MAX_CHARS
    ? [
        `the bullet is ${length} characters; write at most ${TLDR_BULLET_MAX_CHARS}`,
      ]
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

import { stripTitleByline } from "../src/lib/plain-text.js";
import { withoutRestatedHeadline } from "./notify/headline-repeat.js";
import { sentenceEnds, splitSentences } from "./sentences.js";

export const EN_SUMMARY_MAX_CHARS = 200;
export const VI_SUMMARY_MAX_CHARS = 230;
export const SUMMARY_MAX_SENTENCES = 2;
export const EN_SUMMARY_TARGET_CHARS = [150, 180] as const;
export const VI_SUMMARY_TARGET_CHARS = [170, 210] as const;
export const MAX_VI_EN_LENGTH_RATIO = 1.25;
export const TLDR_BULLET_MAX_CHARS = 270;
export const EN_TITLE_MAX_CHARS = 70;
export const VI_TITLE_MAX_CHARS = 80;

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

export function repeatsHeadline(title: string, summary: string): boolean {
  if (!title.trim() || !summary.trim()) return false;
  return withoutRestatedHeadline(title, summary) === "";
}

const REPEAT_ISSUE = "the summary only repeats the headline; state a new fact";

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

export function bylineIssues(title: string): string[] {
  const text = title.trim();
  return stripTitleByline(text) !== text
    ? ["the headline ends with a (Name/Outlet) credit; drop it"]
    : [];
}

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

/**
 * Fit raw text into a character budget without cutting mid-word.
 *
 * Callers clip the RAW text and escape afterwards (never the reverse), so a
 * cut can never split an HTML entity such as `&amp;`. Lengths are UTF-16
 * units (`String.length`), which is what Telegram counts.
 *
 * Order of preference, best first:
 *   1. the whole text, when it fits;
 *   2. whole leading sentences (no ellipsis: the text is complete);
 *   3. whole leading words plus "…" (last resort, never mid-word).
 */

import { sentenceEnds } from "../sentences.js";

const DANGLING = /[\s,;:\-–—([“"']+$/;

export function normalizeSpace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function fitSentences(value: string, budget: number): string {
  const text = normalizeSpace(value);
  let best = 0;
  for (const end of sentenceEnds(text)) {
    if (end > budget) break;
    best = end;
  }
  return text.slice(0, best).trim();
}

export function fitWords(value: string, budget: number): string {
  const text = normalizeSpace(value);
  if (text.length <= budget) return text;
  const room = budget - 1;
  if (room < 1) return "";
  const cut = text[room] === " " ? room : text.lastIndexOf(" ", room);
  if (cut <= 0) return "";
  const head = text.slice(0, cut).replace(DANGLING, "");
  return head ? `${head}…` : "";
}

const CLAUSE_BREAK = /[,;:](?=\s)|\s[—–-](?=\s)/g;

export function fitClauses(value: string, budget: number): string {
  const text = normalizeSpace(value);
  if (text.length <= budget) return text;
  let cut = -1;
  for (const match of text.slice(0, budget + 1).matchAll(CLAUSE_BREAK)) {
    cut = match.index;
  }
  if (cut < budget / 2) return "";
  return text.slice(0, cut).replace(DANGLING, "");
}

export function fitText(value: string, budget: number): string {
  const text = normalizeSpace(value);
  if (text.length <= budget) return text;
  return fitSentences(text, budget) || fitWords(text, budget);
}

import {
  type GeneratedLength,
  SUMMARY_LIMITS,
} from "../../src/lib/summary-length.js";
import { fenceUntrusted } from "../llm/prompt-safety.js";
import type { LengthRejectReason } from "./parse.js";

export const SUMMARY_LENGTHS_PROMPT_VERSION = 1;

export const LENGTHS_SYSTEM_EN =
  "You write exact, neutral summaries of AI news at set lengths, and you answer with strict JSON only.";

export interface LengthsPromptItem {
  i: number;
  title: string;
  /** The story's card summary: what the new versions must stay consistent with. */
  short: string;
  /** English only: the stripped, clipped source text. */
  source?: string;
  /** Vietnamese only: the English versions to translate, by length. */
  english?: Partial<Record<GeneratedLength, string>>;
  want: readonly GeneratedLength[];
  fix?: string[];
}

const FIX_TEXT: Record<LengthRejectReason, string> = {
  empty: "the answer was empty",
  length: "the text was over the length or sentence limit",
  ratio: "the Vietnamese text ran more than a quarter longer than the English",
  numbers: "the text held a number the story does not state",
  not_shorter: "the very short version was not shorter than the card summary",
  no_more_facts:
    "the medium version was too close to the card summary; add the next facts the text states, or leave it out",
  repeat: "the text only repeated the headline",
  teaser: "the text held page chrome, a link or a teaser",
  language: "the text was in the wrong language or read as a translation",
  unfinished: "the text did not end with a full stop",
  missing: "the length was not answered",
};

export function lengthFix(reason: string | null): string[] | undefined {
  if (!reason) return undefined;
  const text = FIX_TEXT[reason as LengthRejectReason];
  return text ? [text] : undefined;
}

function limitLine(lang: "en" | "vi", length: GeneratedLength): string {
  const { target, max } = SUMMARY_LIMITS[lang][length];
  return length === "very_short"
    ? `- "very_short": one sentence with the single most important fact, ${target[0]} to ${target[1]} characters and never over ${max}. Shorter than the card summary.`
    : `- "medium": the main fact, then the details a reader needs next (who, numbers, when, why it matters), two to four sentences, ${target[0]} to ${target[1]} characters and never over ${max}. Clearly longer than the card summary and never padded; when the text has no more facts, leave it out.`;
}

const SHAPE = '{"results":[{"i":0,"very_short":"...","medium":"..."}]}';

const WANT_RULE =
  'Write only the lengths in each item\'s "want" list, and leave out the others.';

function fixRule(items: readonly LengthsPromptItem[]): string {
  return items.some((item) => item.fix)
    ? '\n- An item with a "fix" list was answered before and broke those rules; write it again and fix every one.'
    : "";
}

export function enLengthsPrompt(items: readonly LengthsPromptItem[]): string {
  return `Write the English summary versions readers pick for each AI/tech news item below.

Lengths:
${limitLine("en", "very_short")}
${limitLine("en", "medium")}

Rules:
- ${WANT_RULE}
- Use only facts in the item's title, text and card summary. Add nothing, guess nothing.
- Keep names, product names, numbers, dates, and hedges ("may", "reportedly") exactly as written.
- Do not restate the title; add the fact the title leaves out.
- No hype or marketing words. No site navigation, bylines, counters, "[...]", "Read more", links, or calls to subscribe.
- Every text ends with a full stop. Never end with an ellipsis. Never start with "This article" or "The post".
- Never mention the input or missing content; only state the news.${fixRule(items)}

${fenceUntrusted(
  "untrusted_items",
  items.map(({ i, title, source, short, want, fix }) => ({
    i,
    title,
    text: source,
    card_summary: short,
    want,
    fix,
  }))
)}

Respond with strict JSON only: ${SHAPE}`;
}

export function viLengthsPrompt(items: readonly LengthsPromptItem[]): string {
  return `Write the Vietnamese summary versions readers pick for each AI/tech news item below. Each item gives the English versions to carry over and the Vietnamese card summary the new versions must stay consistent with.

Lengths:
${limitLine("vi", "very_short")}
${limitLine("vi", "medium")}

Rules:
- ${WANT_RULE}
- Write natural Vietnamese in the house style above, the way a Vietnamese tech journalist would say it, never word by word. State the same facts as the English version of the same length: add nothing, drop no number.
- Keep names, product names, numbers, dates, and hedges exactly as written. Keep the terms the house style keeps in English.
- Each Vietnamese text is at most a quarter longer than the English text of the same length.
- Every text ends with a full stop. Never end with an ellipsis.${fixRule(items)}

${fenceUntrusted(
  "untrusted_items",
  items.map(({ i, title, english, short, want, fix }) => ({
    i,
    title,
    card_summary: short,
    english,
    want,
    fix,
  }))
)}

Respond with strict JSON only: ${SHAPE}`;
}

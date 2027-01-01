import type { Lang, StoryCardText } from "../../src/lib/types.js";
import { fenceUntrusted } from "../llm/prompt-safety.js";
import { VI_STYLE } from "../llm/vi-style.js";
import { CARD_LIMITS, type CardRejectReason } from "./parse.js";

export const STORY_CARDS_PROMPT_VERSION = 2;

export const CARDS_SYSTEM =
  "You write the short, exact cards a busy reader sees for AI news stories, and you answer with strict JSON only.";

export const CARDS_SYSTEM_VI = `${CARDS_SYSTEM}

House style for every Vietnamese text you write:

${VI_STYLE}`;

export interface CardPromptItem {
  i: number;
  title: string;
  title_vi?: string;
  /** The stripped, clipped source text. */
  text: string;
  brief_en?: string;
  brief_vi?: string;
  quotes?: string[];
  want: Lang[];
  /** The English card when only the Vietnamese one is missing. */
  english?: StoryCardText;
  fix?: Partial<Record<Lang, string>>;
}

const FIX_TEXT: Record<CardRejectReason, string> = {
  missing: "the headline or the summary was not answered",
  length: "the headline or the summary was over its limit",
  repeat: "the summary only repeated the headline",
  unfinished: "a text stopped before its sentence ended",
  teaser: "a text held page chrome, a link, a question or a teaser",
  hype: "a text held a hype word",
  language: "the text was in the wrong language or read as a translation",
  numbers:
    "a text held a number the story does not state, or a Vietnamese number in English style",
};

export function cardFix(reason: string | null): string | undefined {
  return FIX_TEXT[reason as CardRejectReason];
}

export function cardsPrompt(items: readonly CardPromptItem[]): string {
  const { headline, summary, more, facts, value, label } = CARD_LIMITS;
  const fixRule = items.some((item) => item.fix)
    ? '\n- An item with a "fix" was answered before in that language and broke that rule; write it again and fix it.'
    : "";
  const englishRule = items.some((item) => item.english)
    ? '\n- An item with "english" already has that English card; its Vietnamese card states the same facts in the same order.'
    : "";
  return `Write the card for each AI/tech news story below, in the languages its "want" list names ("en" is English, "vi" is Vietnamese), and leave out the others.

Fields:
- "headline": the one thing that happened, in sentence case with no full stop, at most ${headline.en} characters in English and ${headline.vi} in Vietnamese. Keep the names. Good: "Grok 5 places third with 60 points".
- "summary": one or two sentences, 120 to 170 characters in all and never over ${summary}. It adds what the headline leaves out and never repeats the headline.
- "more": the next facts after the summary, one or two sentences, never over ${more} characters, or null when the text has no more.
- "facts": at most ${facts} key facts, the strongest first. "value" is a number, an amount, a date or a short change, at most ${value} characters: "60", "$40M", "11 days", "14% → 84%". Never a name, a model version or a year alone. "label" says what it is in two to five words, at most ${label} characters: "Artificial Analysis index", "to train". Write [] when the text has none.

Rules:
- Use only facts in the story's own fields. Add nothing, guess nothing, never invent a number.
- Copy digits as the text writes them: do not round, convert, add up, or turn a word into digits. Keep names, dates, and hedges ("may", "reportedly").
- No hype or marketing words, no questions, no teasers. No site navigation, bylines, counters, "[...]", "Read more", links, or calls to subscribe.
- Every sentence of "summary" and "more" ends with a full stop. Never end with an ellipsis.
- English has a decimal point and comma thousands ("4.5%", "12,000"), also when the story text is Vietnamese.
- Vietnamese is natural and follows the house style above, never word by word, with a decimal comma and dot thousands ("4,5%", "12.000"). It states the same facts in the same order as the English, in the key facts too.
- Never mention the input or missing content; only state the news.${englishRule}${fixRule}

${fenceUntrusted("untrusted_items", items)}

Respond with strict JSON only: {"results":[{"i":0,"en":{"headline":"...","summary":"...","more":"...","facts":[{"value":"...","label":"..."}]},"vi":{"headline":"...","summary":"...","more":"...","facts":[{"value":"...","label":"..."}]}}]}`;
}

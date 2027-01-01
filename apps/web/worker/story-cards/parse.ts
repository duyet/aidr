import { cardFacts, englishDecimals } from "../../src/lib/card-facts.js";
import { unsourcedNumbers } from "../../src/lib/paper.js";
import type { Lang, StoryCardText } from "../../src/lib/types.js";
import { TEASER_PATTERNS } from "../en-summary.js";
import { withoutRestatedHeadline } from "../notify/headline-repeat.js";
import {
  EN_TITLE_MAX_CHARS,
  repeatsHeadline,
  shortenToCap,
  VI_TITLE_MAX_CHARS,
} from "../summary-budget.js";
import { NUMBER_CHECKS, resultRows } from "../summary-lengths/parse.js";
import { looksVietnamese } from "../tldr-lang.js";
import {
  type DraftCheck,
  draftIssuesByCheck,
  viThousands,
} from "../translation-draft-check.js";
import type { KnowledgeRule } from "../translation-knowledge.js";

export const CARD_LANGS: readonly Lang[] = ["en", "vi"];

export const CARD_LIMITS = {
  headline: { en: EN_TITLE_MAX_CHARS, vi: VI_TITLE_MAX_CHARS },
  summary: 200,
  more: 260,
  facts: 4,
  value: 16,
  label: 40,
} as const;

export type CardRejectReason =
  | "missing"
  | "length"
  | "repeat"
  | "unfinished"
  | "teaser"
  | "hype"
  | "language"
  | "numbers";

export type CardVerdict =
  { ok: true; card: StoryCardText } | { ok: false; reason: CardRejectReason };

const HYPE_RE =
  /\b(?:revolutionary|game[- ]chang(?:ing|er)|groundbreaking|mind-blowing|jaw-dropping|exciting)\b|không thể tin nổi|điều bất ngờ|gây sốc/iu;
const TEASE_RE =
  /\?$|\bhere['’]s (?:why|how|what)\b|\bwhat you need to know\b|\byou won['’]t believe\b/iu;
const DANGLING_RE =
  /(?:[,:;–—-]|\s(?:a|an|the|and|or|of|to|with|for|và|của|để|với))$/iu;
const FINISHED_RE = /[.!?]["')\]]?$/;

const EN_THOUSANDS_RE = /(\d+(?:\.\d+)?)\s?(?:k|thousand)(?![\p{L}\p{N}])/giu;
const EN_MONTH_RE =
  /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b/g;
const EN_MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** The digits the Vietnamese house style writes where English has none:
 *  "$4.8K" is "4.800 USD" and "May 5" is "5 tháng 5". */
function viNumberForms(source: string): string {
  return [
    ...[...source.matchAll(EN_THOUSANDS_RE)].map((m) =>
      viThousands(Number(m[1]) * 1000)
    ),
    ...[...source.matchAll(EN_MONTH_RE)].map(
      (m) => EN_MONTHS.indexOf(m[1]) + 1
    ),
  ].join(" ");
}

function clean(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().normalize("NFC")
    : "";
}

export interface CardCheckInput {
  lang: Lang;
  /** The model's answer for this language. */
  answer: unknown;
  title: string;
  /** Every text the prompt gave for the story: where its numbers must come from. */
  source: string;
  rules?: KnowledgeRule[];
}

/** The facts that hold on their own. A bad one is dropped and the card stays. */
function soundFacts(
  raw: unknown,
  lang: Lang,
  source: string,
  known: string
): StoryCardText["facts"] {
  const out: StoryCardText["facts"] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const value = clean(entry?.value).replace(/\s*->\s*/g, " → ");
    const label = clean(entry?.label);
    const text = `${value} ${label}`;
    if (
      !/\d/.test(value) ||
      value.length > CARD_LIMITS.value ||
      !label ||
      label.length > CARD_LIMITS.label ||
      out.some((fact) => fact.value === value) ||
      unsourcedNumbers(known, text).length > 0
    ) {
      continue;
    }
    if (lang === "en" && looksVietnamese(text)) continue;
    if (lang === "vi") {
      const issues = draftIssuesByCheck(
        { title: "", summary: source },
        { title: "", summary: text },
        [],
        false
      );
      if (NUMBER_CHECKS.some((check) => issues[check].length > 0)) continue;
    }
    out.push({ value, label });
  }
  return cardFacts(out, lang).slice(0, CARD_LIMITS.facts);
}

/** One language's card, judged without looking at the other language. */
export function cardVerdict(input: CardCheckInput): CardVerdict {
  const { lang, title, source } = input;
  const reject = (reason: CardRejectReason): CardVerdict => ({
    ok: false,
    reason,
  });
  const raw = (input.answer ?? {}) as Record<string, unknown>;
  const text = (value: unknown) =>
    lang === "en" ? englishDecimals(clean(value)) : clean(value);
  // The last dot of "U.S." is part of the name.
  const headline = text(raw.headline).replace(/(?<!\.|\.\p{Lu})\.$/u, "");
  const answered = text(raw.summary);
  if (!headline || !answered) return reject("missing");
  if (headline.length > CARD_LIMITS.headline[lang]) return reject("length");

  const added = withoutRestatedHeadline(headline, answered);
  if (!added) return reject("repeat");
  const summary = shortenToCap(added, CARD_LIMITS.summary);
  if (!summary) return reject("length");
  const next = shortenToCap(text(raw.more), CARD_LIMITS.more);
  const more = next && !repeatsHeadline(summary, next) ? next : null;

  const fields = more ? [headline, summary, more] : [headline, summary];
  if (
    DANGLING_RE.test(headline) ||
    !fields.slice(1).every((text) => FINISHED_RE.test(text))
  ) {
    return reject("unfinished");
  }
  if (
    TEASE_RE.test(headline) ||
    fields.some((text) => TEASER_PATTERNS.some((re) => re.test(text)))
  ) {
    return reject("teaser");
  }
  if (fields.some((text) => HYPE_RE.test(text))) return reject("hype");

  const all = fields.join("\n");
  if (looksVietnamese(lang === "vi" ? summary : all) !== (lang === "vi")) {
    return reject("language");
  }
  const known = lang === "vi" ? `${source}\n${viNumberForms(source)}` : source;
  if (unsourcedNumbers(known, all).length > 0) return reject("numbers");
  if (lang === "vi") {
    const checks = draftIssuesByCheck(
      { title, summary: source },
      { title: headline, summary: fields.slice(1).join(" ") },
      input.rules ?? [],
      false
    );
    for (const [check, issues] of Object.entries(checks)) {
      // A card holds a few facts of the source, so it may leave a term out.
      if (issues.length === 0 || check === "keep") continue;
      return reject(
        NUMBER_CHECKS.includes(check as DraftCheck) ? "numbers" : "language"
      );
    }
  }
  return {
    ok: true,
    card: {
      headline,
      summary,
      more,
      facts: soundFacts(raw.facts, lang, source, known),
    },
  };
}

export type CardAnswers = Map<number, Partial<Record<Lang, unknown>>>;

/** The first answer for each requested index that holds a card in some language. */
export function parseCardAnswers(
  raw: unknown,
  requested: ReadonlySet<number>
): CardAnswers {
  const out: CardAnswers = new Map();
  for (const entry of resultRows(raw)) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const i = Number(row.i);
    if (!requested.has(i) || out.has(i)) continue;
    const langs = CARD_LANGS.filter(
      (lang) => row[lang] && typeof row[lang] === "object"
    );
    if (langs.length === 0) continue;
    out.set(i, Object.fromEntries(langs.map((lang) => [lang, row[lang]])));
  }
  return out;
}

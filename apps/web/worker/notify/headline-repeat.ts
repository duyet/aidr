import { firstSentence } from "../sentences.js";
import { normalizeSpace } from "./fit-text.js";

const RESTATED_TITLE_SHARE = 0.8;

const TOKEN = /\d+(?:[.,]\d+)*[\p{L}\p{N}]*|[\p{L}\p{N}]+/gu;
const POSSESSIVE = /['’]s(?![\p{L}\p{N}])/gu;
const DASH = /\s+[—–-]\s+/;
const TRAILING_SOURCE = /\s*\([^()]*\)\s*$/;

const NAME = String.raw`[\p{Lu}@][\p{L}\p{N}.&'’_-]*`;
const BYLINE = new RegExp(
  String.raw`^${NAME}(?:(?:\s*/\s*|\s+(?:từ|from)\s+|\s+)${NAME}){0,7}\s?:\s+`,
  "u"
);

const STOPWORDS = new Set(
  [
    ...["a", "an", "the", "and", "or", "but", "that", "than", "as"],
    ...["of", "in", "on", "at", "for", "from", "with", "into"],
    ...["onto", "via"],
    ...["các", "những", "một", "và", "hoặc", "nhưng", "rằng", "mà", "của"],
    ...["với", "để", "trong", "từ", "về", "tại", "ở", "vào", "cho", "là"],
  ].map(stem)
);

interface Token {
  word: string;
  name: boolean;
}

interface Headline {
  words: Set<string>;
  content: Set<string>;
  names: string[];
}

function stem(word: string): string {
  if (/\d/.test(word)) return word;
  for (const suffix of ["ing", "ed", "es", "s"]) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 3) {
      return word.slice(0, -suffix.length).replace(/([^aeiouy])\1$/, "$1");
    }
  }
  return word;
}

function tokens(text: string): Token[] {
  const plain = text.normalize("NFC").replace(POSSESSIVE, "");
  return [...plain.matchAll(TOKEN)].map((m) => ({
    word: stem(m[0].toLowerCase()),
    name: /\p{Lu}/u.test(m[0]),
  }));
}

function readHeadline(title: string): Headline {
  const body = tokens(title.replace(TRAILING_SOURCE, ""));
  return {
    words: new Set(tokens(title).map((t) => t.word)),
    content: new Set(
      body.filter((t) => !STOPWORDS.has(t.word)).map((t) => t.word)
    ),
    names: [...new Set(body.filter((t) => t.name).map((t) => t.word))],
  };
}

function keepsNameOrder(names: string[], own: Token[]): boolean {
  const mentioned = [...new Set(own.filter((t) => t.name).map((t) => t.word))];
  const order = mentioned
    .map((word) => names.indexOf(word))
    .filter((at) => at !== -1);
  return order.every((at, i) => i === 0 || at > (order[i - 1] ?? -1));
}

function restates(headline: Headline, clause: string): boolean {
  const content = tokens(clause).filter((t) => !STOPWORDS.has(t.word));
  if (content.length === 0 || headline.content.size === 0) return false;
  if (content.some((t) => !headline.words.has(t.word))) return false;
  const mine = new Set(content.map((t) => t.word));
  const repeated = [...headline.content].filter((w) => mine.has(w)).length;
  if (repeated / headline.content.size < RESTATED_TITLE_SHARE) return false;
  return keepsNameOrder(headline.names, content);
}

function withoutByline(sentence: string): string {
  const byline = BYLINE.exec(sentence)?.[0];
  if (!byline || !/\/| từ | from | :/u.test(byline)) return sentence;
  return sentence.slice(byline.length);
}

export function stripLeadingByline(summary: string): string {
  return withoutByline(normalizeSpace(summary));
}

function afterRestatedClauses(headline: Headline, sentence: string): string {
  const body = withoutByline(sentence);
  let rest = body;
  while (rest) {
    const dash = DASH.exec(rest);
    const clause = dash ? rest.slice(0, dash.index) : rest;
    if (!restates(headline, clause)) break;
    rest = dash ? rest.slice(dash.index + dash[0].length) : "";
  }
  if (rest === body) return sentence;
  const lead = /^[\p{L}\p{N}]+/u.exec(rest)?.[0] ?? "";
  if (lead !== lead.toLowerCase()) return rest;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

export function withoutRestatedHeadline(
  title: string,
  summary: string
): string {
  const headline = readHeadline(title);
  let rest = normalizeSpace(summary);
  while (rest) {
    const lead = firstSentence(rest);
    const kept = afterRestatedClauses(headline, lead);
    if (kept === lead) break;
    rest = `${kept} ${rest.slice(lead.length).trim()}`.trim();
    if (kept) break;
  }
  return rest;
}

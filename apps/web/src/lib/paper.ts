import { looksVietnamese } from "./display-title";
import type { LeadFigures } from "./paper-board";
import { figureText, type PaperFigure, parsePaperFigure } from "./paper-figure";
import type { Findings } from "./paper-finding";
import type { Lang } from "./types";

export const PAPERS_TOPIC = "papers";

const PAPER_SOURCES: ReadonlySet<string> = new Set([
  "hf-papers",
  "arxiv-research",
]);

const ARXIV_ID_RE = /^(\d{4}\.\d{4,5})(?:v\d+)?$/;

export function arxivIdFromUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  let candidate: string | undefined;
  if (host === "arxiv.org" && ["abs", "pdf", "html"].includes(parts[0] ?? "")) {
    candidate = parts[1]?.replace(/\.pdf$/, "");
  } else if (host === "huggingface.co" && parts[0] === "papers") {
    candidate = parts[1];
  }
  return normalizeArxivId(candidate);
}

/** An arXiv id without its version (`2612.11844v2` → `2612.11844`), or
 *  null when the text is not one. */
export function normalizeArxivId(
  raw: string | null | undefined
): string | null {
  const match = raw?.trim().match(ARXIV_ID_RE);
  return match ? match[1] : null;
}

const PAPER_MENTION_RE =
  /(?:arxiv\.org\/(?:abs|pdf|html)\/|huggingface\.co\/papers\/|\barxiv:\s?)(\d{4}\.\d{4,5})/gi;

export function paperIdsInText(text: string | null | undefined): string[] {
  if (!text) return [];
  const ids = new Set<string>();
  for (const match of text.matchAll(PAPER_MENTION_RE)) ids.add(match[1]);
  return [...ids];
}

export function isPaperItem(item: { url: string; source_id: string }): boolean {
  return PAPER_SOURCES.has(item.source_id) || arxivIdFromUrl(item.url) !== null;
}

export function inTopics(
  item: { url: string; source_id: string; category: string | null },
  selected: ReadonlySet<string>
): boolean {
  if (item.category && selected.has(item.category)) return true;
  return selected.has(PAPERS_TOPIC) && isPaperItem(item);
}

export function arxivAbsUrl(paperId: string): string {
  return `https://arxiv.org/abs/${paperId}`;
}

export interface PaperExplainer {
  tldr: string;
  problem: string;
  idea: string;
  steps: string[];
  result: string;
  limits: string;
  figure?: PaperFigure;
}

export const PAPER_STEPS_MIN = 2;
export const PAPER_STEPS_MAX = 4;

export const PAPER_FIELD_MAX = {
  tldr: 200,
  problem: 280,
  idea: 280,
  step: 180,
  result: 280,
  limits: 240,
} as const;
const VI_ALLOWANCE = 1.25;

export interface PaperSignals {
  upvotes: number;
  mentions: number;
  importance: number;
  points: number;
  score: number;
}

export interface PaperOfDay {
  date: string;
  item_id: string;
  paper_id: string | null;
  title: string;
  title_vi: string | null;
  authors: string[];
  paper_url: string;
  /** The picture: a path on this site's proxy, or null when the client draws a tile. */
  thumbnail_url: string | null;
  /** The paper's own abstract (English). Empty or a stub is not shown. */
  abstract: string;
  signals: PaperSignals;
  explainer_en: PaperExplainer | null;
  explainer_vi: PaperExplainer | null;
  /** Published AI;DR stories that link or name the paper, newest first. */
  related_news: PaperStory[];
  /** Model releases whose Hugging Face tags cite the paper. */
  models: PaperModel[];
  /** The deck's results chart, else its slide 1 diagram, per language (no fallback across languages). */
  lead_figure: LeadFigures;
  /** The picture of the main finding, per language, or null (src/lib/paper-finding.ts). */
  findings: Findings | null;
}

export interface PaperStory {
  /** The story; its page is /{id.slice(0, 8)}. */
  id: string;
  title: string;
  title_vi: string | null;
  published_at: number;
  /** The story's own image (`items.image_url`); null when it has none. Clients show a thumbnail only when set. */
  image_url: string | null;
}

export interface PaperModel {
  /** model_releases key: hf:<org>/<repo>. */
  key: string;
  name: string;
  org: string;
  url: string;
}

/** Where the catalog heard of a paper. */
export type PaperListingSource = "hf-daily" | "hf-trending" | "arxiv";

/** One catalog paper (`papers` table), with no explainer. */
export interface PaperListing {
  paper_id: string;
  title: string;
  authors: string[];
  /** YYYY-MM-DD: the Hugging Face Daily Papers date, else the first listing. */
  listed_on: string;
  upvotes: number;
  sources: PaperListingSource[];
  paper_url: string;
  /** The picture: a path on this site's proxy, or null when the client draws a tile. */
  thumbnail_url: string | null;
  related_news: PaperStory[];
  models: PaperModel[];
  lead_figure: LeadFigures;
  /** The picture of the main finding, per language, or null (src/lib/paper-finding.ts). */
  findings: Findings | null;
}

export interface PaperCatalog {
  /** On the Hugging Face trending list in the last day, most upvoted first. */
  trending: PaperListing[];
  /** Daily Papers of the last days, newest day first, most upvoted first. */
  recent: PaperListing[];
}

export function paperExplainerFor(
  paper: PaperOfDay,
  lang: Lang
): PaperExplainer | null {
  return lang === "vi" ? paper.explainer_vi : paper.explainer_en;
}

export function paperTitleFor(paper: PaperOfDay, lang: Lang): string {
  return lang === "vi" && paper.title_vi ? paper.title_vi : paper.title;
}

/**
 * The paper's own abstract when it is at least one sentence, else null.
 * A stub ("abs", a title with no stop) is shorter than a sentence and stays
 * hidden. The explainer is never a stand-in for this text.
 */
export function readableAbstract(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const text = raw.replace(/\s+/g, " ").trim();
  const words = text.split(" ").filter(Boolean);
  if (words.length < 3 || !/[.!?…]/.test(text)) return null;
  return text;
}

function flat(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text && text.length <= max ? text : null;
}

function digitRuns(text: string): string[] {
  return text.match(/\d+/g) ?? [];
}

export function unsourcedNumbers(source: string, text: string): string[] {
  const known = new Set(digitRuns(source));
  return [...new Set(digitRuns(text).filter((n) => !known.has(n)))];
}

/**
 * "abstract" as the paper's summary is a real leftover: Vietnamese says
 * "tóm tắt". The same letters inside the paper's title are not: a title is
 * quoted as written. Model, benchmark, dataset, token and the other jargon
 * Vietnamese tech writing keeps in English are not on this list.
 */
const TITLE_QUOTE_MIN = 12;

export function titleQuoteSpans(
  text: string,
  title: string
): Array<[number, number]> {
  const needle = title.replace(/\s+/g, " ").trim();
  if (needle.length < TITLE_QUOTE_MIN) return [];
  const hay = text.toLowerCase();
  const wanted = needle.toLowerCase();
  const spans: Array<[number, number]> = [];
  let from = 0;
  while (from <= hay.length - wanted.length) {
    const at = hay.indexOf(wanted, from);
    if (at < 0) break;
    spans.push([at, at + needle.length]);
    from = at + wanted.length;
  }
  return spans;
}

function inTitleQuote(at: number, spans: Array<[number, number]>): boolean {
  return spans.some(([start, end]) => at >= start && at < end);
}

export function leftoverEnglishWord(
  text: string,
  title: string
): string | null {
  const spans = titleQuoteSpans(text, title);
  for (const match of text.matchAll(/\babstract\b/gi)) {
    if (!inTitleQuote(match.index ?? 0, spans)) return "abstract";
  }
  return null;
}

export function repairLeftoverEnglish(text: string, title: string): string {
  const spans = titleQuoteSpans(text, title);
  return text.replace(/\babstract\b/gi, (word, offset: number) => {
    if (inTitleQuote(offset, spans)) return word;
    const titled =
      word[0] === word[0].toUpperCase() &&
      (word.length < 2 || word[1] !== word[1].toUpperCase());
    return titled ? "Tóm tắt" : "tóm tắt";
  });
}

function mapStrings(value: unknown, fn: (text: string) => string): unknown {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, fn));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = mapStrings(item, fn);
    }
    return out;
  }
  return value;
}

/** Repair only the Vietnamese half. English keeps the word "abstract". */
export function repairPaperVietnamese(raw: unknown, title: string): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const record = raw as Record<string, unknown>;
  if (!("vi" in record)) return raw;
  return {
    ...record,
    vi: mapStrings(record.vi, (text) => repairLeftoverEnglish(text, title)),
  };
}

export function parsePaperExplainer(
  raw: unknown,
  lang: Lang,
  source: string,
  title = ""
):
  | { ok: true; explainer: PaperExplainer; figureRejected?: string }
  | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "missing" };
  const r = raw as Record<string, unknown>;
  const scale = lang === "vi" ? VI_ALLOWANCE : 1;
  const cap = (n: number) => Math.round(n * scale);
  const fields = {
    tldr: flat(r.tldr, cap(PAPER_FIELD_MAX.tldr)),
    problem: flat(r.problem, cap(PAPER_FIELD_MAX.problem)),
    idea: flat(r.idea, cap(PAPER_FIELD_MAX.idea)),
    result: flat(r.result, cap(PAPER_FIELD_MAX.result)),
    limits: flat(r.limits, cap(PAPER_FIELD_MAX.limits)),
  };
  for (const [name, value] of Object.entries(fields)) {
    if (!value) return { ok: false, reason: `${name} missing or too long` };
  }
  const steps = Array.isArray(r.steps)
    ? r.steps.map((s) => flat(s, cap(PAPER_FIELD_MAX.step)))
    : [];
  if (
    steps.length < PAPER_STEPS_MIN ||
    steps.length > PAPER_STEPS_MAX ||
    steps.some((s) => !s)
  ) {
    return { ok: false, reason: "steps" };
  }
  const explainer: PaperExplainer = {
    tldr: fields.tldr as string,
    problem: fields.problem as string,
    idea: fields.idea as string,
    steps: steps as string[],
    result: fields.result as string,
    limits: fields.limits as string,
  };
  const all = [
    explainer.tldr,
    explainer.problem,
    explainer.idea,
    ...explainer.steps,
    explainer.result,
    explainer.limits,
  ].join("\n");
  const unsourced = unsourcedNumbers(source, all);
  if (unsourced.length > 0) {
    return { ok: false, reason: `number not in source: ${unsourced[0]}` };
  }
  if (lang === "vi" && !looksVietnamese(all)) {
    return { ok: false, reason: "not Vietnamese" };
  }
  const left = lang === "vi" ? leftoverEnglishWord(all, title) : null;
  if (left) {
    return { ok: false, reason: `English word left: ${left}` };
  }
  const figure = checkFigure(r.figure, lang, source);
  if (!figure.ok) return { ok: true, explainer, figureRejected: figure.reason };
  return { ok: true, explainer: { ...explainer, figure: figure.figure } };
}

function checkFigure(
  raw: unknown,
  lang: Lang,
  source: string
): { ok: true; figure: PaperFigure } | { ok: false; reason: string } {
  const parsed = parsePaperFigure(raw, lang);
  if (!parsed.ok) return { ok: false, reason: `figure ${parsed.reason}` };
  const all = figureText(parsed.figure).join("\n");
  const unsourced = unsourcedNumbers(source, all);
  if (unsourced.length > 0) {
    return {
      ok: false,
      reason: `figure number not in source: ${unsourced[0]}`,
    };
  }
  if (lang === "vi" && !looksVietnamese(all)) {
    return { ok: false, reason: "figure not Vietnamese" };
  }
  return parsed;
}

export function readStoredExplainer(
  raw: string | null,
  lang: Lang
): PaperExplainer | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PaperExplainer>;
    if (
      typeof v.tldr === "string" &&
      typeof v.problem === "string" &&
      typeof v.idea === "string" &&
      Array.isArray(v.steps) &&
      v.steps.every((s) => typeof s === "string") &&
      typeof v.result === "string" &&
      typeof v.limits === "string"
    ) {
      const explainer: PaperExplainer = {
        tldr: v.tldr,
        problem: v.problem,
        idea: v.idea,
        steps: v.steps,
        result: v.result,
        limits: v.limits,
      };
      const figure = v.figure ? parsePaperFigure(v.figure, lang) : null;
      return figure?.ok ? { ...explainer, figure: figure.figure } : explainer;
    }
  } catch {}
  return null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isPaperDate(value: string): boolean {
  return DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export const PAPER_FIRST_DATE = "2026-12-11";

export const PAPER_BUILD_DELAY_MS = 30 * 60 * 1000;

export function paperWindow(date: string): { fromSec: number; toSec: number } {
  const toSec = Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000);
  return { fromSec: toSec - 86_400, toSec };
}

export function paperListDate(date: string): string {
  return new Date(paperWindow(date).fromSec * 1000).toISOString().slice(0, 10);
}

export function latestPaperDate(nowMs: number): string {
  return new Date(nowMs - PAPER_BUILD_DELAY_MS).toISOString().slice(0, 10);
}

export function shiftPaperDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

export const PAPERS_INDEX_PATH = "/papers";

export function paperPath(date: string): string {
  return `/papers/${date}`;
}

/** One ranked board card: `/papers/p/2612.11844`. */
export function rankedPaperPath(paperId: string): string {
  return `/papers/p/${paperId}`;
}

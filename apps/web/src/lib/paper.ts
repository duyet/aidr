/**
 * Paper of the day: one research paper a day, picked from the papers the
 * ingest already stored and explained in a fixed shape that the page draws
 * as a diagram. Shared by the Worker step (`worker/paper-of-day.ts`), the
 * pages and the JSON API. See ALGORITHM.md §10e.
 */
import { looksVietnamese } from "./display-title";
import { figureText, type PaperFigure, parsePaperFigure } from "./paper-figure";
import type { Lang } from "./types";

/** Filter key of the Papers topic chip. Lowercase, so it can never equal a
 *  scorer category ("Research" and the rest are capitalised). */
export const PAPERS_TOPIC = "papers";

/** Sources whose every row is a paper. */
const PAPER_SOURCES: ReadonlySet<string> = new Set([
  "hf-papers",
  "arxiv-research",
]);

const ARXIV_ID_RE = /^(\d{4}\.\d{4,5})(?:v\d+)?$/;

/** The arXiv id a paper link names (`arxiv.org/abs|pdf|html/<id>` or
 *  `huggingface.co/papers/<id>`, whose ids are arXiv ids), or null. */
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

/** Every arXiv id a text names as a paper link or an `arXiv:<id>` mention. */
export function paperIdsInText(text: string | null | undefined): string[] {
  if (!text) return [];
  const ids = new Set<string>();
  for (const match of text.matchAll(PAPER_MENTION_RE)) ids.add(match[1]);
  return [...ids];
}

/** A story is a paper when its source only carries papers or its link is a
 *  paper page. The Papers chip and the pick use this one rule. */
export function isPaperItem(item: { url: string; source_id: string }): boolean {
  return PAPER_SOURCES.has(item.source_id) || arxivIdFromUrl(item.url) !== null;
}

/** The topic-chip filter: a story is shown when its category is picked, or
 *  when Papers is picked and it is a paper. */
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

/** The fixed shape of one explanation. The diagram draws exactly these
 *  fields: problem, idea, the steps of how it works, the result, limits. */
export interface PaperExplainer {
  /** One sentence a reader can stop at. */
  tldr: string;
  problem: string;
  idea: string;
  /** How it works, in order. */
  steps: string[];
  result: string;
  limits: string;
  /** The generated visual; absent on older rows and when it failed its checks. */
  figure?: PaperFigure;
}

export const PAPER_STEPS_MIN = 2;
export const PAPER_STEPS_MAX = 4;

/** Character caps per field for English. Vietnamese runs about a quarter
 *  longer for the same facts, so it gets `VI_ALLOWANCE` more. */
export const PAPER_FIELD_MAX = {
  tldr: 200,
  problem: 280,
  idea: 280,
  step: 180,
  result: 280,
  limits: 240,
} as const;
const VI_ALLOWANCE = 1.25;

/** Why the paper was picked, frozen when the row is written. */
export interface PaperSignals {
  /** Hugging Face Daily Papers upvotes at pick time; 0 when not listed. */
  upvotes: number;
  /** Independent source families in the story's cluster. */
  mentions: number;
  importance: number;
  points: number;
  score: number;
}

export interface PaperOfDay {
  /** Audience-zone date the pick is published on (YYYY-MM-DD). */
  date: string;
  item_id: string;
  paper_id: string | null;
  title: string;
  title_vi: string | null;
  authors: string[];
  paper_url: string;
  signals: PaperSignals;
  /** Null means that language is not written yet. Never filled from the
   *  other language. */
  explainer_en: PaperExplainer | null;
  explainer_vi: PaperExplainer | null;
  /** Published AI;DR stories that link or name the paper, newest first. */
  related_news: PaperStory[];
  /** Model releases whose Hugging Face tags cite the paper. */
  models: PaperModel[];
}

export interface PaperStory {
  /** The story; its page is /{id.slice(0, 8)}. */
  id: string;
  title: string;
  title_vi: string | null;
  published_at: number;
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
  related_news: PaperStory[];
  models: PaperModel[];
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

function flat(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text && text.length <= max ? text : null;
}

/** Digit runs, so "3.5", "3,5", "10,000" and "10.000" all compare by their
 *  digits whatever separator a language writes. */
function digitRuns(text: string): string[] {
  return text.match(/\d+/g) ?? [];
}

/** Numbers in `text` that the source never states. The explainer may only
 *  repeat numbers from the paper's own title and abstract. */
export function unsourcedNumbers(source: string, text: string): string[] {
  const known = new Set(digitRuns(source));
  return [...new Set(digitRuns(text).filter((n) => !known.has(n)))];
}

/** English words the Vietnamese explainer must write in Vietnamese ("tóm tắt"). */
const ENGLISH_LEFT_RE = /\babstract\b/i;

/**
 * A model answer as a `PaperExplainer`, or the reason it is rejected:
 * a missing or over-long field, the wrong number of steps, a number the
 * source does not state, or Vietnamese copy without Vietnamese diacritics.
 */
export function parsePaperExplainer(
  raw: unknown,
  lang: Lang,
  source: string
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
  const left = lang === "vi" ? ENGLISH_LEFT_RE.exec(all)?.[0] : undefined;
  if (left) {
    return { ok: false, reason: `English word left: ${left.toLowerCase()}` };
  }
  const figure = checkFigure(r.figure, lang, source);
  if (!figure.ok) return { ok: true, explainer, figureRejected: figure.reason };
  return { ok: true, explainer: { ...explainer, figure: figure.figure } };
}

/** A figure that fails its checks is dropped; the explainer it came with stays. */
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

/** A stored explainer column back to its shape; null when absent or not
 *  the shape (the step validated it on write). A stored figure that no
 *  longer parses is left out, the explainer stays. */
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
  } catch {
    // fall through
  }
  return null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isPaperDate(value: string): boolean {
  return DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/** First pick. Earlier dates are not pages. */
export const PAPER_FIRST_DATE = "2026-12-11";

/** The pick for date D reads papers published in the UTC day before D:
 *  that is one Hugging Face Daily Papers list (dated D-1) with a full day of
 *  upvotes, and one arXiv announcement. It is built from 07:30 ICT on D
 *  (00:30 UTC), when the window has closed and one ingest run has seen it. */
export const PAPER_BUILD_DELAY_MS = 30 * 60 * 1000;

export function paperWindow(date: string): { fromSec: number; toSec: number } {
  const toSec = Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000);
  return { fromSec: toSec - 86_400, toSec };
}

/** The UTC date before `date`: the Hugging Face list the pick reads. */
export function paperListDate(date: string): string {
  return new Date(paperWindow(date).fromSec * 1000).toISOString().slice(0, 10);
}

/** The newest date whose window has closed and been ingested. */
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

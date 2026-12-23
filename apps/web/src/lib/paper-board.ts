/**
 * The /papers "Visual first" board (plans/paper-analyzer-2026-12/DESIGN.md
 * §9 and §10, direction B): one card per ranked paper, led by a figure from
 * its deck, with the source, lineage, concept and trend views derived here as
 * pure functions. A deck exists per language and never falls back to the
 * other one.
 */

import type { PaperOfDay } from "./paper";
import type { Deck, TermId, Visual } from "./paper-deck";
import type { Finding } from "./paper-finding";
import type { SourceKind } from "./paper-source";

/** One stored day of the trend ranking (table paper_trend_days). */
export interface TrendPoint {
  day: string;
  score: number;
  rank: number;
}

/** A technique the paper builds on, dated by the year of its origin paper. */
export interface LineageMethod {
  name: string;
  year: number;
}

/** What the dossier (paper_sources) holds for one paper, cut to what /papers draws. */
export interface PaperFacts {
  /** Kinds read with a 2xx answer. */
  found: SourceKind[];
  /** True once the dossier sweep ran, so a missing kind was looked for. */
  swept: boolean;
  org: string | null;
  githubRepo: string | null;
  githubStars: number;
  modelRepos: string[];
  methodCount: number;
  taskCount: number;
  lineage: LineageMethod[];
  xHandle: string | null;
}

/** Lead figures of one paper, one per language, never borrowed across languages. */
export interface LeadFigures {
  en: Visual | null;
  vi: Visual | null;
}

/** The list projection of one paper for the board, in one language. */
export interface PaperCard {
  paper_id: string;
  title: string;
  authors: string[];
  listed_on: string;
  upvotes: number;
  paper_url: string;
  /** Rank on the newest stored trend day, null when the paper is not on it. */
  rank: number | null;
  /** Oldest first, at most the last 14 stored days. */
  trend: TrendPoint[];
  /** The deck in the page's language, or null. Its lead figure is leadFigure(deck). */
  deck: Deck | null;
  /** The picture of the main finding, in the page's language. */
  finding: Finding | null;
  /** A deck exists in the other language only. */
  deck_elsewhere: boolean;
  /** The proxy path of the paper's picture (see paperThumbPath), or null when it has none. */
  thumbnail_url: string | null;
  facts: PaperFacts | null;
  stories: number;
  models: number;
}

/** One dot of the attention against adoption quadrant. */
export interface QuadrantPoint {
  paper_id: string;
  title: string;
  upvotes: number;
  stars: number;
}

export interface PaperBoard {
  pick: PaperOfDay | null;
  /** Earlier picks, newest first. */
  earlier: PaperOfDay[];
  pickCard: PaperCard | null;
  cards: PaperCard[];
  quadrant: QuadrantPoint[];
}

/** The results chart when the deck has one, else slide 1's diagram. */
export function leadFigure(deck: Deck | null): Visual | null {
  const index = leadSlideIndex(deck);
  return deck && index !== null ? deck.slides[index].visual : null;
}

/** The slide the lead figure comes from, or null for no deck. */
export function leadSlideIndex(deck: Deck | null): number | null {
  if (!deck || deck.slides.length === 0) return null;
  const bars = deck.slides.findIndex((s) => s.visual.kind === "bars");
  return Math.max(bars, 0);
}

/** A sparkline needs 3 stored days; 2 days give a slope; fewer give nothing. */
export type TrendShape =
  | { kind: "spark"; points: TrendPoint[] }
  | { kind: "slope"; from: TrendPoint; to: TrendPoint }
  | { kind: "none" };

export const SPARK_MIN_DAYS = 3;

export function trendShape(points: readonly TrendPoint[]): TrendShape {
  if (points.length >= SPARK_MIN_DAYS)
    return { kind: "spark", points: [...points] };
  if (points.length === 2)
    return { kind: "slope", from: points[0], to: points[1] };
  return { kind: "none" };
}

/** Terms on one slide: every term marked in its lede, idea or takeaway. */
function slideTerms(deck: Deck): Set<TermId>[] {
  return deck.slides.map(
    (s) =>
      new Set<TermId>(
        [...s.lede, ...s.idea, ...s.takeaway.text].flatMap((part) =>
          "term" in part ? [part.term as TermId] : []
        )
      )
  );
}

export interface ConceptEdge {
  a: TermId;
  b: TermId;
  /** Slides that mark both terms. */
  shared: number;
}

/** Pairs of glossary terms marked on the same slide, with how many slides they share. */
export function conceptEdges(deck: Deck): ConceptEdge[] {
  const slides = slideTerms(deck);
  const ids = deck.glossary.map((g) => g.id);
  const out: ConceptEdge[] = [];
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const shared = slides.filter(
        (s) => s.has(ids[i]) && s.has(ids[j])
      ).length;
      if (shared > 0) out.push({ a: ids[i], b: ids[j], shared });
    }
  return out;
}

/** The year an arXiv id was announced ("2612.07395" is 2026), or null for other ids. */
export function arxivYear(id: string | null): number | null {
  const m = id?.match(/^(\d{2})(\d{2})\.\d{4,5}$/);
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return 2000 + Number(m[1]);
}

/** Methods grouped by year, oldest first. */
export function lineageByYear(
  methods: readonly LineageMethod[]
): { year: number; names: string[] }[] {
  const years = new Map<number, string[]>();
  for (const m of methods) {
    const list = years.get(m.year) ?? [];
    if (!list.includes(m.name)) list.push(m.name);
    years.set(m.year, list);
  }
  return [...years.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, names]) => ({ year, names }));
}

/** The one number a results chart leads with: the best highlighted bar against the best other bar. */
export interface NumberHighlight {
  label: string;
  value: number;
  base: { label: string; value: number };
  unit: string;
  max: number;
}

export function numberHighlight(visual: Visual | null): NumberHighlight | null {
  if (visual?.kind !== "bars") return null;
  const best = (bars: typeof visual.bars) =>
    bars.reduce<(typeof bars)[number] | null>(
      (top, b) => (top === null || b.value > top.value ? b : top),
      null
    );
  const hi = best(visual.bars.filter((b) => b.highlight));
  const base = best(visual.bars.filter((b) => !b.highlight));
  if (!hi || !base || hi.value <= base.value) return null;
  const bench = (label: string) => label.split(", ").at(-1);
  if (
    hi.label.includes(", ") &&
    base.label.includes(", ") &&
    bench(hi.label) !== bench(base.label)
  )
    return null;
  return {
    label: hi.label,
    value: hi.value,
    base: { label: base.label, value: base.value },
    unit: visual.unit,
    max: visual.max,
  };
}

/** Medians split the quadrant; the lower middle for an even count. */
export function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s[Math.floor((s.length - 1) / 2)];
}

/** The quadrant needs enough papers with both numbers to say anything. */
export const QUADRANT_MIN_POINTS = 8;

/**
 * A paper explained as a deck of 5 to 7 slides plus a glossary
 * (plans/paper-analyzer-2026-12/DESIGN.md §3 and §8). The model writes plain
 * strings and, per term, the phrases that mark it; \`parseDeck\` checks the
 * shape, caps, visual limits, variety, terms and numbers, then marks the
 * terms itself so clients never parse markup.
 */
import { looksVietnamese } from "./display-title";
import type { SourceKind } from "./paper-source";
import type { Lang } from "./types";

export type TermId = string & { readonly __brand: "TermId" };

/** The kinds of `PaperSource` (src/lib/paper-source.ts). */
export type { SourceKind };

export type RichText = ({ text: string } | { text: string; term: TermId })[];

export type Tone = "plain" | "accent" | "good" | "bad";

export type Visual = { caption?: string } & (
  | { kind: "compare"; left: Side; right: Side }
  | { kind: "flow"; stages: FlowNode[][] }
  | { kind: "rows"; rows: Row[]; footer?: { text: string; tone: Tone } }
  | { kind: "bars"; unit: string; max: number; bars: Bar[] }
  | {
      kind: "grid";
      cols: number;
      cells: CellState[];
      legend: { state: CellState; label: string }[];
    }
);
export type VisualKind = Visual["kind"];
export interface Side {
  label: string;
  text: string;
  big?: string;
  tone: Tone;
}
export interface FlowNode {
  label: string;
  detail?: string;
  tone?: Tone;
}
export interface Row {
  tag: string;
  text: string;
  tone: Tone;
}
export interface Bar {
  label: string;
  value: number;
  note?: string;
  highlight?: boolean;
}
export type CellState = "on" | "off" | "hot";

export const SLIDE_SECTIONS = [
  "big-picture",
  "problem",
  "method",
  "trick",
  "result",
  "limits",
  "use",
] as const;
export type SlideSection = (typeof SLIDE_SECTIONS)[number];

export interface Slide {
  section: SlideSection;
  kicker: string;
  title: string;
  lede: RichText;
  visual: Visual;
  idea: RichText;
  takeaway: { kind: "use" | "matters"; text: RichText };
}

export interface GlossaryTerm {
  id: TermId;
  term: string;
  short: string;
  inPaper: string;
  visual: Visual | null;
  /** 1-based slide where the term is first marked. */
  slide: number;
}

export interface Deck {
  version: 1;
  lang: Lang;
  slides: Slide[];
  glossary: GlossaryTerm[];
  groundedOn: SourceKind[];
}

/** The text a deck was written from. Every number on a slide must appear in it. */
export interface DeckEvidence {
  text: string;
  groundedOn: SourceKind[];
}

export type DeckParse =
  { ok: true; deck: Deck } | { ok: false; reasons: string[] };

/** English caps of DESIGN.md §8. Visual caps below them are this unit's choice. */
export const DECK_CAPS = {
  kicker: 24,
  title: 36,
  lede: 200,
  idea: 110,
  takeaway: 120,
  caption: 110,
  short: 140,
  inPaper: 110,
  term: 40,
  label: 40,
  detail: 90,
  sideText: 110,
  big: 20,
  tag: 24,
  rowText: 110,
  barLabel: 32,
  note: 40,
  unit: 12,
  legend: 60,
} as const;
export const VI_CAP_SCALE = 1.15;
export const DECK_SLIDES = { min: 5, max: 7 } as const;
export const DECK_TERMS = { min: 6, max: 12 } as const;

const TONES: ReadonlySet<string> = new Set(["plain", "accent", "good", "bad"]);
const CELLS: ReadonlySet<string> = new Set(["on", "off", "hot"]);
const TERM_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type Caps = Record<keyof typeof DECK_CAPS, number>;

function capsFor(lang: Lang): Caps {
  const scale = lang === "vi" ? VI_CAP_SCALE : 1;
  return Object.fromEntries(
    Object.entries(DECK_CAPS).map(([k, v]) => [k, Math.round(v * scale)])
  ) as Caps;
}

function obj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Reads fields, collecting every problem instead of stopping at the first. */
class Reader {
  readonly reasons: string[] = [];
  constructor(readonly caps: Caps) {}

  fail(reason: string): null {
    this.reasons.push(reason);
    return null;
  }

  str(value: unknown, cap: keyof Caps, where: string): string | null {
    if (typeof value !== "string") return this.fail(`${where} missing`);
    const text = value.replace(/\s+/g, " ").trim();
    if (!text) return this.fail(`${where} empty`);
    if (text.length > this.caps[cap])
      return this.fail(
        `${where} is ${text.length} chars, cap ${this.caps[cap]}: cut at least ${text.length - this.caps[cap]} chars from "${text}"`
      );
    return text;
  }

  optStr(value: unknown, cap: keyof Caps, where: string): string | undefined {
    if (value === undefined || value === null || value === "") return undefined;
    return this.str(value, cap, where) ?? undefined;
  }

  tone(value: unknown, where: string): Tone | null {
    if (value === undefined) return this.fail(`${where} tone missing`);
    return typeof value === "string" && TONES.has(value)
      ? (value as Tone)
      : this.fail(`${where} tone must be plain, accent, good or bad`);
  }

  optTone(value: unknown, where: string): Tone | undefined {
    if (value === undefined || value === null) return undefined;
    return this.tone(value, where) ?? undefined;
  }

  list(
    value: unknown,
    min: number,
    max: number,
    where: string
  ): unknown[] | null {
    if (!Array.isArray(value)) return this.fail(`${where} must be a list`);
    if (value.length < min || value.length > max)
      return this.fail(
        `${where} has ${value.length} items, needs ${min} to ${max}`
      );
    return value;
  }
}

function readVisual(raw: unknown, r: Reader, where: string): Visual | null {
  const v = obj(raw);
  if (!v) return r.fail(`${where} missing`);
  const before = r.reasons.length;
  const caption = r.optStr(v.caption, "caption", `${where} caption`);
  const ok = () => r.reasons.length === before;
  const withCaption = <T extends object>(x: T) =>
    caption === undefined ? x : { ...x, caption };
  switch (v.kind) {
    case "compare": {
      const side = (s: unknown, name: string): Side | null => {
        const o = obj(s);
        if (!o) return r.fail(`${where} ${name} missing`);
        const label = r.str(o.label, "label", `${where} ${name} label`);
        const text = r.str(o.text, "sideText", `${where} ${name} text`);
        const big = r.optStr(o.big, "big", `${where} ${name} big`);
        const tone = r.tone(o.tone, `${where} ${name}`);
        if (label === null || text === null || tone === null) return null;
        return big === undefined
          ? { label, text, tone }
          : { label, text, big, tone };
      };
      const left = side(v.left, "left");
      const right = side(v.right, "right");
      return left && right && ok()
        ? withCaption({ kind: "compare" as const, left, right })
        : null;
    }
    case "flow": {
      const stages = r.list(v.stages, 2, 5, `${where} flow stages`);
      if (!stages) return null;
      const out: FlowNode[][] = [];
      stages.forEach((stage, i) => {
        const nodes = r.list(stage, 1, 5, `${where} flow stage ${i + 1}`);
        if (!nodes) return;
        out.push(
          nodes.flatMap((n, j) => {
            const o = obj(n);
            const at = `${where} flow node ${i + 1}.${j + 1}`;
            if (!o) return r.fail(`${at} missing`) ?? [];
            const label = r.str(o.label, "label", `${at} label`);
            const detail = r.optStr(o.detail, "detail", `${at} detail`);
            const tone = r.optTone(o.tone, at);
            if (label === null) return [];
            const node: FlowNode = { label };
            if (detail !== undefined) node.detail = detail;
            if (tone !== undefined) node.tone = tone;
            return [node];
          })
        );
      });
      const total = out.reduce((n, s) => n + s.length, 0);
      if (total > 12) r.fail(`${where} flow has ${total} nodes, max 12`);
      return ok() ? withCaption({ kind: "flow" as const, stages: out }) : null;
    }
    case "rows": {
      const rows = r.list(v.rows, 2, 5, `${where} rows`);
      if (!rows) return null;
      const out = rows.flatMap((row, i) => {
        const o = obj(row);
        const at = `${where} row ${i + 1}`;
        if (!o) return r.fail(`${at} missing`) ?? [];
        const tag = r.str(o.tag, "tag", `${at} tag`);
        const text = r.str(o.text, "rowText", `${at} text`);
        const tone = r.tone(o.tone, at);
        return tag !== null && text !== null && tone !== null
          ? [{ tag, text, tone }]
          : [];
      });
      let footer: { text: string; tone: Tone } | undefined;
      if (v.footer !== undefined && v.footer !== null) {
        const f = obj(v.footer);
        const text = r.str(f?.text, "rowText", `${where} footer text`);
        const tone = r.tone(f?.tone, `${where} footer`);
        if (text !== null && tone !== null) footer = { text, tone };
      }
      if (!ok()) return null;
      return withCaption(
        footer
          ? { kind: "rows" as const, rows: out, footer }
          : { kind: "rows" as const, rows: out }
      );
    }
    case "bars": {
      const unit = typeof v.unit === "string" ? v.unit.trim() : null;
      if (unit === null) r.fail(`${where} bars unit missing`);
      else if (unit.length > r.caps.unit) r.fail(`${where} bars unit too long`);
      const max = v.max;
      const maxOk = typeof max === "number" && Number.isFinite(max) && max > 0;
      if (!maxOk) r.fail(`${where} bars max must be a positive number`);
      const bars = r.list(v.bars, 2, 6, `${where} bars`);
      if (!bars) return null;
      const out = bars.flatMap((bar, i) => {
        const o = obj(bar);
        const at = `${where} bar ${i + 1}`;
        if (!o) return r.fail(`${at} missing`) ?? [];
        const label = r.str(o.label, "barLabel", `${at} label`);
        const note = r.optStr(o.note, "note", `${at} note`);
        const value = o.value;
        if (typeof value !== "number" || !Number.isFinite(value))
          return r.fail(`${at} value must be a number`) ?? [];
        if (maxOk && (value < 0 || value > (max as number)))
          return r.fail(`${at} value ${value} is outside 0 to ${max}`) ?? [];
        if (label === null) return [];
        const b: Bar = { label, value };
        if (note !== undefined) b.note = note;
        if (o.highlight === true) b.highlight = true;
        return [b];
      });
      return ok() && unit !== null
        ? withCaption({
            kind: "bars" as const,
            unit,
            max: max as number,
            bars: out,
          })
        : null;
    }
    case "grid": {
      const cols = v.cols;
      if (
        typeof cols !== "number" ||
        !Number.isInteger(cols) ||
        cols < 1 ||
        cols > 16
      )
        return r.fail(`${where} grid cols must be a whole number from 1 to 16`);
      const cells = r.list(v.cells, cols, 64, `${where} grid cells`);
      if (!cells) return null;
      if (cells.some((c) => typeof c !== "string" || !CELLS.has(c)))
        return r.fail(`${where} grid cells must be on, off or hot`);
      if (cells.length % cols !== 0)
        r.fail(
          `${where} grid has ${cells.length} cells, not whole rows of ${cols}`
        );
      const legend = r.list(v.legend, 1, 3, `${where} grid legend`);
      if (!legend) return null;
      const out = legend.flatMap((l, i) => {
        const o = obj(l);
        const at = `${where} legend ${i + 1}`;
        if (!o || typeof o.state !== "string" || !CELLS.has(o.state))
          return r.fail(`${at} state must be on, off or hot`) ?? [];
        const label = r.str(o.label, "legend", `${at} label`);
        return label === null ? [] : [{ state: o.state as CellState, label }];
      });
      const named = new Set(out.map((l) => l.state));
      const unnamed = [...new Set(cells as CellState[])].filter(
        (c) => !named.has(c)
      );
      if (unnamed.length)
        r.fail(`${where} grid uses ${unnamed.join(", ")} with no legend entry`);
      return ok()
        ? withCaption({
            kind: "grid" as const,
            cols,
            cells: cells as CellState[],
            legend: out,
          })
        : null;
    }
    default:
      return r.fail(`${where} kind must be compare, flow, rows, bars or grid`);
  }
}

interface DraftTerm {
  id: TermId;
  term: string;
  short: string;
  inPaper: string;
  visual: Visual | null;
  marks: string[];
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The first match of each term in one field, as RichText. Overlaps keep the earlier term. */
export function markTerms(
  text: string,
  terms: readonly { id: TermId; marks: readonly string[] }[]
): RichText {
  const hits: { start: number; end: number; term: TermId }[] = [];
  for (const t of terms) {
    let best: { start: number; end: number } | null = null;
    for (const mark of t.marks) {
      const m = new RegExp(
        `(?<![\\p{L}\\p{N}])${escapeRegex(mark)}(?![\\p{L}\\p{N}])`,
        "iu"
      ).exec(text);
      if (!m) continue;
      const end = m.index + m[0].length;
      if (
        !best ||
        m.index < best.start ||
        (m.index === best.start && end > best.end)
      )
        best = { start: m.index, end };
    }
    if (best) hits.push({ ...best, term: t.id });
  }
  hits.sort((a, b) => a.start - b.start);
  const out: RichText = [];
  let at = 0;
  for (const h of hits) {
    if (h.start < at) continue;
    if (h.start > at) out.push({ text: text.slice(at, h.start) });
    out.push({ text: text.slice(h.start, h.end), term: h.term });
    at = h.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

function termOf(part: RichText[number]): TermId[] {
  return "term" in part ? [part.term] : [];
}

export function richPlain(rich: RichText): string {
  return rich.map((p) => p.text).join("");
}

function readGlossary(raw: unknown, r: Reader): DraftTerm[] {
  const list = r.list(raw, DECK_TERMS.min, DECK_TERMS.max, "glossary");
  if (!list) return [];
  const seen = new Set<string>();
  return list.flatMap((item, i) => {
    const o = obj(item);
    const at = `term ${i + 1}`;
    if (!o) return r.fail(`${at} missing`) ?? [];
    const id = typeof o.id === "string" ? o.id : "";
    if (!TERM_ID_RE.test(id))
      return r.fail(`${at} id must be kebab case`) ?? [];
    if (seen.has(id)) return r.fail(`${at} id ${id} repeats`) ?? [];
    seen.add(id);
    const term = r.str(o.term, "term", `${at} term`);
    const short = r.str(o.short, "short", `${at} short`);
    const inPaper = r.str(o.inPaper, "inPaper", `${at} inPaper`);
    const visual =
      o.visual === null || o.visual === undefined
        ? null
        : readVisual(o.visual, r, `${at} visual`);
    const marks = Array.isArray(o.marks)
      ? o.marks
          .filter((m): m is string => typeof m === "string" && m.trim() !== "")
          .map((m) => m.trim())
      : [];
    if (
      term !== null &&
      !marks.some((m) => m.toLowerCase() === term.toLowerCase())
    )
      marks.unshift(term);
    if (term === null || short === null || inPaper === null) return [];
    if (o.visual && !visual) return [];
    return [{ id: id as TermId, term, short, inPaper, visual, marks }];
  });
}

function readSlides(raw: unknown, r: Reader, terms: DraftTerm[]): Slide[] {
  const list = r.list(raw, DECK_SLIDES.min, DECK_SLIDES.max, "slides");
  if (!list) return [];
  const slides = list.flatMap((item, i): Slide[] => {
    const o = obj(item);
    const at = `slide ${i + 1}`;
    if (!o) return r.fail(`${at} missing`) ?? [];
    const section = SLIDE_SECTIONS.find((s) => s === o.section);
    if (!section)
      r.fail(`${at} section must be one of ${SLIDE_SECTIONS.join(", ")}`);
    const visual = readVisual(o.visual, r, `${at} visual`);
    const kicker = r.str(o.kicker, "kicker", `${at} kicker`);
    const title = r.str(o.title, "title", `${at} title`);
    const lede = r.str(o.lede, "lede", `${at} lede`);
    const idea = r.str(o.idea, "idea", `${at} idea`);
    const t = obj(o.takeaway);
    const kind = t?.kind === "use" || t?.kind === "matters" ? t.kind : null;
    if (!kind) r.fail(`${at} takeaway kind must be use or matters`);
    const take = r.str(t?.text, "takeaway", `${at} takeaway text`);
    if (
      !section ||
      !visual ||
      !kicker ||
      !title ||
      !lede ||
      !idea ||
      !kind ||
      !take
    )
      return [];
    return [
      {
        section,
        kicker,
        title,
        lede: markTerms(lede, terms),
        visual,
        idea: markTerms(idea, terms),
        takeaway: { kind, text: markTerms(take, terms) },
      },
    ];
  });
  if (slides.length !== list.length) return slides;
  if (slides[0]?.section !== "big-picture")
    r.fail("the first slide must be big-picture");
  const order = slides.map((s) => SLIDE_SECTIONS.indexOf(s.section));
  if (order.some((n, i) => i > 0 && n <= order[i - 1]))
    r.fail(`sections must follow ${SLIDE_SECTIONS.join(", ")} with none twice`);
  const counts = new Map<VisualKind, number>();
  for (const s of slides)
    counts.set(s.visual.kind, (counts.get(s.visual.kind) ?? 0) + 1);
  if (counts.size < 3)
    r.fail(`slides use ${counts.size} visual kinds, need at least 3`);
  for (const [kind, n] of counts)
    if (n > 3) r.fail(`${kind} is used ${n} times, max 3`);
  return slides;
}

function visualStrings(v: Visual): string[] {
  const out = v.caption ? [v.caption] : [];
  switch (v.kind) {
    case "compare":
      for (const s of [v.left, v.right]) out.push(s.label, s.text, s.big ?? "");
      break;
    case "flow":
      for (const n of v.stages.flat()) out.push(n.label, n.detail ?? "");
      break;
    case "rows":
      for (const row of v.rows) out.push(row.tag, row.text);
      if (v.footer) out.push(v.footer.text);
      break;
    case "bars":
      out.push(v.unit);
      for (const b of v.bars) out.push(b.label, b.note ?? "", String(b.value));
      break;
    case "grid":
      for (const l of v.legend) out.push(l.label);
      break;
  }
  return out.filter(Boolean);
}

/** Every string a reader sees, with where it sits. Bar values count; \`max\`, \`cols\` and \`slide\` are layout, not claims. */
export function deckTexts(
  deck: Pick<Deck, "slides" | "glossary">
): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  deck.slides.forEach((s, i) => {
    const at = `slide ${i + 1}`;
    out.push(
      { where: `${at} kicker`, text: s.kicker },
      { where: `${at} title`, text: s.title },
      { where: `${at} lede`, text: richPlain(s.lede) },
      { where: `${at} idea`, text: richPlain(s.idea) },
      { where: `${at} takeaway`, text: richPlain(s.takeaway.text) },
      ...visualStrings(s.visual).map((text) => ({
        where: `${at} visual`,
        text,
      }))
    );
  });
  deck.glossary.forEach((g) => {
    const at = `term ${g.id}`;
    out.push(
      { where: at, text: g.term },
      { where: `${at} short`, text: g.short },
      { where: `${at} inPaper`, text: g.inPaper },
      ...(g.visual ? visualStrings(g.visual) : []).map((text) => ({
        where: `${at} visual`,
        text,
      }))
    );
  });
  return out;
}

const NUMBER_RE =
  /\d+(?:[.,]\d+)*(?:\s?(k|K|M|B|bn|thousand|million|billion|trillion|nghìn|ngàn|triệu|tỷ|tỉ)(?![\p{L}]))?/gu;
const SCALE: Record<string, number> = {
  k: 1e3,
  K: 1e3,
  thousand: 1e3,
  nghìn: 1e3,
  ngàn: 1e3,
  M: 1e6,
  million: 1e6,
  triệu: 1e6,
  B: 1e9,
  bn: 1e9,
  billion: 1e9,
  tỷ: 1e9,
  tỉ: 1e9,
  trillion: 1e12,
};

/** Reads one numeric token; Vietnamese uses "," for decimals and "." for thousands. */
function readNumber(token: string, lang: Lang): number {
  const thousands =
    lang === "vi" ? /^\d{1,3}(?:\.\d{3})+$/ : /^\d{1,3}(?:,\d{3})+$/;
  if (thousands.test(token)) return Number(token.replace(/[.,]/g, ""));
  const decimal =
    lang === "vi"
      ? token.replace(/\./g, "").replace(",", ".")
      : token.replace(/,/g, "");
  if (lang === "vi" && !token.includes(",")) return Number(token);
  return Number(decimal);
}

/**
 * The numeric values a text states: each number bare, and scaled when a
 * magnitude word follows ("100k" is 100 and 100000). A run of zeros alone is
 * no claim.
 */
export function numberValues(
  text: string,
  lang: Lang
): { token: string; values: number[] }[] {
  const out: { token: string; values: number[] }[] = [];
  for (const m of text.matchAll(NUMBER_RE)) {
    const raw = m[0];
    const digits = raw.replace(/\s?[^\d.,].*$/u, "").replace(/[.,]$/, "");
    if (!digits || /^0+$/.test(digits.replace(/[.,]/g, ""))) continue;
    const bare = readNumber(digits, lang);
    if (!Number.isFinite(bare)) continue;
    const values = [bare];
    if (m[1]) values.push(Math.round(bare * SCALE[m[1]]));
    out.push({ token: raw.trim(), values });
  }
  return out;
}

export interface NumberClaim {
  where: string;
  text: string;
  numbers: string[];
}

/**
 * Deck strings whose numbers appear nowhere in the evidence. The evidence is
 * English (sources are read in English); a number is traced when any of its
 * values, bare or scaled, is one the evidence states.
 */
export function untracedNumbers(
  deck: Pick<Deck, "slides" | "glossary">,
  lang: Lang,
  evidence: string
): NumberClaim[] {
  const known = new Set(numberValues(evidence, "en").flatMap((n) => n.values));
  return deckTexts(deck).flatMap(({ where, text }) => {
    const numbers = numberValues(text, lang)
      .filter((n) => !n.values.some((v) => known.has(v)))
      .map((n) => n.token);
    return numbers.length ? [{ where, text, numbers }] : [];
  });
}

function visualShape(v: Visual | null): string {
  if (!v) return "none";
  switch (v.kind) {
    case "compare":
      return "compare";
    case "flow":
      return `flow:${v.stages.map((s) => s.length).join(",")}`;
    case "rows":
      return `rows:${v.rows.length}${v.footer ? "+f" : ""}`;
    case "bars":
      return `bars:${v.bars.map((b) => b.value).join(",")}/${v.max}`;
    case "grid":
      return `grid:${v.cols}:${v.cells.join("")}:${v.legend.map((l) => l.state).join(",")}`;
  }
}

/** Where a Vietnamese deck departs from the English one it rewrites. */
export function skeletonIssues(en: Deck, vi: Deck): string[] {
  const out: string[] = [];
  if (en.slides.length !== vi.slides.length)
    return [
      `Vietnamese has ${vi.slides.length} slides, English ${en.slides.length}`,
    ];
  en.slides.forEach((s, i) => {
    const v = vi.slides[i];
    if (s.section !== v.section) out.push(`slide ${i + 1} section differs`);
    if (s.takeaway.kind !== v.takeaway.kind)
      out.push(`slide ${i + 1} takeaway kind differs`);
    if (visualShape(s.visual) !== visualShape(v.visual))
      out.push(`slide ${i + 1} visual differs from English`);
  });
  const ids = (d: Deck) => d.glossary.map((g) => g.id).join(",");
  if (ids(en) !== ids(vi)) out.push("glossary ids differ from English");
  else
    en.glossary.forEach((g, i) => {
      if (visualShape(g.visual) !== visualShape(vi.glossary[i].visual))
        out.push(`term ${g.id} visual differs from English`);
    });
  return out;
}

/**
 * Unmarked terms on a deck that failed earlier checks, read from the raw
 * slide text. Without them a deck rejected for one long field came back with
 * the field fixed and a term still unmarked (2026-12-14: 11463, 04464).
 */
function hiddenMarks(
  root: Record<string, unknown>,
  terms: DraftTerm[],
  lang: Lang
): string[] {
  const texts = (Array.isArray(root.slides) ? root.slides : []).flatMap((s) => {
    const o = obj(s);
    return [o?.lede, o?.idea, obj(o?.takeaway)?.text].filter(
      (t): t is string => typeof t === "string"
    );
  });
  const unmarked = terms.filter(
    (t) => !texts.some((x) => markTerms(x, [t]).some((p) => "term" in p))
  );
  if (lang === "en" && terms.length - unmarked.length >= DECK_TERMS.min)
    return [];
  return unmarked.map(unmarkedReason);
}

function unmarkedReason(t: DraftTerm): string {
  return `term ${t.id}: none of its marks (${t.marks.map((m) => `"${m}"`).join(", ")}) appears word for word in a lede, idea or takeaway`;
}

/**
 * Checks a model's deck and returns it with terms marked, or every reason it
 * fails. Vietnamese also needs the accepted English deck: same skeleton, and
 * each lede and idea in Vietnamese.
 */
export function parseDeck(
  raw: unknown,
  lang: "en",
  evidence: DeckEvidence
): DeckParse;
export function parseDeck(
  raw: unknown,
  lang: "vi",
  evidence: DeckEvidence,
  en: Deck
): DeckParse;
export function parseDeck(
  raw: unknown,
  lang: Lang,
  evidence: DeckEvidence,
  en?: Deck
): DeckParse {
  const root = obj(raw);
  if (!root) return { ok: false, reasons: ["not a JSON object"] };
  const r = new Reader(capsFor(lang));
  const terms = readGlossary(root.glossary, r);
  const slides = readSlides(root.slides, r, terms);
  if (r.reasons.length)
    return {
      ok: false,
      reasons: [...r.reasons, ...hiddenMarks(root, terms, lang)],
    };

  const firstSlide = new Map<TermId, number>();
  slides.forEach((s, i) => {
    for (const part of [...s.lede, ...s.idea, ...s.takeaway.text])
      for (const term of termOf(part))
        if (!firstSlide.has(term)) firstSlide.set(term, i + 1);
  });
  // An English term no slide marks is dropped while the glossary keeps its minimum: a flash card that opens from nowhere is the only harm, and it was the commonest reject (2026-12-14). Vietnamese keeps the English glossary, so it is rejected there.
  const unmarked = terms.filter((t) => !firstSlide.has(t.id));
  const dropUnmarked =
    lang === "en" && terms.length - unmarked.length >= DECK_TERMS.min;
  const kept = dropUnmarked ? terms.filter((t) => firstSlide.has(t.id)) : terms;
  const glossary: GlossaryTerm[] = kept.map((t) => ({
    id: t.id,
    term: t.term,
    short: t.short,
    inPaper: t.inPaper,
    visual: t.visual,
    slide: firstSlide.get(t.id) ?? 0,
  }));
  const reasons: string[] = [];
  if (!dropUnmarked) for (const t of unmarked) reasons.push(unmarkedReason(t));
  const deck: Deck = {
    version: 1,
    lang,
    slides,
    glossary,
    groundedOn: evidence.groundedOn,
  };
  for (const claim of untracedNumbers(deck, lang, evidence.text))
    reasons.push(
      `${claim.where} states ${claim.numbers.join(", ")}, which the sources do not`
    );
  if (lang === "vi") {
    if (!en) reasons.push("a Vietnamese deck needs the English deck");
    else reasons.push(...skeletonIssues(en, deck));
    slides.forEach((s, i) => {
      for (const [name, text] of [
        ["lede", s.lede],
        ["idea", s.idea],
      ] as const)
        if (!looksVietnamese(richPlain(text)))
          reasons.push(`slide ${i + 1} ${name} is not Vietnamese`);
    });
  }
  return reasons.length ? { ok: false, reasons } : { ok: true, deck };
}

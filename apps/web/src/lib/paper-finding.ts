/**
 * The picture of a paper's main finding (ALGORITHM.md §10e "Paper finding").
 * The model picks the finding and quotes its numbers; code checks the quotes;
 * the web (`FindingFigure.tsx`) and iOS draw the same JSON. One per language,
 * with the same numbers.
 */
import type { Lang } from "./types";

export interface FindingAxis {
  label: string;
  unit: string;
}

export interface FindingPoint {
  label: string;
  x: number;
  y: number;
  /** The one item the title is about. */
  main?: boolean;
}

export interface FindingSeries {
  label: string;
  values: number[];
  main?: boolean;
}

export interface FindingBar {
  label: string;
  value: number;
  main?: boolean;
}

export type Finding = { title: string; caption: string } & (
  | { kind: "scatter"; x: FindingAxis; y: FindingAxis; points: FindingPoint[] }
  | {
      kind: "lines";
      x: { label: string; ticks: string[] };
      y: FindingAxis;
      series: FindingSeries[];
    }
  | {
      kind: "dots";
      total: number;
      filled: number;
      /** What one filled dot means. */
      says: string;
      split: { label: string; unit: string; bars: FindingBar[] } | null;
    }
  | { kind: "bars"; y: FindingAxis; bars: FindingBar[] }
);
export type FindingKind = Finding["kind"];

/** Both languages, as stored on the paper's English deck row. */
export type Findings = Record<Lang, Finding>;

const KINDS: ReadonlySet<string> = new Set([
  "scatter",
  "lines",
  "dots",
  "bars",
]);

/** A stored finding, or null. The writer checked it, so this guards the shape only. */
export function readFinding(raw: string | null | undefined): Finding | null {
  if (!raw) return null;
  try {
    const f = JSON.parse(raw) as Partial<Finding> | null;
    return f && typeof f.title === "string" && KINDS.has(f.kind ?? "")
      ? (f as Finding)
      : null;
  } catch {
    return null;
  }
}

/** Round axis steps that cover lo to hi, 3 to 6 of them. */
export function niceTicks(lo: number, hi: number): number[] {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const by = step ?? mag * 10;
  const from = Math.floor(lo / by);
  const to = Math.ceil(hi / by);
  return Array.from({ length: to - from + 1 }, (_, i) =>
    Number(((from + i) * by).toPrecision(12))
  );
}

/** Costs that span more than this are drawn on a scale of tens. */
const LOG_RATIO = 30;

export interface Scale {
  log: boolean;
  ticks: number[];
  /** 0 to 1 along the axis. */
  at: (value: number) => number;
}

/** The axis of a chart: powers of ten for a wide range of positive values, else round steps. */
export function findingScale(values: readonly number[], zero: boolean): Scale {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  if (lo > 0 && hi / lo > LOG_RATIO) {
    const a = Math.floor(Math.log10(lo));
    const b = Math.ceil(Math.log10(hi));
    return {
      log: true,
      ticks: Array.from({ length: b - a + 1 }, (_, i) => 10 ** (a + i)),
      at: (v) => (Math.log10(v) - a) / (b - a),
    };
  }
  const pad = (hi - lo) * 0.08;
  const from = zero && lo >= 0 ? 0 : lo >= 0 ? Math.max(0, lo - pad) : lo - pad;
  const ticks = niceTicks(from, hi + pad);
  const first = ticks[0];
  const last = ticks[ticks.length - 1];
  return { log: false, ticks, at: (v) => (v - first) / (last - first) };
}

export interface LabelSpot {
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
}

/**
 * Where each point's label goes: right, left, above or below its dot, the
 * first spot that stays inside the plot and off every dot and label placed so
 * far. The main point picks first. A label with no free spot is null, and the
 * point keeps its tooltip and the text for screen readers.
 */
export function placeLabels(
  dots: readonly { x: number; y: number; label: string; main?: boolean }[],
  box: { left: number; right: number; top: number; bottom: number },
  charWidth = 6.2,
  height = 13
): (LabelSpot | null)[] {
  type Rect = [number, number, number, number];
  const taken: Rect[] = dots.map((d) => [d.x - 6, d.y - 6, d.x + 6, d.y + 6]);
  const out: (LabelSpot | null)[] = dots.map(() => null);
  const order = dots
    .map((_, i) => i)
    .sort(
      (a, b) => Number(dots[b].main ?? false) - Number(dots[a].main ?? false)
    );
  for (const i of order) {
    const d = dots[i];
    const w = d.label.length * charWidth;
    const half = height / 2;
    const spots: [LabelSpot, Rect][] = [
      [
        { x: d.x + 9, y: d.y + 4, anchor: "start" },
        [d.x + 8, d.y - half, d.x + 9 + w, d.y + half],
      ],
      [
        { x: d.x - 9, y: d.y + 4, anchor: "end" },
        [d.x - 9 - w, d.y - half, d.x - 8, d.y + half],
      ],
      [
        { x: d.x, y: d.y - 10, anchor: "middle" },
        [d.x - w / 2, d.y - 10 - height, d.x + w / 2, d.y - 7],
      ],
      [
        { x: d.x, y: d.y + 19, anchor: "middle" },
        [d.x - w / 2, d.y + 7, d.x + w / 2, d.y + 9 + height],
      ],
    ];
    const free = spots.find(
      ([, r]) =>
        r[0] >= box.left &&
        r[2] <= box.right &&
        r[1] >= box.top &&
        r[3] <= box.bottom &&
        taken.every(
          (t, j) =>
            j === i ||
            r[2] <= t[0] ||
            r[0] >= t[2] ||
            r[3] <= t[1] ||
            r[1] >= t[3]
        )
    );
    if (!free) continue;
    out[i] = free[0];
    taken.push(free[1]);
  }
  return out;
}

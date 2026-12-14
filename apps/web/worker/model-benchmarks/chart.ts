/**
 * The pure parts of the benchmark views: the aligned compare table, ranks,
 * the Pareto frontier and the "most attractive" region. No I/O, so the API,
 * the web charts and the tests all read one definition.
 */
import {
  BENCHMARK_SOURCES,
  BENCHMARKS,
  type BenchmarkDef,
  type BenchmarkScore,
  type BenchmarkSource,
  beats,
} from "./registry.js";

/** Preference when a model has a benchmark from several sources. */
export const SOURCE_ORDER: readonly BenchmarkSource[] = ["epoch", "aa", "card"];

/** Scores in registry order, then source order, so every client lists them alike. */
export function sortScores(
  scores: readonly BenchmarkScore[]
): BenchmarkScore[] {
  const rank = (s: BenchmarkScore) =>
    BENCHMARKS.findIndex((b) => b.id === s.benchmark) * 10 +
    SOURCE_ORDER.indexOf(s.source);
  return [...scores].sort((a, b) => rank(a) - rank(b));
}

export interface ComparisonCell {
  value: number;
  as_of: string;
  url: string | null;
  /** The best value of its row; only set when two or more models have one. */
  best: boolean;
}

export interface ComparisonRow {
  benchmark: string;
  source: BenchmarkSource;
  /** One cell per compared model, in the order asked; null when it has none. */
  cells: (ComparisonCell | null)[];
}

/**
 * One row per benchmark and source that at least one compared model has.
 * Sources are never mixed in a row (a lab's own number and an independent
 * run are not the same measurement), so the best of a row is fair. A tie
 * marks every tied cell.
 */
export function alignScores(
  models: readonly { key: string }[],
  scores: ReadonlyMap<string, readonly BenchmarkScore[]>
): ComparisonRow[] {
  const rows: ComparisonRow[] = [];
  for (const def of BENCHMARKS) {
    for (const source of BENCHMARK_SOURCES) {
      const found = models.map(
        (m) =>
          scores
            .get(m.key)
            ?.find((s) => s.benchmark === def.id && s.source === source) ?? null
      );
      if (!found.some(Boolean)) continue;
      const values = found.flatMap((s) => (s ? [s.value] : []));
      const top = values.reduce((a, b) => (beats(def, b, a) ? b : a));
      rows.push({
        benchmark: def.id,
        source,
        cells: found.map((s) =>
          s
            ? {
                value: s.value,
                as_of: s.as_of,
                url: s.url,
                best: values.length > 1 && s.value === top,
              }
            : null
        ),
      });
    }
  }
  return rows.sort(
    (a, b) =>
      BENCHMARKS.findIndex((d) => d.id === a.benchmark) -
        BENCHMARKS.findIndex((d) => d.id === b.benchmark) ||
      SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source)
  );
}

/** Competition ranks (1, 2, 2, 4) of values already sorted best first. */
export function competitionRanks(values: readonly number[]): number[] {
  return values.map((v) => values.indexOf(v) + 1);
}

/** The best `limit` of `entries` by `def`'s direction, ties by name, with ranks. */
export function rankEntries<T extends { value: number; name: string }>(
  def: BenchmarkDef,
  entries: readonly T[],
  limit: number
): (T & { rank: number })[] {
  const sorted = [...entries].sort(
    (a, b) =>
      (a.value === b.value ? 0 : beats(def, a.value, b.value) ? -1 : 1) ||
      a.name.localeCompare(b.name)
  );
  const ranks = competitionRanks(sorted.map((e) => e.value));
  return sorted.slice(0, limit).map((e, i) => ({ ...e, rank: ranks[i] }));
}

export interface ParetoPoint {
  /** Cost: lower is better. */
  x: number;
  /** Score: higher is better unless `yHigherIsBetter` says otherwise. */
  y: number;
}

/**
 * The non-dominated points, cheapest first. A point is dominated when
 * another costs no more and scores no worse, and is strictly better on one
 * of the two. Points with the same cost and score do not dominate each
 * other, so all of them stay.
 */
export function paretoFrontier<T extends ParetoPoint>(
  points: readonly T[],
  yHigherIsBetter = true
): T[] {
  const sign = yHigherIsBetter ? 1 : -1;
  const sorted = [...points].sort((a, b) => a.x - b.x || sign * (b.y - a.y));
  const frontier: T[] = [];
  let bestY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < sorted.length; ) {
    let end = i;
    while (end < sorted.length && sorted[end].x === sorted[i].x) end++;
    const groupBest = sign * sorted[i].y;
    if (groupBest > bestY) {
      for (let j = i; j < end && sign * sorted[j].y === groupBest; j++)
        frontier.push(sorted[j]);
      bestY = groupBest;
    }
    i = end;
  }
  return frontier;
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The corner of the plot readers want: cost at or under the median and
 *  score at or over the median of the plotted models. Null under 4 points. */
export function attractiveRegion(
  points: readonly ParetoPoint[]
): { x_max: number; y_min: number } | null {
  if (points.length < 4) return null;
  return {
    x_max: median(points.map((p) => p.x)),
    y_min: median(points.map((p) => p.y)),
  };
}

/** Price per 1M tokens blending input and output 3:1, the convention
 *  Artificial Analysis uses. Null unless both are stated. */
export function blendedPrice(
  inPerM: number | null,
  outPerM: number | null
): number | null {
  if (inPerM === null || outPerM === null) return null;
  return Number(((3 * inPerM + outPerM) / 4).toFixed(4));
}

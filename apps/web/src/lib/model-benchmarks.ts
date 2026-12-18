/**
 * Benchmark scores for the Models pages and API: the scores of a page of
 * models, the compare table, one benchmark's leaderboard and the
 * score-versus-cost chart. Everything is read from D1 (`model_benchmarks`);
 * a request never reaches Epoch AI or Artificial Analysis. ALGORITHM.md,
 * "Model releases", "Benchmarks".
 */
import {
  alignScores,
  attractiveRegion,
  blendedPrice,
  type ComparisonRow,
  paretoFrontier,
  rankEntries,
  SOURCE_ORDER,
  sortScores,
} from "../../worker/model-benchmarks/chart.js";
import {
  BENCHMARK_SOURCE_INFO,
  BENCHMARKS,
  type BenchmarkDefinition,
  type BenchmarkScore,
  type BenchmarkSource,
  benchmarkDef,
  benchmarkDefinitions,
} from "../../worker/model-benchmarks/registry.js";
import { labId, modelIdentity } from "../../worker/model-releases/lines.js";
import { LAB_NAMES, modelOrgLogo } from "../../worker/model-releases/logos.js";
import type { DbReader } from "./db";
import { type LabColor, labColors } from "./lab-colors";

/** Most models one compare request takes. */
export const COMPARE_MAX = 4;
export const LEADERBOARD_DEFAULT = 25;
export const LEADERBOARD_MAX = 100;

export interface BenchmarkCatalog {
  benchmark_defs: BenchmarkDefinition[];
  benchmark_sources: typeof BENCHMARK_SOURCE_INFO;
}

export function benchmarkCatalog(): BenchmarkCatalog {
  return {
    benchmark_defs: benchmarkDefinitions(),
    benchmark_sources: BENCHMARK_SOURCE_INFO,
  };
}

interface ScoreRow {
  release_id: string;
  benchmark: string;
  source: BenchmarkSource;
  value: number;
  as_of: string;
  url: string | null;
  cost: number | null;
}

/** Scores of the models with these keys. A separate read, never a join: the
 *  release query already fans out over items and stories. */
export async function loadScores(
  db: DbReader,
  keys: readonly string[]
): Promise<Map<string, BenchmarkScore[]>> {
  const out = new Map<string, BenchmarkScore[]>();
  if (keys.length === 0) return out;
  const { results } = await db
    .prepare(
      "SELECT release_id, benchmark, source, value, as_of, url, cost FROM model_benchmarks WHERE release_id IN (SELECT value FROM json_each(?))"
    )
    .bind(JSON.stringify([...new Set(keys)]))
    .all<ScoreRow>();
  for (const r of results ?? []) {
    const list = out.get(r.release_id) ?? [];
    list.push({
      benchmark: r.benchmark,
      source: r.source,
      value: r.value,
      as_of: r.as_of,
      url: r.url,
      cost: r.cost,
    });
    out.set(r.release_id, list);
  }
  for (const [key, list] of out) out.set(key, sortScores(list));
  return out;
}

/** A model as the charts name it. */
export interface ChartModel {
  key: string;
  name: string;
  org: string;
  /** `labId` of the org: the key of `lab_colors`. */
  lab: string;
  lab_name: string;
  logo: string | null;
}

interface ModelRow {
  key: string;
  name: string;
  org: string;
  avatar_url: string | null;
}

function chartModel(r: ModelRow): ChartModel {
  const lab = labId(r.org);
  return {
    key: r.key,
    name: r.name,
    org: r.org,
    lab,
    lab_name: (LAB_NAMES as Record<string, string>)[lab] ?? r.org,
    logo: modelOrgLogo(r.org, r.avatar_url),
  };
}

/** `ids` as a client sends it: comma separated model keys, at most four, no repeats. */
export function parseCompareIds(raw: string | null): string[] {
  return [
    ...new Set(
      (raw ?? "")
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean)
    ),
  ].slice(0, COMPARE_MAX);
}

export interface ModelComparison extends BenchmarkCatalog {
  models: ChartModel[];
  lab_colors: Record<string, LabColor>;
  /** Rows are benchmarks per source, columns the models in `models` order. */
  rows: ComparisonRow[];
}

export async function getModelComparison(
  db: DbReader,
  keys: readonly string[]
): Promise<ModelComparison> {
  const { results } = keys.length
    ? await db
        .prepare(
          "SELECT r.key, r.name, r.org, o.avatar_url FROM model_releases r LEFT JOIN hf_org_avatars o ON o.org = lower(r.org) WHERE r.key IN (SELECT value FROM json_each(?))"
        )
        .bind(JSON.stringify(keys))
        .all<ModelRow>()
    : { results: [] as ModelRow[] };
  const byKey = new Map((results ?? []).map((r) => [r.key, r]));
  const models = keys.flatMap((k) => {
    const row = byKey.get(k);
    return row ? [chartModel(row)] : [];
  });
  const scores = await loadScores(
    db,
    models.map((m) => m.key)
  );
  return {
    ...benchmarkCatalog(),
    models,
    lab_colors: labColors(models.map((m) => m.lab)),
    rows: alignScores(models, scores),
  };
}

export interface LeaderboardEntry {
  rank: number;
  model: ChartModel;
  value: number;
  as_of: string;
  url: string | null;
}

export interface Leaderboard extends BenchmarkCatalog {
  benchmark: BenchmarkDefinition;
  /** The source the entries come from. */
  source: BenchmarkSource;
  /** Every source with scores for this benchmark, most models first. */
  sources: { source: BenchmarkSource; count: number }[];
  /** Models with a score from `source`; `entries` holds the best of them. */
  total: number;
  lab_colors: Record<string, LabColor>;
  entries: LeaderboardEntry[];
}

interface BoardRow extends ModelRow {
  value: number;
  as_of: string;
  url: string | null;
  cost: number | null;
  price_in_per_m: number | null;
  price_out_per_m: number | null;
}

const BOARD_SQL = `SELECT b.release_id AS key, r.name, r.org, o.avatar_url, b.value, b.as_of, b.url, b.cost,
       r.price_in_per_m, r.price_out_per_m
FROM model_benchmarks b
JOIN model_releases r ON r.key = b.release_id
LEFT JOIN hf_org_avatars o ON o.org = lower(r.org)
WHERE b.benchmark = ? AND b.source = ?`;

async function sourcesOf(
  db: DbReader,
  benchmark: string
): Promise<{ source: BenchmarkSource; count: number }[]> {
  const { results } = await db
    .prepare(
      "SELECT source, count(*) AS count FROM model_benchmarks WHERE benchmark = ? GROUP BY source"
    )
    .bind(benchmark)
    .all<{ source: BenchmarkSource; count: number }>();
  return (results ?? []).sort(
    (a, b) =>
      b.count - a.count ||
      SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source)
  );
}

function pickSource(
  sources: readonly { source: BenchmarkSource }[],
  asked: string | null
): BenchmarkSource | null {
  return (
    sources.find((s) => s.source === asked)?.source ??
    sources[0]?.source ??
    null
  );
}

/** The best models on one benchmark; null for a benchmark not in the registry. */
export async function getLeaderboard(
  db: DbReader,
  opts: { benchmark: string; source?: string | null; limit?: number }
): Promise<Leaderboard | null> {
  const def = benchmarkDef(opts.benchmark);
  if (!def) return null;
  const sources = await sourcesOf(db, def.id);
  const source = pickSource(sources, opts.source ?? null) ?? "epoch";
  const { results } = sources.length
    ? await db.prepare(BOARD_SQL).bind(def.id, source).all<BoardRow>()
    : { results: [] as BoardRow[] };
  const limit = Math.min(
    Math.max(opts.limit ?? LEADERBOARD_DEFAULT, 1),
    LEADERBOARD_MAX
  );
  const rows = results ?? [];
  const ranked = rankEntries(
    def,
    rows.map((r) => ({ ...r, model: chartModel(r) })),
    limit
  );
  return {
    ...benchmarkCatalog(),
    benchmark: benchmarkDefinitions().find(
      (d) => d.id === def.id
    ) as BenchmarkDefinition,
    source,
    sources,
    total: rows.length,
    lab_colors: labColors(ranked.map((e) => e.model.lab)),
    entries: ranked.map((e) => ({
      rank: e.rank,
      model: e.model,
      value: e.value,
      as_of: e.as_of,
      url: e.url,
    })),
  };
}

export const PARETO_X_KINDS = ["cost_per_task", "price_per_m"] as const;
export type ParetoXKind = (typeof PARETO_X_KINDS)[number];

export interface ParetoEntry {
  model: ChartModel;
  /** Cost: USD per task or USD per 1M tokens, by `x_kind`. */
  x: number;
  /** The benchmark score. */
  y: number;
  as_of: string;
  url: string | null;
  /** On the Pareto frontier: no other model costs less and scores more. */
  frontier: boolean;
}

export interface Pareto extends BenchmarkCatalog {
  benchmark: BenchmarkDefinition;
  source: BenchmarkSource;
  x_kind: ParetoXKind;
  /** Kinds that have at least one model for this benchmark and source. */
  x_kinds: ParetoXKind[];
  lab_colors: Record<string, LabColor>;
  /** Cost at most `x_max` and score at least `y_min` (the medians); null under 4 models. */
  attractive: { x_max: number; y_min: number } | null;
  /** Every plotted model, cheapest first. */
  points: ParetoEntry[];
}

/**
 * Score against cost for one benchmark. `cost_per_task` is what the source
 * spent per task (ARC-AGI-2); `price_per_m` is the model's listed price per
 * 1M tokens, input and output blended 3:1, from `model_releases`. Default:
 * cost per task when any model has it, else price. The y axis is the score,
 * so the frontier keeps models no cheaper-and-better model beats.
 */
export async function getPareto(
  db: DbReader,
  opts: { benchmark: string; source?: string | null; x?: string | null }
): Promise<Pareto | null> {
  const def = benchmarkDef(opts.benchmark);
  if (!def) return null;
  const sources = await sourcesOf(db, def.id);
  const source = pickSource(sources, opts.source ?? null) ?? "epoch";
  const { results } = sources.length
    ? await db.prepare(BOARD_SQL).bind(def.id, source).all<BoardRow>()
    : { results: [] as BoardRow[] };
  const rows = results ?? [];
  const xOf = (r: BoardRow, kind: ParetoXKind) =>
    kind === "cost_per_task"
      ? r.cost
      : blendedPrice(r.price_in_per_m, r.price_out_per_m);
  const x_kinds = PARETO_X_KINDS.filter((k) =>
    rows.some((r) => xOf(r, k) !== null)
  );
  const x_kind =
    PARETO_X_KINDS.find((k) => k === opts.x && x_kinds.includes(k)) ??
    x_kinds[0] ??
    "cost_per_task";
  // One point per model: two listings of it (another day, another key) would
  // draw it twice at different prices. The best score wins, then the cheaper.
  const onePerModel = new Map<string, ParetoEntry>();
  for (const r of rows) {
    const x = xOf(r, x_kind);
    if (x === null || x <= 0) continue;
    const point = {
      model: chartModel(r),
      x,
      y: r.value,
      as_of: r.as_of,
      url: r.url,
      frontier: false,
    };
    const id = modelIdentity(r.org, r.name);
    const held = onePerModel.get(id);
    if (!held || point.y > held.y || (point.y === held.y && point.x < held.x)) {
      onePerModel.set(id, point);
    }
  }
  const plotted = [...onePerModel.values()];
  const onFrontier = new Set(paretoFrontier(plotted, def.higherIsBetter));
  return {
    ...benchmarkCatalog(),
    benchmark: benchmarkDefinitions().find(
      (d) => d.id === def.id
    ) as BenchmarkDefinition,
    source,
    x_kind,
    x_kinds,
    lab_colors: labColors(plotted.map((p) => p.model.lab)),
    attractive: attractiveRegion(plotted),
    points: plotted
      .map((p) => ({ ...p, frontier: onFrontier.has(p) }))
      .sort(
        (a, b) =>
          a.x - b.x || b.y - a.y || a.model.key.localeCompare(b.model.key)
      ),
  };
}

/** Benchmarks that have any score, for pickers: registry order. */
export async function benchmarksWithScores(db: DbReader): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT DISTINCT benchmark FROM model_benchmarks")
    .all<{ benchmark: string }>();
  const have = new Set((results ?? []).map((r) => r.benchmark));
  return BENCHMARKS.filter((b) => have.has(b.id)).map((b) => b.id);
}

/**
 * Which benchmarks the Models pages show and where each one's scores come
 * from (ALGORITHM.md, "Model releases", "Benchmarks"). One table: a
 * benchmark is a row here, never a branch in the code that stores or reads
 * scores. Three sources can state a score for a model:
 *
 * - `card`: the `model-index` block of the model's own Hugging Face card;
 *   `card` lists the dataset names that block may use for this benchmark.
 * - `epoch`: Epoch AI's benchmark hub (CC BY 4.0), a CSV file of the hub
 *   zip, with the column to read and the factor that brings it to `unit`.
 * - `aa`: Artificial Analysis, only when AA_API_KEY is set.
 */

export const BENCHMARK_SOURCES = ["card", "epoch", "aa"] as const;
export type BenchmarkSource = (typeof BENCHMARK_SOURCES)[number];

/** `pct` is 0-100; `index` and `score` are unbounded numbers. */
export const BENCHMARK_UNITS = [
  "pct",
  "elo",
  "minutes",
  "index",
  "score",
] as const;
export type BenchmarkUnit = (typeof BENCHMARK_UNITS)[number];

export const BENCHMARK_CATEGORIES = [
  "reasoning",
  "coding",
  "agentic",
  "math",
  "knowledge",
  "multimodal",
] as const;
export type BenchmarkCategory = (typeof BENCHMARK_CATEGORIES)[number];

/** Where Epoch's CSV holds one benchmark. */
export interface EpochColumns {
  /** Path inside `benchmark_data.zip`. */
  file: string;
  /** Score column. */
  value: string;
  /** Multiplier to the benchmark's unit: 100 for a 0-1 fraction shown as pct. */
  factor: number;
  /** The column naming the model: `Model version` (resolved through
   *  `model_metadata.csv`) or `Model` (already the model's name). */
  model: "Model version" | "Model";
  /** Columns holding the day the score was measured, first non-empty wins;
   *  a row with none falls back to the model's release date. */
  dates: readonly string[];
  /** Columns that may hold a link to the evidence, first http URL wins. */
  links: readonly string[];
  /** Column with the USD the source spent per task for the score, if any. */
  cost?: string;
}

export interface BenchmarkDef {
  id: string;
  /** English name, shown unchanged in every language. */
  label: string;
  unit: BenchmarkUnit;
  higherIsBetter: boolean;
  category: BenchmarkCategory;
  epoch?: EpochColumns;
  /** Artificial Analysis `evaluations` field and its factor to `unit`. */
  aa?: { field: string; factor: number };
  /** Dataset names a model card may use, compared by letters and digits only. */
  card: readonly string[];
}

const HUB = ["Started at", "Run date", "Date of evaluation", "Last updated"];
const LINKS = ["Log viewer", "Source link", "Source Link", "Source"];

function hub(
  file: string,
  value: string,
  factor = 100,
  model: EpochColumns["model"] = "Model version"
): EpochColumns {
  return { file, value, factor, model, dates: HUB, links: LINKS };
}

const BEST = "Best score (across scorers)";

export const BENCHMARKS: readonly BenchmarkDef[] = [
  {
    id: "gpqa_diamond",
    label: "GPQA Diamond",
    unit: "pct",
    higherIsBetter: true,
    category: "reasoning",
    epoch: hub("gpqa_diamond.csv", BEST),
    aa: { field: "gpqa", factor: 100 },
    card: ["GPQA Diamond", "GPQA", "gpqa_diamond"],
  },
  {
    id: "hle",
    label: "Humanity's Last Exam",
    unit: "pct",
    higherIsBetter: true,
    category: "reasoning",
    epoch: hub("hle_external.csv", "Accuracy"),
    aa: { field: "hle", factor: 100 },
    card: ["Humanity's Last Exam", "HLE"],
  },
  {
    id: "arc_agi_2",
    label: "ARC-AGI-2",
    unit: "pct",
    higherIsBetter: true,
    category: "reasoning",
    epoch: {
      ...hub("arc_agi_2_external.csv", "Score"),
      cost: "Cost per task",
    },
    card: ["ARC-AGI-2", "ARC-AGI 2"],
  },
  {
    id: "eci",
    label: "Epoch Capabilities Index",
    unit: "index",
    higherIsBetter: true,
    category: "reasoning",
    epoch: {
      file: "epoch_capabilities_index/eci_scores.csv",
      value: "eci",
      factor: 1,
      model: "Model",
      dates: ["date"],
      links: [],
    },
    card: [],
  },
  {
    id: "aa_intelligence",
    label: "Intelligence Index",
    unit: "index",
    higherIsBetter: true,
    category: "reasoning",
    aa: { field: "artificial_analysis_intelligence_index", factor: 1 },
    card: [],
  },
  {
    id: "aa_finance",
    label: "Finance & Accounting",
    unit: "index",
    higherIsBetter: true,
    category: "knowledge",
    aa: {
      field: "artificial_analysis_finance_and_accounting_index",
      factor: 1,
    },
    card: [],
  },
  {
    id: "aa_strategy",
    label: "Strategy & Ops",
    unit: "index",
    higherIsBetter: true,
    category: "reasoning",
    aa: { field: "artificial_analysis_strategy_and_ops_index", factor: 1 },
    card: [],
  },
  {
    id: "aa_legal",
    label: "Legal",
    unit: "index",
    higherIsBetter: true,
    category: "knowledge",
    aa: { field: "artificial_analysis_legal_index", factor: 1 },
    card: [],
  },
  {
    id: "aa_healthcare",
    label: "Healthcare",
    unit: "index",
    higherIsBetter: true,
    category: "knowledge",
    aa: {
      field: "artificial_analysis_healthcare_and_medical_index",
      factor: 1,
    },
    card: [],
  },
  {
    id: "aa_engineering",
    label: "Engineering",
    unit: "index",
    higherIsBetter: true,
    category: "reasoning",
    aa: { field: "artificial_analysis_engineering_index", factor: 1 },
    card: [],
  },
  {
    id: "aa_economics",
    label: "Economics",
    unit: "index",
    higherIsBetter: true,
    category: "knowledge",
    aa: { field: "artificial_analysis_economics_index", factor: 1 },
    card: [],
  },
  {
    id: "swe_bench_verified",
    label: "SWE-bench Verified",
    unit: "pct",
    higherIsBetter: true,
    category: "coding",
    epoch: hub("swe_bench_verified.csv", BEST),
    card: ["SWE-bench Verified", "SWE-Bench Verified"],
  },
  {
    id: "aider_polyglot",
    label: "Aider Polyglot",
    unit: "pct",
    higherIsBetter: true,
    category: "coding",
    epoch: hub("aider_polyglot_external.csv", "Percent correct", 1),
    card: ["Aider Polyglot", "Aider-Polyglot"],
  },
  {
    id: "livecodebench",
    label: "LiveCodeBench",
    unit: "pct",
    higherIsBetter: true,
    category: "coding",
    aa: { field: "livecodebench", factor: 100 },
    card: ["LiveCodeBench"],
  },
  {
    id: "webdev_arena",
    label: "WebDev Arena",
    unit: "elo",
    higherIsBetter: true,
    category: "coding",
    epoch: hub("webdev_arena_external.csv", "Arena Score", 1),
    card: [],
  },
  {
    id: "terminal_bench",
    label: "Terminal-Bench",
    unit: "pct",
    higherIsBetter: true,
    category: "agentic",
    epoch: hub("terminalbench_external.csv", "Accuracy mean"),
    card: ["Terminal-Bench", "Terminal Bench", "Terminal-Bench 2.0"],
  },
  {
    id: "metr_time_horizon",
    label: "METR 50% time horizon",
    unit: "minutes",
    higherIsBetter: true,
    category: "agentic",
    epoch: hub("metr_time_horizons_external.csv", "Time horizon", 1),
    card: [],
  },
  {
    id: "frontiermath",
    label: "FrontierMath Tiers 1-3",
    unit: "pct",
    higherIsBetter: true,
    category: "math",
    epoch: hub("frontiermath_tiers_1_3_v2.csv", BEST),
    card: [],
  },
  {
    id: "aime",
    label: "OTIS Mock AIME 2024-2025",
    unit: "pct",
    higherIsBetter: true,
    category: "math",
    epoch: hub("otis_mock_aime_2024_2025.csv", BEST),
    card: [],
  },
  {
    id: "mmlu",
    label: "MMLU",
    unit: "pct",
    higherIsBetter: true,
    category: "knowledge",
    epoch: hub("mmlu_external.csv", "EM"),
    card: ["MMLU"],
  },
  {
    id: "mmlu_pro",
    label: "MMLU-Pro",
    unit: "pct",
    higherIsBetter: true,
    category: "knowledge",
    aa: { field: "mmlu_pro", factor: 100 },
    card: ["MMLU-Pro", "MMLU Pro"],
  },
  {
    id: "simpleqa_verified",
    label: "SimpleQA Verified",
    unit: "pct",
    higherIsBetter: true,
    category: "knowledge",
    epoch: hub("simpleqa_verified.csv", BEST),
    card: ["SimpleQA Verified", "SimpleQA"],
  },
  {
    id: "video_mme",
    label: "Video-MME",
    unit: "pct",
    higherIsBetter: true,
    category: "multimodal",
    epoch: hub("video_mme_external.csv", "Overall (no subtitles)"),
    card: ["Video-MME", "VideoMME"],
  },
];

const BY_ID = new Map(BENCHMARKS.map((b) => [b.id, b]));

export function benchmarkDef(id: string): BenchmarkDef | undefined {
  return BY_ID.get(id);
}

const squash = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");

const BY_CARD_NAME = new Map(
  BENCHMARKS.flatMap((b) => b.card.map((name) => [squash(name), b] as const))
);

/** The benchmark a model card's dataset name stands for, or null. */
export function benchmarkOfCardDataset(dataset: string): BenchmarkDef | null {
  return BY_CARD_NAME.get(squash(dataset)) ?? null;
}

/** Epoch files the registry reads, plus the one that names the models. */
export const EPOCH_METADATA_FILE = "model_metadata.csv";
export const EPOCH_FILES: ReadonlySet<string> = new Set([
  EPOCH_METADATA_FILE,
  ...BENCHMARKS.flatMap((b) => (b.epoch ? [b.epoch.file] : [])),
]);

export const EPOCH_BENCHMARKS_URL = "https://epoch.ai/benchmarks";
export const EPOCH_ZIP_URL = "https://epoch.ai/data/benchmark_data.zip";

/** The credit Epoch's licence asks for, shown wherever its scores are. */
export const BENCHMARK_CREDIT = {
  name: "Epoch AI",
  url: EPOCH_BENCHMARKS_URL,
  license: "CC BY 4.0",
  license_url: "https://creativecommons.org/licenses/by/4.0/",
} as const;

/** Who a client credits next to a score of each source. */
export interface BenchmarkSourceInfo {
  name: string;
  url: string | null;
  license: string | null;
  license_url: string | null;
}

export const BENCHMARK_SOURCE_INFO: Readonly<
  Record<BenchmarkSource, BenchmarkSourceInfo>
> = {
  card: { name: "Model card", url: null, license: null, license_url: null },
  epoch: {
    name: BENCHMARK_CREDIT.name,
    url: BENCHMARK_CREDIT.url,
    license: BENCHMARK_CREDIT.license,
    license_url: BENCHMARK_CREDIT.license_url,
  },
  aa: {
    name: "Artificial Analysis",
    url: "https://artificialanalysis.ai/",
    license: null,
    license_url: null,
  },
};

/** One score of one model on one benchmark, as the API gives it. */
export interface BenchmarkScore {
  /** `BenchmarkDef.id`. */
  benchmark: string;
  source: BenchmarkSource;
  /** In the benchmark's unit; a percentage is 0-100. */
  value: number;
  /** Day the source measured or published it, YYYY-MM-DD; never the fetch day. */
  as_of: string;
  /** Evidence for the number, when the source links one. */
  url: string | null;
  /** USD the source spent per task for this score, when it says; else null. */
  cost: number | null;
}

/** What a client needs to draw a score: the registry minus the source keys. */
export interface BenchmarkDefinition {
  id: string;
  label: string;
  unit: BenchmarkUnit;
  higher_is_better: boolean;
  category: BenchmarkCategory;
  /** Epoch's hub feeds this benchmark, so it has a leaderboard page without a key. */
  leaderboard: boolean;
}

export function benchmarkDefinitions(): BenchmarkDefinition[] {
  return BENCHMARKS.map((b) => ({
    id: b.id,
    label: b.label,
    unit: b.unit,
    higher_is_better: b.higherIsBetter,
    category: b.category,
    leaderboard: Boolean(b.epoch),
  }));
}

/** True when `a` beats `b` on `def`. */
export function beats(def: BenchmarkDef, a: number, b: number): boolean {
  return def.higherIsBetter ? a > b : a < b;
}

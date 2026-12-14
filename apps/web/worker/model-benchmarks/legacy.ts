/**
 * The `benchmarks` field `GET /api/models` has always returned, for the
 * iOS builds already in users' hands: `[{dataset, metric, value}]`, decoded
 * leniently, so any other shape would make them show nothing. This one
 * function derives it from the scores in `model_benchmarks`. Delete it, and
 * the field, once no shipped build reads `benchmarks` and the app reads
 * `scores`.
 */
import {
  BENCHMARKS,
  type BenchmarkScore,
  type BenchmarkSource,
} from "./registry.js";

export interface LegacyBenchmark {
  dataset: string;
  metric: string;
  value: number;
}

/** Most results the old model screen showed. */
export const LEGACY_BENCHMARK_LIMIT = 12;

/** Independent evaluations come before a lab's own claim, and Epoch before AA. */
const PREFERRED: readonly BenchmarkSource[] = ["epoch", "aa", "card"];

const METRIC: Record<BenchmarkSource, string> = {
  epoch: "Epoch AI",
  aa: "Artificial Analysis",
  card: "Model card",
};

/** One entry per benchmark, from the preferred source that has it, in
 *  registry order. `dataset` is the benchmark's name, `metric` the source. */
export function legacyBenchmarks(
  scores: readonly BenchmarkScore[]
): LegacyBenchmark[] {
  const out: LegacyBenchmark[] = [];
  for (const def of BENCHMARKS) {
    const score = PREFERRED.map((source) =>
      scores.find((s) => s.benchmark === def.id && s.source === source)
    ).find(Boolean);
    if (score)
      out.push({
        dataset: def.label,
        metric: METRIC[score.source],
        value: score.value,
      });
  }
  return out.slice(0, LEGACY_BENCHMARK_LIMIT);
}

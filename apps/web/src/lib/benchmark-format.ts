import type {
  BenchmarkCategory,
  BenchmarkDefinition,
  BenchmarkSource,
  BenchmarkUnit,
} from "../../worker/model-benchmarks/registry.js";
import type { ParetoXKind } from "./model-benchmarks";
import type { Lang } from "./types";

/** A score as a reader sees it: `71.2%`, `1820`, `17h 25m`, `172.4`. */
export function formatScore(value: number, unit: BenchmarkUnit): string {
  switch (unit) {
    case "pct":
      return `${value.toFixed(1)}%`;
    case "elo":
      return String(Math.round(value));
    case "minutes": {
      if (value < 60) return `${Math.round(value)} min`;
      const h = Math.floor(value / 60);
      const m = Math.round(value - h * 60);
      return m === 0 ? `${h}h` : `${h}h ${m}m`;
    }
    default:
      return value.toFixed(1);
  }
}

/** The same without the unit suffix, for the inside of a bar. */
export function formatBarValue(value: number, unit: BenchmarkUnit): string {
  return unit === "pct" ? value.toFixed(1) : formatScore(value, unit);
}

export function formatCost(value: number, kind: ParetoXKind): string {
  const usd =
    value >= 100
      ? Math.round(value).toLocaleString("en-US")
      : value >= 10
        ? value.toFixed(1)
        : value >= 0.1
          ? value.toFixed(2)
          : value.toFixed(3);
  return kind === "cost_per_task" ? `$${usd}` : `$${usd}/1M`;
}

export const CATEGORY_LABELS: Record<
  BenchmarkCategory,
  { en: string; vi: string }
> = {
  reasoning: { en: "Reasoning", vi: "Suy luận" },
  coding: { en: "Coding", vi: "Lập trình" },
  agentic: { en: "Agents", vi: "Tác tử" },
  math: { en: "Math", vi: "Toán" },
  knowledge: { en: "Knowledge", vi: "Kiến thức" },
  multimodal: { en: "Multimodal", vi: "Đa phương thức" },
};

export const CATEGORY_ORDER = Object.keys(
  CATEGORY_LABELS
) as BenchmarkCategory[];

export const SOURCE_BADGE: Record<BenchmarkSource, { en: string; vi: string }> =
  {
    card: { en: "Model card", vi: "Thẻ model" },
    epoch: { en: "Epoch AI", vi: "Epoch AI" },
    aa: { en: "Artificial Analysis", vi: "Artificial Analysis" },
  };

export function defsById(
  defs: readonly BenchmarkDefinition[]
): Map<string, BenchmarkDefinition> {
  return new Map(defs.map((d) => [d.id, d]));
}

/** `2026-04-23` as a short date in the reader's language. */
export function formatAsOf(asOf: string, lang: Lang): string {
  const d = new Date(`${asOf}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return asOf;
  return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

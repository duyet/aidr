import type {
  BenchmarkScore,
  BenchmarkSourceInfo,
} from "../../../worker/model-benchmarks/registry.js";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  defsById,
  formatAsOf,
  formatScore,
  SOURCE_BADGE,
} from "../../lib/benchmark-format";
import { withLang } from "../../lib/locale-url";
import type { BenchmarkCatalog } from "../../lib/model-benchmarks";
import type { Lang } from "../../lib/types";

export const BENCHMARK_PATH = "/models/benchmarks";

const BADGE =
  "whitespace-nowrap rounded-full border border-border px-1.5 py-0.5 text-[11px] leading-none text-muted-foreground";

/** Where a score's source asks to be credited, once under a table. */
export function BenchmarkCredit({
  sources,
  used,
  lang,
}: {
  sources: BenchmarkCatalog["benchmark_sources"];
  used: ReadonlySet<BenchmarkScore["source"]>;
  lang: Lang;
}) {
  const vi = lang === "vi";
  const credited = (["epoch", "aa"] as const).filter((s) => used.has(s));
  if (credited.length === 0) return null;
  const link = (info: BenchmarkSourceInfo) => (
    <a
      href={info.url ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
      className="text-accent hover:underline"
    >
      {info.name}
    </a>
  );
  return (
    <p className="mt-2 text-[12px] leading-[1.5] text-muted-foreground">
      {vi ? "Điểm từ " : "Scores from "}
      {credited.map((s, i) => (
        <span key={s}>
          {i ? " · " : ""}
          {link(sources[s])}
          {sources[s].license ? ` (${sources[s].license})` : ""}
        </span>
      ))}
      {vi
        ? ". Mỗi điểm ghi nguồn và ngày đo."
        : ". Each score names its source and the day it was measured."}
    </p>
  );
}

/**
 * One model's scores grouped by category, each with the source that states
 * it and the day it was measured. A benchmark two sources state has a row
 * per source: the numbers are different measurements and are never merged.
 */
export function BenchmarkTable({
  scores,
  catalog,
  lang,
}: {
  scores: readonly BenchmarkScore[];
  catalog: BenchmarkCatalog;
  lang: Lang;
}) {
  const vi = lang === "vi";
  const defs = defsById(catalog.benchmark_defs);
  const groups = CATEGORY_ORDER.map((category) => ({
    category,
    rows: scores.filter((s) => defs.get(s.benchmark)?.category === category),
  })).filter((g) => g.rows.length > 0);
  return (
    <div className="mt-2">
      <table className="w-full border-collapse text-left text-[13px]">
        <caption className="sr-only">
          {vi ? "Điểm benchmark của model" : "Benchmark scores of the model"}
        </caption>
        <thead className="sr-only">
          <tr>
            <th>Benchmark</th>
            <th>{vi ? "Điểm" : "Score"}</th>
            <th>{vi ? "Nguồn" : "Source"}</th>
            <th>{vi ? "Ngày đo" : "As of"}</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.category}>
            <tr>
              <th
                colSpan={4}
                scope="colgroup"
                className="pt-2 pb-1 font-mono text-[11px] font-normal uppercase tracking-[0.1em] text-muted-foreground"
              >
                {CATEGORY_LABELS[g.category][lang]}
              </th>
            </tr>
            {g.rows.map((s) => {
              const def = defs.get(s.benchmark);
              if (!def) return null;
              const value = formatScore(s.value, def.unit);
              return (
                <tr
                  key={`${s.benchmark}${s.source}`}
                  className="border-t border-border"
                >
                  <th
                    scope="row"
                    className="py-1 pr-3 font-normal text-foreground"
                  >
                    <a
                      href={withLang(`${BENCHMARK_PATH}/${def.id}`, lang)}
                      className="hover:text-accent hover:underline"
                    >
                      {def.label}
                    </a>
                  </th>
                  <td className="py-1 pr-3 text-right font-medium tabular-nums text-foreground">
                    {s.url ? (
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-accent hover:underline"
                      >
                        {value}
                      </a>
                    ) : (
                      value
                    )}
                  </td>
                  <td className="py-1 pr-3">
                    <span className={BADGE}>
                      {SOURCE_BADGE[s.source][lang]}
                    </span>
                  </td>
                  <td className="py-1 whitespace-nowrap text-muted-foreground">
                    {formatAsOf(s.as_of, lang)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
      <BenchmarkCredit
        sources={catalog.benchmark_sources}
        used={new Set(scores.map((s) => s.source))}
        lang={lang}
      />
    </div>
  );
}

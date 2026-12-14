import { createFileRoute, notFound } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { BarChart, type BarDatum } from "../components/models/BarChart";
import { BenchmarkCredit } from "../components/models/BenchmarkTable";
import { LabStyle } from "../components/models/LabStyle";
import {
  CATEGORY_LABELS,
  defsById,
  formatAsOf,
  formatScore,
  SOURCE_BADGE,
} from "../lib/benchmark-format";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { withLang } from "../lib/locale-url";
import { COMPARE_MAX, parseCompareIds } from "../lib/model-benchmarks";
import { fetchModelComparison } from "../lib/model-benchmarks-fn";
import { MODEL_RELEASES_PATH } from "../lib/model-releases";
import {
  EYEBROW,
  PAGE_LEAD,
  PAGE_TITLE,
  SECTION_TITLE,
} from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";

export interface CompareSearch {
  /** Comma separated model keys, at most four. */
  ids?: string;
}

export const COMPARE_PATH = "/models/compare";

export const Route = createFileRoute("/models_/compare")({
  validateSearch: (search: Record<string, unknown>): CompareSearch => {
    const ids = parseCompareIds(
      typeof search.ids === "string" ? search.ids : null
    );
    return ids.length ? { ids: ids.join(",") } : {};
  },
  loaderDeps: ({ search }) => ({ ids: search.ids }),
  loader: async ({ deps }) => {
    const data = await fetchModelComparison({
      data: { ids: parseCompareIds(deps.ids ?? null) },
    });
    if (!data) throw notFound();
    return data;
  },
  headers: ({ loaderData, match }): Record<string, string> => {
    if (!loaderData) return loadErrorHeaders(match.context.lang);
    return {
      "Cache-Control": "private, no-store",
      "Content-Language": match.context.lang,
      Vary: "Cookie, Accept-Language",
    };
  },
  head: ({ loaderData, match }) => {
    const lang = match.context.lang;
    if (!loaderData) return loadErrorHead("models", lang);
    const names = loaderData.models.map((m) => m.name).join(" vs ");
    return {
      ...localizedPageHead({
        path: COMPARE_PATH,
        title:
          lang === "vi"
            ? `So sánh ${names} | AI;DR`
            : `${names}: benchmark comparison | AI;DR`,
        description:
          lang === "vi"
            ? "So sánh các model AI theo điểm benchmark, cạnh nhau."
            : "AI models side by side on benchmark scores.",
        lang,
        route: headRouteInput(match),
      }),
    };
  },
  component: ComparePage,
  errorComponent: () => <LoadErrorPage subject="models" />,
});

function ComparePage() {
  const data = Route.useLoaderData();
  const lang = useLang();
  const vi = lang === "vi";
  const defs = defsById(data.benchmark_defs);
  const rows = data.rows.flatMap((row) => {
    const def = defs.get(row.benchmark);
    return def ? [{ row, def }] : [];
  });
  const chartable = rows.filter(
    ({ row }) => row.cells.filter(Boolean).length >= 2
  );
  const [pick, setPick] = useState(0);
  const chosen = chartable[Math.min(pick, chartable.length - 1)];
  const ids = data.models.map((m) => m.key);
  const without = (key: string) =>
    withLang(
      `${COMPARE_PATH}?ids=${ids
        .filter((k) => k !== key)
        .map(encodeURIComponent)
        .join(",")}`,
      lang
    );
  const bars: BarDatum[] = chosen
    ? chosen.row.cells
        .flatMap((cell, i) => {
          const m = data.models[i];
          return cell
            ? [
                {
                  key: m.key,
                  name: m.name,
                  lab: m.lab,
                  labName: m.lab_name,
                  logo: m.logo,
                  value: cell.value,
                  asOf: formatAsOf(cell.as_of, lang),
                  best: cell.best,
                },
              ]
            : [];
        })
        .sort((a, b) =>
          chosen.def.higher_is_better ? b.value - a.value : a.value - b.value
        )
    : [];
  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl pt-5 pb-10 max-sm:pt-4">
      <LabStyle colors={data.lab_colors} />
      <p className={EYEBROW}>
        <a
          href={withLang(MODEL_RELEASES_PATH, lang)}
          className="hover:underline"
        >
          {vi ? "Model mới phát hành" : "Model releases"}
        </a>
        {vi ? " / So sánh" : " / Compare"}
      </p>
      <h1 className={`${PAGE_TITLE} mt-1`}>
        {vi ? "So sánh model" : "Compare models"}
      </h1>
      <p className={`${PAGE_LEAD} mt-2`}>
        {vi
          ? `Tối đa ${COMPARE_MAX} model cạnh nhau. Ô đậm là điểm cao nhất của hàng. Ô trống nghĩa là nguồn chưa có điểm. Mỗi hàng chỉ so cùng một nguồn.`
          : `Up to ${COMPARE_MAX} models side by side. Bold is the best in a row; a dash means the source has no score. A row compares one source only.`}
      </p>
      <ul className="mt-4 flex flex-wrap gap-2">
        {data.models.map((m) => (
          <li
            key={m.key}
            className={`lab-${m.lab} flex items-center gap-2 rounded-full border border-border bg-card py-1 pr-1 pl-3 text-[14px]`}
          >
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full bg-[var(--lab)]"
            />
            <span className="font-medium text-foreground">{m.name}</span>
            <a
              href={without(m.key)}
              aria-label={vi ? `Bỏ ${m.name}` : `Remove ${m.name}`}
              className="flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              ×
            </a>
          </li>
        ))}
      </ul>
      {data.models.length < 2 || rows.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-dashed border-border px-5 py-6 text-center text-muted-foreground">
          {data.models.length < 2
            ? vi
              ? "Chọn ít nhất hai model ở trang danh sách để so sánh."
              : "Pick at least two models on the list to compare them."
            : vi
              ? "Các model này chưa có điểm benchmark nào."
              : "None of these models has a benchmark score yet."}
        </p>
      ) : (
        <>
          {chosen ? (
            <>
              <h2 className={`${SECTION_TITLE} mt-8 mb-3`}>
                {vi ? "Biểu đồ" : "Chart"}
              </h2>
              <label className="mb-3 flex items-center gap-2 text-[14px] text-muted-foreground">
                Benchmark
                <select
                  value={Math.min(pick, chartable.length - 1)}
                  onChange={(e) => setPick(Number(e.target.value))}
                  className="rounded-lg border border-border bg-card px-2 py-1 text-foreground"
                >
                  {chartable.map(({ row, def }, i) => (
                    <option key={`${row.benchmark}${row.source}`} value={i}>
                      {def.label} · {SOURCE_BADGE[row.source][lang]}
                    </option>
                  ))}
                </select>
              </label>
              <BarChart
                data={bars}
                unit={chosen.def.unit}
                title={`${chosen.def.label}, ${SOURCE_BADGE[chosen.row.source].en}`}
                colors={data.lab_colors}
                lang={lang}
                valueLabel={chosen.def.label}
              />
            </>
          ) : null}
          <h2 className={`${SECTION_TITLE} mt-8 mb-3`}>
            {vi ? "Bảng so sánh" : "Side by side"}
          </h2>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[420px] text-left text-[14px]">
              <thead className="text-[12px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Benchmark</th>
                  {data.models.map((m) => (
                    <th
                      key={m.key}
                      className="px-3 py-2 font-medium text-foreground"
                    >
                      {m.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ row, def }, ri) => {
                  const values = row.cells.flatMap((c) => (c ? [c.value] : []));
                  const max = Math.max(...values, 0);
                  const newGroup =
                    ri === 0 || rows[ri - 1].def.category !== def.category;
                  return (
                    <Fragment key={`${row.benchmark}${row.source}`}>
                      {newGroup ? (
                        <tr key={`g${def.category}${ri}`}>
                          <th
                            colSpan={data.models.length + 1}
                            scope="colgroup"
                            className="bg-muted/40 px-3 py-1 font-mono text-[11px] font-normal uppercase tracking-[0.1em] text-muted-foreground"
                          >
                            {CATEGORY_LABELS[def.category][lang]}
                          </th>
                        </tr>
                      ) : null}
                      <tr
                        key={`${row.benchmark}${row.source}`}
                        className="border-t border-border"
                      >
                        <th
                          scope="row"
                          className="px-3 py-2 font-normal text-foreground"
                        >
                          <a
                            href={withLang(
                              `/models/benchmarks/${def.id}`,
                              lang
                            )}
                            className="hover:text-accent hover:underline"
                          >
                            {def.label}
                          </a>{" "}
                          <span className="rounded-full border border-border px-1.5 py-0.5 text-[11px] leading-none text-muted-foreground">
                            {SOURCE_BADGE[row.source][lang]}
                          </span>
                        </th>
                        {row.cells.map((cell, i) => (
                          <td
                            key={data.models[i].key}
                            className={`lab-${data.models[i].lab} px-3 py-2 align-top`}
                          >
                            {cell ? (
                              <>
                                <span
                                  className={`tabular-nums ${cell.best ? "font-bold text-foreground" : "text-body"}`}
                                  title={formatAsOf(cell.as_of, lang)}
                                >
                                  {formatScore(cell.value, def.unit)}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="mt-1 block h-1 rounded-full bg-[var(--lab)]"
                                  style={{
                                    width: `${max > 0 ? Math.max((cell.value / max) * 100, 4) : 0}%`,
                                    opacity: cell.best ? 1 : 0.55,
                                  }}
                                />
                              </>
                            ) : (
                              <>
                                <span
                                  aria-hidden="true"
                                  className="text-muted-foreground"
                                >
                                  –
                                </span>
                                <span className="sr-only">
                                  {vi ? "Chưa có điểm" : "No score"}
                                </span>
                              </>
                            )}
                          </td>
                        ))}
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <BenchmarkCredit
            sources={data.benchmark_sources}
            used={new Set(data.rows.map((r) => r.source))}
            lang={lang}
          />
        </>
      )}
    </div>
  );
}

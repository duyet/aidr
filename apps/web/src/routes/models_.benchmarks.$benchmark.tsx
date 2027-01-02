import { createFileRoute, notFound } from "@tanstack/react-router";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { BarChart, type BarDatum } from "../components/models/BarChart";
import { BenchmarkCredit } from "../components/models/BenchmarkTable";
import { ParetoChart } from "../components/models/ParetoChart";
import {
  formatAsOf,
  formatCost,
  formatScore,
  SOURCE_BADGE,
} from "../lib/benchmark-format";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { withLang } from "../lib/locale-url";
import type { ParetoXKind } from "../lib/model-benchmarks";
import { fetchBenchmarkBoard } from "../lib/model-benchmarks-fn";
import { modelPath } from "../lib/model-path";
import { MODEL_RELEASES_PATH } from "../lib/model-releases";
import {
  EYEBROW,
  PAGE_LEAD,
  PAGE_TITLE,
  SECTION_TITLE,
} from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";

export interface BoardSearch {
  source?: string;
  x?: string;
}

const CACHE_CONTROL =
  "public, max-age=300, s-maxage=600, stale-while-revalidate=1800";
/** Bars drawn; the table below lists more. */
const BARS = 10;

export const Route = createFileRoute("/models_/benchmarks/$benchmark")({
  validateSearch: (search: Record<string, unknown>): BoardSearch => ({
    ...(typeof search.source === "string" ? { source: search.source } : {}),
    ...(typeof search.x === "string" ? { x: search.x } : {}),
  }),
  loaderDeps: ({ search }) => ({ source: search.source, x: search.x }),
  loader: async ({ params, deps }) => {
    const data = await fetchBenchmarkBoard({
      data: { benchmark: params.benchmark, source: deps.source, x: deps.x },
    });
    if (!data) throw notFound();
    return data;
  },
  headers: ({ loaderData, match }): Record<string, string> => {
    if (!loaderData) return loadErrorHeaders(match.context.lang);
    const explicitLocale =
      match.search.lang !== undefined && match.search.locale === undefined;
    return {
      "Cache-Control": explicitLocale ? CACHE_CONTROL : "private, no-store",
      "Content-Language": match.context.lang,
      ...(explicitLocale ? {} : { Vary: "Cookie, Accept-Language" }),
    };
  },
  head: ({ loaderData, match }) => {
    const lang = match.context.lang;
    if (!loaderData) return loadErrorHead("models", lang);
    const label = loaderData.board.benchmark.label;
    return localizedPageHead({
      path: `/models/benchmarks/${loaderData.board.benchmark.id}`,
      title:
        lang === "vi"
          ? `${label}: bảng xếp hạng model AI | AI;DR`
          : `${label} leaderboard: AI models ranked | AI;DR`,
      description:
        lang === "vi"
          ? `Các model AI xếp theo ${label}, kèm biểu đồ điểm so với chi phí. Số liệu lấy từ Epoch AI, ghi rõ nguồn và ngày đo.`
          : `AI models ranked on ${label}, with a score against cost chart. Numbers come from Epoch AI, each with its source and the day it was measured.`,
      lang,
      route: headRouteInput(match),
    });
  },
  component: BenchmarkBoardPage,
  errorComponent: () => <LoadErrorPage subject="models" />,
});

const X_LABEL: Record<ParetoXKind, { en: string; vi: string }> = {
  cost_per_task: {
    en: "Cost per task (USD, log scale)",
    vi: "Chi phí mỗi tác vụ (USD, thang log)",
  },
  price_per_m: {
    en: "Price per 1M tokens (USD, log scale)",
    vi: "Giá mỗi 1 triệu token (USD, thang log)",
  },
};

function BenchmarkBoardPage() {
  const { board, pareto } = Route.useLoaderData();
  const lang = useLang();
  const vi = lang === "vi";
  const def = board.benchmark;
  const bars: BarDatum[] = board.entries.slice(0, BARS).map((e, i) => ({
    key: e.model.key,
    name: e.model.name,
    lab: e.model.lab,
    labName: e.model.lab_name,
    logo: e.model.logo,
    value: e.value,
    asOf: formatAsOf(e.as_of, lang),
    best: i === 0,
  }));
  const used = new Set([board.source]);
  const sourceName = SOURCE_BADGE[board.source][lang];
  const tab = (source: string, x?: string) =>
    withLang(
      `/models/benchmarks/${def.id}?source=${source}${x ? `&x=${x}` : ""}`,
      lang
    );
  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl pt-5 pb-10 max-sm:pt-4">
      <p className={EYEBROW}>
        <a
          href={withLang(MODEL_RELEASES_PATH, lang)}
          className="hover:underline"
        >
          {vi ? "Model mới phát hành" : "Model releases"}
        </a>
        {" / Benchmark"}
      </p>
      <h1 className={`${PAGE_TITLE} mt-1`}>{def.label}</h1>
      <p className={`${PAGE_LEAD} mt-2`}>
        {vi
          ? `Xếp hạng ${board.total} model theo ${def.label}, nguồn ${sourceName}. Tên benchmark giữ nguyên tiếng Anh. Điểm càng cao càng tốt.`
          : `${board.total} models ranked on ${def.label}, from ${sourceName}. ${def.higher_is_better ? "Higher is better." : "Lower is better."}`}
      </p>
      {board.sources.length > 1 ? (
        <fieldset
          aria-label={vi ? "Nguồn điểm" : "Score source"}
          className="mt-4 inline-flex rounded-full border border-border bg-card p-0.5"
        >
          {board.sources.map((s) => (
            <a
              key={s.source}
              href={tab(s.source)}
              aria-current={s.source === board.source ? "page" : undefined}
              className={`rounded-full px-3.5 py-1.5 text-[14px] leading-none ${
                s.source === board.source
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {SOURCE_BADGE[s.source][lang]} ({s.count})
            </a>
          ))}
        </fieldset>
      ) : null}
      {bars.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-dashed border-border px-5 py-6 text-center text-muted-foreground">
          {vi
            ? "Chưa có điểm nào cho benchmark này."
            : "No scores for this benchmark yet."}
        </p>
      ) : (
        <>
          <h2 className={`${SECTION_TITLE} mt-8 mb-3`}>
            {vi
              ? `${BARS} model đứng đầu`
              : `Top ${Math.min(BARS, board.total)}`}
          </h2>
          <BarChart
            data={bars}
            unit={def.unit}
            title={`${def.label}, ${sourceName}`}
            colors={board.lab_colors}
            lang={lang}
            valueLabel={def.label}
          />
          <h2 className={`${SECTION_TITLE} mt-8 mb-3`}>
            {vi ? "Bảng xếp hạng" : "Leaderboard"}
          </h2>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-left text-[14px]">
              <thead className="text-[12px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Model</th>
                  <th className="px-3 py-2 text-right font-medium">
                    {vi ? "Điểm" : "Score"}
                  </th>
                  <th className="px-3 py-2 font-medium">
                    {vi ? "Ngày đo" : "As of"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {board.entries.map((e) => (
                  <tr key={e.model.key} className="border-t border-border">
                    <td className="px-3 py-1.5 tabular-nums text-muted-foreground">
                      {e.rank}
                    </td>
                    <td className="px-3 py-1.5 text-foreground">
                      <a
                        href={withLang(modelPath(e.model.key), lang)}
                        className="-my-2.5 inline-block rounded-sm py-2.5 font-medium hover:text-accent hover:underline focus-visible:text-accent focus-visible:underline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
                      >
                        {e.model.name}
                      </a>{" "}
                      <span className="text-muted-foreground">
                        {e.model.lab_name}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-right font-medium tabular-nums text-foreground">
                      {e.url ? (
                        <a
                          href={e.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-accent hover:underline"
                        >
                          {formatScore(e.value, def.unit)}
                        </a>
                      ) : (
                        formatScore(e.value, def.unit)
                      )}
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">
                      {formatAsOf(e.as_of, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {pareto.points.length >= 3 ? (
        <>
          <h2 className={`${SECTION_TITLE} mt-8 mb-1`}>
            {vi ? "Điểm so với chi phí" : "Score against cost"}
          </h2>
          <p className="mb-3 text-[14px] text-muted-foreground">
            {vi
              ? "Đường nối các model mà không model nào rẻ hơn mà điểm cao hơn (biên Pareto). Vùng tô xanh: điểm cao, chi phí thấp."
              : "The line joins the models no cheaper model beats (the Pareto frontier). The green corner is the cheaper, better half."}
          </p>
          {pareto.x_kinds.length > 1 ? (
            <div className="mb-3 flex gap-2 text-[13px]">
              {pareto.x_kinds.map((k) => (
                <a
                  key={k}
                  href={tab(board.source, k)}
                  aria-current={k === pareto.x_kind ? "page" : undefined}
                  className={`rounded-full border px-3 py-1 ${
                    k === pareto.x_kind
                      ? "border-foreground text-foreground"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {X_LABEL[k][lang]}
                </a>
              ))}
            </div>
          ) : null}
          <ParetoChart
            points={pareto.points}
            unit={def.unit}
            xKind={pareto.x_kind}
            xLabel={X_LABEL[pareto.x_kind][lang]}
            yLabel={def.label}
            attractive={pareto.attractive}
            colors={pareto.lab_colors}
            lang={lang}
          />
          <p className="mt-2 text-[12px] text-muted-foreground">
            {vi ? "Chi phí thấp nhất: " : "Cheapest: "}
            {formatCost(pareto.points[0].x, pareto.x_kind)} (
            {pareto.points[0].model.name})
          </p>
        </>
      ) : null}
      <BenchmarkCredit
        sources={board.benchmark_sources}
        used={used}
        lang={lang}
      />
    </div>
  );
}

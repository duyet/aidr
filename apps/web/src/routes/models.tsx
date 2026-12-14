import { createFileRoute } from "@tanstack/react-router";
import { ChevronRight, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { CompareTray } from "../components/models/CompareTray";
import { OrgMark } from "../components/models/OrgMark";
import { useCompareSelection } from "../lib/compare-selection";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { withLang } from "../lib/locale-url";
import type { BenchmarkCatalog } from "../lib/model-benchmarks";
import { COMPARE_MAX } from "../lib/model-benchmarks";
import { modelPath } from "../lib/model-path";
import {
  MIN_KNOWN_CONTEXT,
  MODEL_CONTEXT_BANDS,
  MODEL_RELEASE_FILTERS,
  MODEL_RELEASES_PATH,
  MODEL_RELEASES_RSS_PATH,
  type ModelContextBand,
  type ModelRelease,
  type ModelReleaseFilter,
  type ModelReleasesResponse,
  parseContextBand,
  parseModelReleaseFilter,
} from "../lib/model-releases";
import { fetchModelReleases } from "../lib/model-releases-fn";
import { leadModel, releaseFacts } from "../lib/model-row";
import { EYEBROW, PAGE_LEAD, PAGE_TITLE } from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";
import type { Lang } from "../lib/types";

export interface ModelsSearch {
  filter?: ModelReleaseFilter;
  /** The smallest context window, as a band of `MODEL_CONTEXT_BANDS`. */
  ctx?: ModelContextBand;
}

const FILTER_STORAGE_KEY = "aidr:models-filter";

const MODELS_CACHE_CONTROL =
  "public, max-age=300, s-maxage=600, stale-while-revalidate=1800";

export const Route = createFileRoute("/models")({
  validateSearch: (search: Record<string, unknown>): ModelsSearch => {
    const filter = parseModelReleaseFilter(
      typeof search.filter === "string" ? search.filter : undefined
    );
    const ctx = parseContextBand(
      typeof search.ctx === "string" ? search.ctx : undefined
    );
    return {
      ...(filter === "all" ? {} : { filter }),
      ...(ctx ? { ctx } : {}),
    };
  },
  loaderDeps: ({ search }) => ({ filter: search.filter, ctx: search.ctx }),
  loader: ({ context, deps }) =>
    fetchModelReleases({
      data: { lang: context.lang, filter: deps.filter, ctx: deps.ctx },
    }),
  headers: ({ loaderData, match }): Record<string, string> => {
    if (!loaderData) return loadErrorHeaders(match.context.lang);
    const explicitLocale =
      match.search.lang !== undefined && match.search.locale === undefined;
    return {
      "Cache-Control": explicitLocale
        ? MODELS_CACHE_CONTROL
        : "private, no-store",
      "Content-Language": match.context.lang,
      ...(explicitLocale ? {} : { Vary: "Cookie, Accept-Language" }),
    };
  },
  head: ({ loaderData, match }) => {
    const lang = match.context.lang;
    if (!loaderData) return loadErrorHead("models", lang);
    return localizedPageHead({
      path: MODEL_RELEASES_PATH,
      title:
        lang === "vi"
          ? "Model AI mới phát hành | AI;DR"
          : "AI model releases | AI;DR",
      description:
        lang === "vi"
          ? "Lịch sử model AI từ năm 2020: trọng số mở trên Hugging Face, model có API trên OpenRouter, kèm thông số nguồn công bố và tin liên quan."
          : "Every AI model release back to 2020: open weights on Hugging Face and API models on OpenRouter, with the specs each source states and the stories that cover them.",
      lang,
      route: headRouteInput(match),
    });
  },
  component: ModelsPage,
  errorComponent: () => <LoadErrorPage subject="models" />,
});

function dayHeading(date: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

function monthHeading(month: string, lang: Lang): string {
  const [year, m] = month.split("-");
  if (lang === "vi") return `Tháng ${Number(m)}, ${year}`;
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

function byMonth(
  releases: readonly ModelRelease[]
): [string, [string, ModelRelease[]][]][] {
  const months = new Map<string, ModelRelease[]>();
  for (const release of releases) {
    const key = release.date.slice(0, 7);
    const list = months.get(key) ?? [];
    list.push(release);
    months.set(key, list);
  }
  return [...months].map(([month, list]) => [month, byDay(list)]);
}

function byDay(releases: readonly ModelRelease[]): [string, ModelRelease[]][] {
  const days = new Map<string, ModelRelease[]>();
  for (const release of releases) {
    const list = days.get(release.date) ?? [];
    list.push(release);
    days.set(release.date, list);
  }
  return [...days];
}

const PILL =
  "rounded-full border border-border px-2 py-0.5 text-[12px] leading-none text-muted-foreground";

const FLAGSHIP_PILL =
  "rounded-full border border-accent px-2 py-0.5 text-[12px] leading-none font-medium text-accent";

/**
 * One release: logo, name, lab, kind and at most three facts. The name
 * opens the model's page, and the whole row is its hit area; the compare
 * box sits above that link, never inside it.
 */
function ReleaseRow({
  release,
  lang,
  showFlagship,
  catalog,
  selected,
  onToggle,
}: {
  release: ModelRelease;
  lang: Lang;
  showFlagship: boolean;
  catalog: BenchmarkCatalog;
  selected: readonly string[];
  onToggle: (key: string) => void;
}) {
  const vi = lang === "vi";
  const lead = leadModel(release);
  const facts = releaseFacts(release, catalog.benchmark_defs, lang);
  const picked = selected.includes(lead.key);
  return (
    <li className="group relative flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40">
      <OrgMark org={release.org} logo={release.logo} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
          <h3
            className={`text-[calc(16px*var(--reader-font-size,1))] leading-[1.35] tracking-[-0.01em] text-foreground ${
              release.flagship ? "font-bold" : "font-semibold"
            }`}
          >
            <a
              href={withLang(modelPath(lead.key), lang)}
              className="outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:underline"
            >
              {release.family}
            </a>
          </h3>
          <span className="text-[14px] text-muted-foreground">
            {release.org}
          </span>
          {release.flagship && showFlagship ? (
            <span className={FLAGSHIP_PILL}>{vi ? "Chủ lực" : "Flagship"}</span>
          ) : null}
          <span className={PILL}>
            {release.kind === "open-weight"
              ? vi
                ? "Trọng số mở"
                : "Open weights"
              : "API"}
          </span>
        </div>
        {facts.length ? (
          <p className="mt-0.5 truncate text-[calc(13px*var(--reader-font-size,1))] leading-[1.5] text-muted-foreground">
            {facts.join(" · ")}
          </p>
        ) : null}
      </div>
      {lead.scores.length ? (
        <label className="relative z-[1] flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2 py-1 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground">
          <input
            type="checkbox"
            checked={picked}
            disabled={!picked && selected.length >= COMPARE_MAX}
            onChange={() => onToggle(lead.key)}
            aria-label={vi ? `So sánh ${lead.name}` : `Compare ${lead.name}`}
          />
          <span className="max-sm:sr-only">{vi ? "So sánh" : "Compare"}</span>
        </label>
      ) : null}
      <ChevronRight
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
      />
    </li>
  );
}

const FILTER_LABELS: Record<ModelReleaseFilter, { en: string; vi: string }> = {
  all: { en: "All", vi: "Tất cả" },
  upstream: { en: "Upstream", vi: "Gốc" },
  flagship: { en: "Flagship", vi: "Chủ lực" },
};

function readStoredFilter(): ModelReleaseFilter {
  try {
    return parseModelReleaseFilter(localStorage.getItem(FILTER_STORAGE_KEY));
  } catch {
    return "all";
  }
}

function storeFilter(filter: ModelReleaseFilter) {
  try {
    localStorage.setItem(FILTER_STORAGE_KEY, filter);
  } catch {
    // Storage can be blocked; the choice then lasts only for this visit.
  }
}

function FilterControl({
  active,
  lang,
  onSelect,
}: {
  active: ModelReleaseFilter;
  lang: Lang;
  onSelect: (filter: ModelReleaseFilter) => void;
}) {
  return (
    <fieldset
      aria-label={lang === "vi" ? "Lọc model" : "Filter models"}
      className="mt-4 inline-flex rounded-full border border-border bg-card p-0.5"
    >
      {MODEL_RELEASE_FILTERS.map((filter) => (
        <button
          key={filter}
          type="button"
          aria-pressed={active === filter}
          onClick={() => onSelect(filter)}
          className={`rounded-full px-3.5 py-1.5 text-[14px] leading-none transition-colors ${
            active === filter
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {FILTER_LABELS[filter][lang]}
        </button>
      ))}
    </fieldset>
  );
}

const CONTEXT_OPTIONS: (ModelContextBand | undefined)[] = [
  undefined,
  ...(Object.keys(MODEL_CONTEXT_BANDS) as ModelContextBand[]),
];

/** Labels as the app's `ModelFilter.Context`. */
const CONTEXT_LABELS: Record<ModelContextBand, string> = {
  "128k": "≥128K",
  "200k": "≥200K",
  "1m": "≥1M",
};

function ContextControl({
  active,
  lang,
  onSelect,
}: {
  active: ModelContextBand | undefined;
  lang: Lang;
  onSelect: (band: ModelContextBand | undefined) => void;
}) {
  const vi = lang === "vi";
  return (
    <fieldset
      aria-label={vi ? "Cửa sổ ngữ cảnh" : "Context window"}
      className="mt-3 flex flex-wrap items-center gap-2"
    >
      <span className={EYEBROW}>{vi ? "Ngữ cảnh" : "Context"}</span>
      <span className="inline-flex rounded-full border border-border bg-card p-0.5">
        {CONTEXT_OPTIONS.map((band) => (
          <button
            key={band ?? "any"}
            type="button"
            aria-pressed={active === band}
            onClick={() => onSelect(band)}
            className={`rounded-full px-3 py-1.5 text-[13px] leading-none tabular-nums transition-colors ${
              active === band
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {band ? CONTEXT_LABELS[band] : vi ? "Mọi mức" : "Any"}
          </button>
        ))}
      </span>
    </fieldset>
  );
}

function ModelsHistory({
  first,
  lang,
  ctx,
}: {
  first: ModelReleasesResponse;
  lang: Lang;
  ctx: ModelContextBand | undefined;
}) {
  const vi = lang === "vi";
  const [releases, setReleases] = useState(first.releases);
  const [nextBefore, setNextBefore] = useState(first.next_before);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const { selected, toggle, clear } = useCompareSelection();

  async function showMore() {
    if (!nextBefore || loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const page = await fetchModelReleases({
        data: { lang, filter: first.filter, before: nextBefore, ctx },
      });
      setReleases((current) => {
        const seen = new Set(current.map((r) => r.id));
        return [...current, ...page.releases.filter((r) => !seen.has(r.id))];
      });
      setNextBefore(page.next_before);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  const months = byMonth(releases);
  return (
    <>
      {months.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-dashed border-border px-5 py-6 text-center text-[calc(15px*var(--reader-font-size,1))] text-muted-foreground">
          {vi
            ? "Chưa có bản phát hành nào khớp bộ lọc này."
            : "No releases match this filter yet."}
        </p>
      ) : (
        months.map(([month, days]) => (
          <section key={month} className="mt-8">
            <h2 className="text-[calc(20px*var(--reader-font-size,1))] font-semibold tracking-[-0.015em] text-foreground">
              {monthHeading(month, lang)}
            </h2>
            {days.map(([date, dayReleases]) => (
              <div key={date} className="mt-4">
                <h3 className={`${EYEBROW} mb-2`}>{dayHeading(date, lang)}</h3>
                <ol className="divide-y divide-border rounded-2xl border border-border bg-card">
                  {dayReleases.map((release) => (
                    <ReleaseRow
                      key={release.id}
                      release={release}
                      lang={lang}
                      showFlagship={first.filter !== "flagship"}
                      catalog={first}
                      selected={selected}
                      onToggle={toggle}
                    />
                  ))}
                </ol>
              </div>
            ))}
          </section>
        ))
      )}
      {nextBefore ? (
        <div className="mt-6 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={showMore}
            disabled={loading}
            aria-busy={loading}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-5 py-2 text-[15px] text-foreground transition-colors hover:border-foreground disabled:opacity-60"
          >
            {loading ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : null}
            {vi ? "Xem thêm" : "Show more"}
          </button>
          {failed ? (
            <p role="alert" className="text-[14px] text-muted-foreground">
              {vi
                ? "Không tải được thêm. Thử lại nhé."
                : "Could not load more. Try again."}
            </p>
          ) : null}
        </div>
      ) : null}
      <CompareTray selected={selected} lang={lang} onClear={clear} />
      <p className="mt-8 text-center text-[13px] text-muted-foreground">
        {vi ? "Lịch sử từ " : "History from "}
        <a
          href={first.credit.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent hover:underline"
        >
          {first.credit.name}
        </a>
        {" · "}
        <a
          href={first.credit.license_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent hover:underline"
        >
          {first.credit.license}
        </a>
      </p>
    </>
  );
}

function ModelsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const lang = useLang();
  const vi = lang === "vi";
  const filter = data.filter;
  const ctx = search.ctx;
  // The app's rule: offer the filter once enough models state a window.
  const offerContext =
    Boolean(ctx) || (data.facets?.context.known ?? 0) >= MIN_KNOWN_CONTEXT;

  function selectContext(next: ModelContextBand | undefined) {
    void navigate({ search: (prev) => ({ ...prev, ctx: next }) });
  }

  function selectFilter(next: ModelReleaseFilter) {
    storeFilter(next);
    void navigate({
      search: (prev) => ({
        ...prev,
        filter: next === "all" ? undefined : next,
      }),
    });
  }

  useEffect(() => {
    if (search.filter) return;
    const stored = readStoredFilter();
    if (stored !== "all")
      void navigate({
        search: (prev) => ({ ...prev, filter: stored }),
        replace: true,
      });
  }, []);

  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl pt-5 pb-10 max-sm:pt-4">
      <p className={EYEBROW}>{vi ? "Bản tin riêng" : "Custom feed"}</p>
      <h1 className={`${PAGE_TITLE} mt-1`}>
        {vi ? "Model mới phát hành" : "Model releases"}
      </h1>
      <p className={`${PAGE_LEAD} mt-2`}>
        {vi
          ? "Mọi bản phát hành model mà chúng tôi theo dõi, mới nhất trước: trọng số mở trên Hugging Face, model có API trên OpenRouter, và lịch sử từ năm 2020 do Epoch AI cung cấp. Thông số là những gì nguồn công bố; ô trống nghĩa là nguồn chưa nói."
          : "Every model release we track, newest first: open weights on Hugging Face, API models on OpenRouter, and the history back to 2020 from Epoch AI. Specs are what each source states; a missing one means the source did not say."}{" "}
        <a
          href={withLang(MODEL_RELEASES_RSS_PATH, lang)}
          className="text-accent hover:underline"
        >
          RSS
        </a>
      </p>
      <FilterControl active={filter} lang={lang} onSelect={selectFilter} />
      {offerContext ? (
        <ContextControl active={ctx} lang={lang} onSelect={selectContext} />
      ) : null}
      <nav
        aria-label={vi ? "Bảng xếp hạng benchmark" : "Benchmark leaderboards"}
        className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px]"
      >
        <span className={EYEBROW}>{vi ? "Bảng xếp hạng" : "Leaderboards"}</span>
        {data.benchmark_defs
          .filter((d) => d.leaderboard)
          .map((d) => (
            <a
              key={d.id}
              href={withLang(`/models/benchmarks/${d.id}`, lang)}
              className="text-accent hover:underline"
            >
              {d.label}
            </a>
          ))}
      </nav>
      <ModelsHistory
        key={`${lang}:${filter}:${ctx ?? ""}`}
        first={data}
        lang={lang}
        ctx={ctx}
      />
    </div>
  );
}

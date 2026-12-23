import { createFileRoute } from "@tanstack/react-router";
import { ChevronRight, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { CompareTray } from "../components/models/CompareTray";
import { ModelFilters } from "../components/models/ModelFilters";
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
import { EYEBROW, PAGE_LEAD } from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";
import type { Lang } from "../lib/types";
import { useHorizontalScroll } from "../lib/use-horizontal-scroll";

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

function dayHeading(date: string, lang: Lang, withYear: boolean): string {
  return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" as const } : {}),
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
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

/**
 * One release: logo, name, one meta line ("Org · facts") and a chevron. The
 * name opens the model's page, and the whole row is its hit area; the compare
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
  const meta = [
    release.org,
    release.flagship && showFlagship ? "Flagship" : null,
    release.kind === "open-weight"
      ? vi
        ? "Trọng số mở"
        : "Open weights"
      : "API",
    ...facts,
  ].filter(Boolean);
  return (
    <li className="group relative flex min-h-14 items-center gap-3 rounded-xl py-2 transition-colors hover:bg-muted/40">
      <OrgMark org={release.org} logo={release.logo} size={44} />
      <div className="min-w-0 flex-1">
        <h3
          className={`truncate text-[calc(16px*var(--reader-font-size,1))] leading-[1.35] tracking-[-0.01em] text-foreground ${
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
        <p className="truncate text-[calc(13px*var(--reader-font-size,1))] leading-[1.5] text-muted-foreground">
          {meta.join(" · ")}
        </p>
      </div>
      {lead.scores.length ? (
        <label className="relative z-[1] flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 py-1 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground max-sm:size-11 max-sm:p-0">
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

  const days = byDay(releases);
  const newestYear = releases[0]?.date.slice(0, 4);
  return (
    <>
      {days.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-dashed border-border px-5 py-6 text-center text-[calc(15px*var(--reader-font-size,1))] text-muted-foreground">
          {vi
            ? "Chưa có bản phát hành nào khớp bộ lọc này."
            : "No releases match this filter yet."}
        </p>
      ) : (
        days.map(([date, dayReleases]) => (
          <section key={date} className="mt-5">
            <h2 className={`${EYEBROW} mb-1`}>
              {dayHeading(date, lang, date.slice(0, 4) !== newestYear)}
            </h2>
            <ol>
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
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-5 py-2 text-[15px] text-foreground transition-colors hover:border-foreground disabled:opacity-60 max-sm:min-h-11"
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
      <p className={`${PAGE_LEAD} mt-10`}>
        {vi
          ? "Mọi bản phát hành model mà chúng tôi theo dõi, mới nhất trước: trọng số mở trên Hugging Face, model có API trên OpenRouter, và lịch sử từ năm 2020 do Epoch AI cung cấp. Thông số là những gì nguồn công bố; ô trống nghĩa là nguồn chưa nói."
          : "Every model release we track, newest first: open weights on Hugging Face, API models on OpenRouter, and the history back to 2020 from Epoch AI. Specs are what each source states; a missing one means the source did not say."}{" "}
        <a
          href={withLang(MODEL_RELEASES_RSS_PATH, lang)}
          className="text-accent hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
        >
          RSS
        </a>
      </p>
      <p className="mt-4 text-[13px] text-muted-foreground">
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
  const scrollRef = useHorizontalScroll<HTMLElement>();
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

  function clearFilters() {
    storeFilter("all");
    void navigate({
      search: (prev) => ({ ...prev, filter: undefined, ctx: undefined }),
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
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-balance text-[24px] font-bold leading-[1.1] tracking-[-0.03em] text-foreground min-[820px]:text-[34px]">
          {vi ? "Model mới phát hành" : "Model releases"}
        </h1>
        <ModelFilters
          lang={lang}
          filter={filter}
          ctx={ctx}
          offerContext={offerContext}
          onSelectFilter={selectFilter}
          onSelectContext={selectContext}
          onClear={clearFilters}
        />
      </div>
      <nav
        ref={scrollRef}
        aria-label={vi ? "Bảng xếp hạng benchmark" : "Benchmark leaderboards"}
        className="edge-fade-x scrollbar-hide mt-4 flex items-center gap-2 overflow-x-auto whitespace-nowrap px-0.5 py-1"
      >
        <a
          href={withLang(MODEL_RELEASES_PATH, lang)}
          aria-current="page"
          className="chip bg-foreground text-background max-[699px]:h-11"
        >
          {vi ? "Mới" : "New"}
        </a>
        {data.benchmark_defs
          .filter((d) => d.leaderboard)
          .map((d) => (
            <a
              key={d.id}
              href={withLang(`/models/benchmarks/${d.id}`, lang)}
              className="chip max-[699px]:h-11"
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

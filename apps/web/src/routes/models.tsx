import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { BenchmarkTable } from "../components/models/BenchmarkTable";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { withLang } from "../lib/locale-url";
import type { BenchmarkCatalog } from "../lib/model-benchmarks";
import { COMPARE_MAX } from "../lib/model-benchmarks";
import {
  MODEL_RELEASE_FILTERS,
  MODEL_RELEASES_PATH,
  MODEL_RELEASES_RSS_PATH,
  type ModelRelease,
  type ModelReleaseFilter,
  type ModelReleasesResponse,
  modelSpecs,
  parseModelReleaseFilter,
} from "../lib/model-releases";
import { fetchModelReleases } from "../lib/model-releases-fn";
import { EYEBROW, PAGE_LEAD, PAGE_TITLE } from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";
import type { Lang } from "../lib/types";

export interface ModelsSearch {
  filter?: ModelReleaseFilter;
}

const FILTER_STORAGE_KEY = "aidr:models-filter";

const MODELS_CACHE_CONTROL =
  "public, max-age=300, s-maxage=600, stale-while-revalidate=1800";

export const Route = createFileRoute("/models")({
  validateSearch: (search: Record<string, unknown>): ModelsSearch => {
    const filter = parseModelReleaseFilter(
      typeof search.filter === "string" ? search.filter : undefined
    );
    return filter === "all" ? {} : { filter };
  },
  loaderDeps: ({ search }) => ({ filter: search.filter }),
  loader: ({ context, deps }) =>
    fetchModelReleases({ data: { lang: context.lang, filter: deps.filter } }),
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

function OrgMark({ org, logo }: { org: string; logo: string | null }) {
  const [failed, setFailed] = useState(false);
  // A server-rendered image can fail before hydration attaches onError.
  const checkLoaded = (img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth === 0) setFailed(true);
  };
  if (logo && !failed)
    return (
      <img
        ref={checkLoaded}
        src={logo}
        alt=""
        width={28}
        height={28}
        loading="lazy"
        onError={() => setFailed(true)}
        className="size-7 shrink-0 rounded-md bg-muted object-cover"
      />
    );
  return (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] font-semibold text-muted-foreground uppercase"
    >
      {org.slice(0, 2)}
    </span>
  );
}

function ReleaseCard({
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
  const open = release.kind === "open-weight";
  const flagship = release.flagship;
  const showFlagshipPill = flagship && showFlagship;
  return (
    <li className="px-4 py-4">
      <div className="flex items-start gap-3">
        <OrgMark org={release.org} logo={release.logo} />
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
          <h3
            className={`text-[calc(17px*var(--reader-font-size,1))] leading-[1.35] tracking-[-0.01em] text-foreground ${
              flagship ? "font-bold" : "font-semibold"
            }`}
          >
            {release.family}
          </h3>
          <span className="text-[14px] text-muted-foreground">
            {release.org}
          </span>
          {showFlagshipPill ? (
            <span className={FLAGSHIP_PILL}>{vi ? "Chủ lực" : "Flagship"}</span>
          ) : null}
          <span className={PILL}>
            {open ? (vi ? "Trọng số mở" : "Open weights") : "API"}
          </span>
        </div>
      </div>
      <div className="mt-2 pl-10">
        <ul className="mt-2 space-y-1.5">
          {release.models.map((model) => {
            const specs = modelSpecs(model, lang);
            return (
              <li
                key={model.key}
                className="text-[calc(14px*var(--reader-font-size,1))] leading-[1.5] text-body"
              >
                <span className="font-medium text-foreground">
                  {model.name}
                </span>
                {specs.length ? (
                  <span className="text-muted-foreground">
                    {" "}
                    · {specs.join(" · ")}
                  </span>
                ) : null}
                {model.weights_url ? (
                  <>
                    {" "}
                    <a
                      href={model.weights_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent hover:underline"
                    >
                      Hugging Face
                    </a>
                  </>
                ) : null}
                {model.api_url ? (
                  <>
                    {" "}
                    <a
                      href={model.api_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent hover:underline"
                    >
                      OpenRouter
                    </a>
                  </>
                ) : null}
                {model.anyrouter_url ? (
                  <>
                    {" "}
                    <a
                      href={model.anyrouter_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent hover:underline"
                    >
                      AnyRouter
                    </a>
                  </>
                ) : null}
                {model.announcement_url ? (
                  <>
                    {" "}
                    <a
                      href={model.announcement_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent hover:underline"
                    >
                      {vi ? "Bài công bố" : "Official post"}
                    </a>
                  </>
                ) : null}
                {model.source_url &&
                !model.announcement_url &&
                !model.weights_url &&
                !model.api_url ? (
                  <>
                    {" "}
                    <a
                      href={model.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent hover:underline"
                    >
                      {vi ? "Công bố" : "Announcement"}
                    </a>
                  </>
                ) : null}
                {model.scores.length ? (
                  <>
                    <label className="ml-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={selected.includes(model.key)}
                        disabled={
                          !selected.includes(model.key) &&
                          selected.length >= COMPARE_MAX
                        }
                        onChange={() => onToggle(model.key)}
                      />
                      {vi ? "So sánh" : "Compare"}
                    </label>
                    <details className="mt-1">
                      <summary className="cursor-pointer text-[13px] text-muted-foreground hover:text-foreground">
                        {vi
                          ? `Benchmark (${model.scores.length})`
                          : `Benchmarks (${model.scores.length})`}
                      </summary>
                      <BenchmarkTable
                        scores={model.scores}
                        catalog={catalog}
                        lang={lang}
                      />
                    </details>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
        {release.stories.length ? (
          <ul className="mt-2 space-y-1">
            {release.stories.map((story) => (
              <li
                key={story.id}
                className="text-[calc(14px*var(--reader-font-size,1))]"
              >
                <a
                  href={story.path}
                  lang={story.title_lang}
                  className="text-foreground underline decoration-border underline-offset-2 hover:text-accent"
                >
                  {story.title}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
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

function ModelsHistory({
  first,
  lang,
}: {
  first: ModelReleasesResponse;
  lang: Lang;
}) {
  const vi = lang === "vi";
  const [releases, setReleases] = useState(first.releases);
  const [nextBefore, setNextBefore] = useState(first.next_before);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (key: string) =>
    setSelected((cur) =>
      cur.includes(key)
        ? cur.filter((k) => k !== key)
        : cur.length < COMPARE_MAX
          ? [...cur, key]
          : cur
    );

  async function showMore() {
    if (!nextBefore || loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const page = await fetchModelReleases({
        data: { lang, filter: first.filter, before: nextBefore },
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
                    <ReleaseCard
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
      {selected.length ? (
        <div className="sticky bottom-3 mt-6 flex items-center justify-between gap-3 rounded-full border border-border bg-card px-4 py-2 shadow-md">
          <span className="text-[14px] text-foreground">
            {vi
              ? `Đã chọn ${selected.length}/${COMPARE_MAX}`
              : `${selected.length} of ${COMPARE_MAX} selected`}
          </span>
          <span className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelected([])}
              className="text-[14px] text-muted-foreground hover:text-foreground"
            >
              {vi ? "Bỏ chọn" : "Clear"}
            </button>
            {selected.length >= 2 ? (
              <a
                href={withLang(
                  `/models/compare?ids=${selected.map(encodeURIComponent).join(",")}`,
                  lang
                )}
                className="rounded-full bg-foreground px-4 py-1.5 text-[14px] font-medium text-background"
              >
                {vi ? "So sánh" : "Compare"}
              </a>
            ) : (
              <span className="text-[13px] text-muted-foreground">
                {vi ? "Chọn thêm 1 model" : "Pick one more"}
              </span>
            )}
          </span>
        </div>
      ) : null}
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
    <div className="mx-auto max-w-3xl pt-5 pb-10 max-sm:pt-4">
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
      <ModelsHistory key={`${lang}:${filter}`} first={data} lang={lang} />
    </div>
  );
}

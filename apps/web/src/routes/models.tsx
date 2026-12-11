import { createFileRoute } from "@tanstack/react-router";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { withLang } from "../lib/locale-url";
import {
  MODEL_RELEASES_PATH,
  MODEL_RELEASES_RSS_PATH,
  type ModelRelease,
  modelSpecs,
} from "../lib/model-releases";
import { fetchModelReleases } from "../lib/model-releases-fn";
import { EYEBROW, PAGE_LEAD, PAGE_TITLE } from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";
import type { Lang } from "../lib/types";

const MODELS_CACHE_CONTROL =
  "public, max-age=300, s-maxage=600, stale-while-revalidate=1800";

export const Route = createFileRoute("/models")({
  loader: ({ context }) => fetchModelReleases({ data: { lang: context.lang } }),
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
          ? "Model AI mới theo ngày: trọng số mở trên Hugging Face và model có API trên OpenRouter, kèm thông số nguồn công bố và tin liên quan."
          : "New AI models by day: open weights on Hugging Face and API models on OpenRouter, with the specs each source states and the stories that cover them.",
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

function ReleaseCard({ release, lang }: { release: ModelRelease; lang: Lang }) {
  const vi = lang === "vi";
  const open = release.kind === "open-weight";
  return (
    <li className="px-4 py-4">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 className="text-[calc(17px*var(--reader-font-size,1))] leading-[1.35] font-semibold tracking-[-0.01em] text-foreground">
          {release.family}
        </h3>
        <span className="text-[14px] text-muted-foreground">{release.org}</span>
        <span className={PILL}>
          {open ? (vi ? "Trọng số mở" : "Open weights") : "API"}
        </span>
      </div>
      <ul className="mt-2 space-y-1.5">
        {release.models.map((model) => {
          const specs = modelSpecs(model, lang);
          return (
            <li
              key={model.key}
              className="text-[calc(14px*var(--reader-font-size,1))] leading-[1.5] text-body"
            >
              <span className="font-medium text-foreground">{model.name}</span>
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
    </li>
  );
}

function ModelsPage() {
  const data = Route.useLoaderData();
  const lang = useLang();
  const vi = lang === "vi";
  const days = byDay(data.releases);
  return (
    <div className="mx-auto max-w-3xl pt-5 pb-10 max-sm:pt-4">
      <p className={EYEBROW}>{vi ? "Bản tin riêng" : "Custom feed"}</p>
      <h1 className={`${PAGE_TITLE} mt-1`}>
        {vi ? "Model mới phát hành" : "Model releases"}
      </h1>
      <p className={`${PAGE_LEAD} mt-2`}>
        {vi
          ? `Model mới trong ${data.days} ngày qua, theo Hugging Face và OpenRouter. Thông số là những gì nguồn công bố; ô trống nghĩa là nguồn chưa nói.`
          : `New models from the last ${data.days} days, as Hugging Face and OpenRouter list them. Specs are what each source states; a missing one means the source did not say.`}{" "}
        <a
          href={withLang(MODEL_RELEASES_RSS_PATH, lang)}
          className="text-accent hover:underline"
        >
          RSS
        </a>
      </p>
      {days.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-dashed border-border px-5 py-6 text-center text-[calc(15px*var(--reader-font-size,1))] text-muted-foreground">
          {vi
            ? "Chưa có model mới nào trong thời gian này."
            : "No new models in this window yet."}
        </p>
      ) : (
        days.map(([date, releases]) => (
          <section key={date} className="mt-6">
            <h2 className={`${EYEBROW} mb-2`}>{dayHeading(date, lang)}</h2>
            <ol className="divide-y divide-border rounded-2xl border border-border bg-card">
              {releases.map((release) => (
                <ReleaseCard key={release.id} release={release} lang={lang} />
              ))}
            </ol>
          </section>
        ))
      )}
    </div>
  );
}

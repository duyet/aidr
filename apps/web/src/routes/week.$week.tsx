import { createFileRoute } from "@tanstack/react-router";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { NotFoundPage } from "../components/NotFoundPage";
import { WeeklyPaper } from "../components/WeeklyPaper";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { absoluteSiteUrl } from "../lib/locale-url";
import { notFoundCopy } from "../lib/not-found";
import { NOT_FOUND_HEADER } from "../lib/not-found-status";
import { toEpochSeconds } from "../lib/run-items";
import { localizedPageHead, notFoundHead, type PageDates } from "../lib/seo";
import type { Lang } from "../lib/types";
import {
  formatWeekRange,
  weekCacheControl,
  weekMarkdownPath,
  weekPath,
} from "../lib/week";
import { fetchWeekEdition } from "../lib/week-fn";
import {
  isWeekEmptyIn,
  type WeekEdition,
  weekIntro,
  weekStoriesFor,
} from "../lib/week-model";
import { weeklyTitle } from "../lib/weekly-title";

type LoaderResult =
  { kind: "week"; edition: WeekEdition } | { kind: "missing"; lang: Lang };

function otherLang(lang: Lang): Lang {
  return lang === "vi" ? "en" : "vi";
}

function weekDescription(edition: WeekEdition, lang: Lang): string {
  const intro = weekIntro(edition, lang);
  if (intro) return intro.length > 200 ? `${intro.slice(0, 199)}…` : intro;
  const count = weekStoriesFor(edition, lang).length;
  const range = formatWeekRange(edition.start_date, edition.end_date, lang);
  return lang === "vi"
    ? `${count} tin AI đáng đọc nhất tuần ${range}.`
    : `The ${count} AI stories that mattered in the week of ${range}.`;
}

/** An open week is rebuilt per request, so its newest story dates it. */
function weekPageDates(edition: WeekEdition): PageDates {
  if (edition.created_at === undefined) {
    return {
      modified: Math.max(...edition.stories.map((s) => s.item.published_at)),
    };
  }
  return {
    published: toEpochSeconds(edition.created_at),
    modified: toEpochSeconds(edition.updated_at),
  };
}

export const Route = createFileRoute("/week/$week")({
  loader: async ({ params, context }): Promise<LoaderResult> => {
    const edition = await fetchWeekEdition({ data: { week: params.week } });
    if (!edition || isWeekEmptyIn(edition, context.lang)) {
      return { kind: "missing", lang: context.lang };
    }
    return { kind: "week", edition };
  },
  headers: ({ loaderData, match }): Record<string, string> => {
    if (!loaderData) return loadErrorHeaders(match.context.lang);
    if (loaderData.kind === "missing") {
      return {
        [NOT_FOUND_HEADER]: "1",
        "Cache-Control": "private, no-store",
        "Content-Language": match.context.lang,
        Vary: "Cookie, Accept-Language",
      };
    }
    const explicitLocale =
      match.search.lang !== undefined && match.search.locale === undefined;
    const provisional =
      loaderData.kind === "week" && loaderData.edition.provisional === true;
    return {
      "Cache-Control": explicitLocale
        ? provisional
          ? "public, max-age=60, s-maxage=300, stale-while-revalidate=600"
          : weekCacheControl(loaderData.edition.week, Date.now())
        : "private, no-store",
      "Content-Language": match.context.lang,
      ...(explicitLocale ? {} : { Vary: "Cookie, Accept-Language" }),
    };
  },
  head: ({ loaderData, match }) => {
    if (!loaderData) return loadErrorHead("week", match.context.lang);
    if (loaderData.kind === "missing") {
      return notFoundHead(notFoundCopy(loaderData.lang).documentTitle);
    }
    const lang = match.context.lang;
    const { edition } = loaderData;
    const range = formatWeekRange(edition.start_date, edition.end_date, lang);
    const lead = weekStoriesFor(edition, lang)[0];
    const leadImage = lead
      ? (lead.item.og_card_urls?.[lang] ??
        absoluteSiteUrl(`/api/og/${lead.item.id}.png`, lang))
      : undefined;
    const head = localizedPageHead({
      path: weekPath(edition.week),
      title:
        lang === "vi"
          ? `${weeklyTitle(lang)} số ${edition.issue} · ${range}`
          : `${weeklyTitle(lang)} No. ${edition.issue} · ${range}`,
      description: weekDescription(edition, lang),
      ...(leadImage ? { imageUrl: leadImage } : {}),
      lang,
      route: headRouteInput(match),
      dates: weekPageDates(edition),
    });
    return {
      ...head,
      meta: leadImage
        ? (head.meta ?? []).filter(
            (m) =>
              !("property" in m) ||
              (m.property !== "og:image:width" &&
                m.property !== "og:image:height")
          )
        : head.meta,
      links: [
        ...(head.links ?? []).filter(
          (link) => !link.hrefLang || !isWeekEmptyIn(edition, otherLang(lang))
        ),
        {
          rel: "alternate",
          type: "text/markdown",
          title: "Markdown",
          href: absoluteSiteUrl(weekMarkdownPath(edition.week), lang),
        },
      ],
    };
  },
  component: WeekPage,
  errorComponent: () => <LoadErrorPage subject="week" />,
});

function WeekPage() {
  const data = Route.useLoaderData();
  const lang = useLang();
  if (data.kind === "missing") return <NotFoundPage />;
  return <WeeklyPaper edition={data.edition} lang={lang} />;
}

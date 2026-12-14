import { createFileRoute } from "@tanstack/react-router";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { NotFoundPage } from "../components/NotFoundPage";
import { PaperFeature } from "../components/papers/PaperCard";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { notFoundCopy } from "../lib/not-found";
import { NOT_FOUND_HEADER } from "../lib/not-found-status";
import {
  type PaperOfDay,
  paperExplainerFor,
  paperPath,
  paperTitleFor,
} from "../lib/paper";
import { PAPERS_CACHE_CONTROL } from "../lib/paper-api";
import type { PaperCard } from "../lib/paper-board";
import { localizedPageHead, notFoundHead } from "../lib/seo";
import type { Lang } from "../lib/types";

type LoaderResult =
  | { kind: "paper"; paper: PaperOfDay; card: PaperCard | null }
  | { kind: "missing"; lang: Lang };

export const Route = createFileRoute("/papers/$date")({
  loaderDeps: ({ search }) => ({ lang: search.lang }),
  loader: async ({ params, context, deps }): Promise<LoaderResult> => {
    const { fetchPaperDay } = await import("../lib/paper-fn");
    const lang =
      deps.lang === "vi" || deps.lang === "en" ? deps.lang : context.lang;
    const day = await fetchPaperDay({ data: { date: params.date, lang } });
    return day
      ? { kind: "paper", paper: day.paper, card: day.card }
      : { kind: "missing", lang: context.lang };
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
    return {
      "Cache-Control": explicitLocale
        ? PAPERS_CACHE_CONTROL
        : "private, no-store",
      "Content-Language": match.context.lang,
      ...(explicitLocale ? {} : { Vary: "Cookie, Accept-Language" }),
    };
  },
  head: ({ loaderData, match }) => {
    const lang = match.context.lang;
    if (!loaderData) return loadErrorHead("papers", lang);
    if (loaderData.kind === "missing") {
      return notFoundHead(notFoundCopy(loaderData.lang).documentTitle);
    }
    const { paper } = loaderData;
    const explainer = paperExplainerFor(paper, lang);
    return localizedPageHead({
      path: paperPath(paper.date),
      title: `${paperTitleFor(paper, lang)} | ${lang === "vi" ? "Bài báo của ngày" : "Paper of the day"} | AI;DR`,
      description:
        explainer?.tldr ??
        (lang === "vi"
          ? "Bài báo nghiên cứu AI của ngày trên AI;DR."
          : "The AI research paper of the day on AI;DR."),
      lang,
      route: headRouteInput(match),
    });
  },
  component: PaperPage,
  errorComponent: () => <LoadErrorPage subject="papers" />,
});

function PaperPage() {
  const data = Route.useLoaderData();
  const lang = useLang();
  if (data.kind === "missing") return <NotFoundPage />;
  return (
    <div className="mx-auto w-full max-w-[1080px] pt-5 pb-12 max-sm:pt-4">
      <PaperFeature
        pick={data.paper}
        card={data.card}
        lang={lang}
        open
        headingLevel="h1"
      />
    </div>
  );
}

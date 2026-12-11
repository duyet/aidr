import { createFileRoute } from "@tanstack/react-router";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { NotFoundPage } from "../components/NotFoundPage";
import { PaperOfDayView } from "../components/paper/PaperOfDayView";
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
import { localizedPageHead, notFoundHead } from "../lib/seo";
import type { Lang } from "../lib/types";

type LoaderResult =
  | { kind: "paper"; paper: PaperOfDay }
  | { kind: "missing"; lang: Lang };

export const Route = createFileRoute("/papers/$date")({
  // Imported on demand so the server fn stub stays out of the entry chunk
  // of every page.
  loader: async ({ params, context }): Promise<LoaderResult> => {
    const { fetchPaper } = await import("../lib/paper-fn");
    const paper = await fetchPaper({ data: { date: params.date } });
    return paper
      ? { kind: "paper", paper }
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
    <div className="mx-auto max-w-5xl pt-5 pb-12 max-sm:pt-4">
      <PaperOfDayView paper={data.paper} lang={lang} />
    </div>
  );
}

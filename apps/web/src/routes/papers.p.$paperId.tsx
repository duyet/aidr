import { createFileRoute } from "@tanstack/react-router";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { NotFoundPage } from "../components/NotFoundPage";
import { PaperOpenBody } from "../components/papers/PaperCard";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { notFoundCopy } from "../lib/not-found";
import { NOT_FOUND_HEADER } from "../lib/not-found-status";
import { rankedPaperPath } from "../lib/paper";
import { PAPERS_CACHE_CONTROL } from "../lib/paper-api";
import type { PaperCard } from "../lib/paper-board";
import { localizedPageHead, notFoundHead } from "../lib/seo";
import type { Lang } from "../lib/types";

type LoaderResult =
  { kind: "paper"; card: PaperCard } | { kind: "missing"; lang: Lang };

export const Route = createFileRoute("/papers/p/$paperId")({
  loaderDeps: ({ search }) => ({ lang: search.lang }),
  loader: async ({ params, context, deps }): Promise<LoaderResult> => {
    const { fetchRankedPaper } = await import("../lib/paper-fn");
    const lang =
      deps.lang === "vi" || deps.lang === "en" ? deps.lang : context.lang;
    const card = await fetchRankedPaper({
      data: { paperId: params.paperId, lang },
    });
    return card
      ? { kind: "paper", card }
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
    const { card } = loaderData;
    return localizedPageHead({
      path: rankedPaperPath(card.paper_id),
      title: `${card.title} | ${lang === "vi" ? "Bài báo" : "Paper"} | AI;DR`,
      description:
        lang === "vi"
          ? "Các slide, nguồn và xu hướng của bài báo trên AI;DR."
          : "Slides, sources and trend for this paper on AI;DR.",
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
  const { card } = data;
  return (
    <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6 pt-5 pb-12 max-sm:pt-4">
      <h1 className="text-balance text-[clamp(22px,3vw,28px)] font-bold leading-[1.15] tracking-[-0.02em] text-foreground">
        {card.title}
      </h1>
      <PaperOpenBody card={card} lang={lang} idPrefix={`fc-${card.paper_id}`} />
    </div>
  );
}

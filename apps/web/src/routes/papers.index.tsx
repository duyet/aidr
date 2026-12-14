import { createFileRoute } from "@tanstack/react-router";
import { LoadErrorPage } from "../components/LoadErrorPage";
import {
  formatPaperDate,
  PaperOfDayView,
} from "../components/paper/PaperOfDayView";
import { PaperThumb } from "../components/paper/PaperThumb";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { withLang } from "../lib/locale-url";
import { EYEBROW, SECTION_TITLE } from "../lib/page-style";
import {
  PAPERS_INDEX_PATH,
  paperExplainerFor,
  paperPath,
  paperTitleFor,
} from "../lib/paper";
import { PAPERS_CACHE_CONTROL } from "../lib/paper-api";
import { localizedPageHead } from "../lib/seo";

export const Route = createFileRoute("/papers/")({
  loader: async () => {
    const { fetchPapers } = await import("../lib/paper-fn");
    return { papers: await fetchPapers() };
  },
  headers: ({ loaderData, match }): Record<string, string> => {
    if (!loaderData) return loadErrorHeaders(match.context.lang);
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
    return localizedPageHead({
      path: PAPERS_INDEX_PATH,
      title:
        lang === "vi"
          ? "Bài báo AI của ngày | AI;DR"
          : "AI paper of the day | AI;DR",
      description:
        lang === "vi"
          ? "Mỗi ngày một bài báo nghiên cứu AI, được giải thích bằng một sơ đồ: vấn đề, ý tưởng, cách hoạt động, kết quả và giới hạn."
          : "One AI research paper a day, explained as a diagram: the problem, the idea, how it works, the result and its limits.",
      lang,
      route: headRouteInput(match),
    });
  },
  component: PapersPage,
  errorComponent: () => <LoadErrorPage subject="papers" />,
});

function PapersPage() {
  const { papers } = Route.useLoaderData();
  const lang = useLang();
  const vi = lang === "vi";
  const [latest, ...earlier] = papers;
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 pt-5 pb-12 max-sm:pt-4">
      {latest ? (
        <PaperOfDayView paper={latest} lang={lang} />
      ) : (
        <p className="rounded-2xl border border-dashed border-border px-5 py-8 text-center text-muted-foreground">
          {vi
            ? "Bài báo đầu tiên sẽ có vào 7:30 sáng mai (giờ Việt Nam)."
            : "The first paper lands at 07:30 ICT tomorrow."}
        </p>
      )}
      {earlier.length > 0 ? (
        <section
          aria-labelledby="earlier-papers"
          className="flex flex-col gap-3"
        >
          <h2 id="earlier-papers" className={SECTION_TITLE}>
            {vi ? "Các ngày trước" : "Earlier papers"}
          </h2>
          <ul className="flex flex-col">
            {earlier.map((paper) => {
              const explainer = paperExplainerFor(paper, lang);
              return (
                <li
                  key={paper.date}
                  className="border-t border-border first:border-t-0"
                >
                  <a
                    href={withLang(paperPath(paper.date), lang)}
                    className="group flex items-start gap-4 rounded-lg px-1 py-3 hover:bg-muted"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className={`${EYEBROW} tabular-nums`}>
                        {formatPaperDate(paper.date, lang)}
                      </span>
                      <span className="text-[calc(16px*var(--reader-font-size,1))] font-medium leading-[1.35] text-foreground group-hover:text-accent">
                        {paperTitleFor(paper, lang)}
                      </span>
                      {explainer ? (
                        <span className="line-clamp-2 text-[calc(14px*var(--reader-font-size,1))] leading-[1.5] text-muted-foreground">
                          {explainer.tldr}
                        </span>
                      ) : null}
                    </span>
                    <PaperThumb
                      src={paper.thumbnail_url}
                      title={paper.title}
                      paperId={paper.paper_id}
                      className="w-28 shrink-0 sm:w-40"
                    />
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

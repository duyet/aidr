import { createFileRoute } from "@tanstack/react-router";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { PaperThumb } from "../components/paper/PaperThumb";
import { PAPERS_COPY } from "../components/papers/copy";
import { Quadrant } from "../components/papers/Figures";
import {
  formatPaperDate,
  PaperCard,
  PaperFeature,
} from "../components/papers/PaperCard";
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
import { QUADRANT_MIN_POINTS } from "../lib/paper-board";
import { localizedPageHead } from "../lib/seo";

export const Route = createFileRoute("/papers/")({
  loaderDeps: ({ search }) => ({ lang: search.lang }),
  loader: async ({ context, deps }) => {
    const { fetchPaperBoard } = await import("../lib/paper-fn");
    const lang =
      deps.lang === "vi" || deps.lang === "en" ? deps.lang : context.lang;
    return { board: await fetchPaperBoard({ data: { lang } }), lang };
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
          ? "Bài báo AI đang được chú ý. Mỗi bài bắt đầu bằng sơ đồ, rồi đến slide, thẻ ghi nhớ, nguồn và xu hướng."
          : "The AI papers people are talking about. Each one starts with a diagram, then the slides, flash cards, sources and trend.",
      lang,
      route: headRouteInput(match),
    });
  },
  component: PapersPage,
  errorComponent: () => <LoadErrorPage subject="papers" />,
});

function PapersPage() {
  const { board } = Route.useLoaderData();
  const lang = useLang();
  const t = PAPERS_COPY[lang];
  const marked = new Set(
    [
      board.pick?.paper_id,
      ...board.cards.slice(0, 3).map((c) => c.paper_id),
    ].filter((id): id is string => typeof id === "string")
  );
  return (
    <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-9 pt-5 pb-12 max-sm:pt-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-[clamp(28px,4vw,34px)] font-bold leading-[1.1] tracking-[-0.025em] text-foreground">
          {t.title}
        </h1>
        <p className="text-[15px] text-muted-foreground">{t.lede}</p>
      </header>
      {board.pick ? (
        <PaperFeature pick={board.pick} card={board.pickCard} lang={lang} />
      ) : (
        <p className="rounded-2xl border border-dashed border-border px-5 py-8 text-center text-muted-foreground">
          {t.empty}
        </p>
      )}
      {board.cards.length > 0 ? (
        <section
          aria-labelledby="ranked-papers"
          className="flex flex-col gap-3.5"
        >
          <h2 id="ranked-papers" className={SECTION_TITLE}>
            {t.ranked}{" "}
            <span className="font-normal text-muted-foreground tabular-nums">
              {board.cards.length}
            </span>
          </h2>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {board.cards.map((card) => (
              <PaperCard key={card.paper_id} card={card} lang={lang} />
            ))}
          </div>
        </section>
      ) : null}
      {board.quadrant.length >= QUADRANT_MIN_POINTS ? (
        <section
          aria-labelledby="papers-quadrant"
          className="flex flex-col gap-3"
        >
          <h2 id="papers-quadrant" className={SECTION_TITLE}>
            {t.quadrant}
          </h2>
          <Quadrant points={board.quadrant} highlight={marked} lang={lang} />
        </section>
      ) : null}
      {board.earlier.length > 0 ? (
        <section
          aria-labelledby="earlier-papers"
          className="flex flex-col gap-3"
        >
          <h2 id="earlier-papers" className={SECTION_TITLE}>
            {t.earlier}
          </h2>
          <ul className="flex flex-col">
            {board.earlier.map((paper) => {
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

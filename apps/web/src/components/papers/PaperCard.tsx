import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { withLang } from "../../lib/locale-url";
import {
  type PaperOfDay,
  paperExplainerFor,
  paperPath,
  paperTitleFor,
} from "../../lib/paper";
import {
  type PaperCard as Card,
  leadSlideIndex,
  numberHighlight,
} from "../../lib/paper-board";
import type { Slide, Visual } from "../../lib/paper-deck";
import { storyPath } from "../../lib/slug";
import type { Lang } from "../../lib/types";
import { PaperDiagram } from "../paper/PaperDiagram";
import { PaperFigure } from "../paper/PaperFigure";
import { PaperThumb } from "../paper/PaperThumb";
import { PAPERS_COPY } from "./copy";
import { FlashCards, Slides } from "./DeckParts";
import { DeckVisual, NumberHighlight, Rich } from "./DeckVisual";
import { ConceptMap, Lineage, SourceGraph, TrendSpark } from "./Figures";

export function formatPaperDate(date: string, lang: Lang): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(
    lang === "vi" ? "vi-VN" : "en-US",
    {
      timeZone: "UTC",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }
  );
}

function authorLine(authors: string[], lang: Lang): string | null {
  if (authors.length === 0) return null;
  const shown = authors.slice(0, 3).join(", ");
  if (authors.length <= 3) return shown;
  return lang === "vi" ? `${shown} và cộng sự` : `${shown} et al.`;
}

function whyPicked(paper: PaperOfDay, lang: Lang): string {
  const { upvotes, mentions, importance } = paper.signals;
  const vi = lang === "vi";
  const parts = [
    upvotes > 0
      ? vi
        ? `${upvotes} lượt bình chọn trên Hugging Face`
        : `${upvotes} upvotes on Hugging Face`
      : null,
    mentions > 1
      ? vi
        ? `${mentions} nguồn nhắc tới`
        : `${mentions} sources`
      : null,
    importance > 0
      ? vi
        ? `độ quan trọng ${importance}/10`
        : `importance ${importance}/10`
      : null,
  ].filter(Boolean);
  const lead = vi ? "Được chọn vì" : "Picked for";
  return parts.length > 0 ? `${lead} ${parts.join(" · ")}.` : "";
}

const SUMMARY =
  "cursor-pointer list-none [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function shortName(title: string): string {
  return title.split(":")[0].trim();
}

function leadSlide(card: Card): Slide | null {
  const index = leadSlideIndex(card.deck);
  return card.deck && index !== null ? card.deck.slides[index] : null;
}

/** The open/close pill inside a summary; CSS picks the word from the details state. */
function Toggle({
  open,
  close,
  quiet,
}: {
  open: string;
  close: string;
  quiet?: boolean;
}) {
  return (
    <span
      className={`inline-flex w-fit items-center rounded-full px-3.5 py-1.5 text-[13px] font-semibold ${quiet ? "border border-border text-foreground" : "bg-primary text-primary-foreground"}`}
    >
      <span className="group-open:hidden">{open}</span>
      <span className="hidden group-open:inline">{close}</span>
    </span>
  );
}

function Meta({
  card,
  lang,
  children,
}: {
  card: Card;
  lang: Lang;
  children?: ReactNode;
}) {
  const t = PAPERS_COPY[lang];
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
      {card.facts?.org ? <span>{card.facts.org}</span> : null}
      <span className="tabular-nums">{t.upvotes(card.upvotes)}</span>
      {card.deck ? <span>{t.slideCount(card.deck.slides.length)}</span> : null}
      {card.models > 0 ? <span>{t.modelCount(card.models)}</span> : null}
      {children}
      <TrendSpark points={card.trend} lang={lang} />
    </p>
  );
}

/** What opens under a paper: slides, the number, flash cards, concept map, sources and lineage. */
export function PaperOpenBody({
  card,
  lang,
  idPrefix,
  fallback,
  link = true,
}: {
  card: Card;
  lang: Lang;
  idPrefix: string;
  fallback?: ReactNode;
  link?: boolean;
}) {
  const t = PAPERS_COPY[lang];
  const name = shortName(card.title);
  const highlight = numberHighlight(
    card.deck?.slides.find((s) => s.visual.kind === "bars")?.visual ?? null
  );
  return (
    <div className="flex flex-col gap-7">
      {card.deck ? (
        <>
          <Slides deck={card.deck} lang={lang} />
          {highlight ? (
            <div className="max-w-xl">
              <NumberHighlight value={highlight} lang={lang} />
            </div>
          ) : null}
          <FlashCards deck={card.deck} lang={lang} idPrefix={idPrefix} />
        </>
      ) : (
        <>
          <p
            data-deck-state={card.deck_elsewhere ? "other-language" : "missing"}
            className="rounded-xl border border-dashed border-border px-4 py-3 text-[14px] text-muted-foreground"
          >
            {card.deck_elsewhere ? t.deckElsewhere : t.noDeck}
          </p>
          {fallback}
        </>
      )}
      {card.deck || card.facts ? (
        <div className="grid gap-7 md:grid-cols-2">
          {card.deck ? (
            <ConceptMap deck={card.deck} name={name} lang={lang} />
          ) : null}
          {card.facts ? (
            <SourceGraph
              facts={card.facts}
              stories={card.stories}
              name={name}
              upvotes={card.upvotes}
              lang={lang}
            />
          ) : null}
          {card.facts ? <Lineage facts={card.facts} lang={lang} /> : null}
        </div>
      ) : null}
      {link ? (
        <p className="flex flex-wrap gap-2">
          <a
            href={card.paper_url}
            target="_blank"
            rel="noopener"
            className="chip"
          >
            {`arXiv ${card.paper_id}`}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </a>
        </p>
      ) : null}
    </div>
  );
}

/**
 * The picture a paper opens with: the deck's figure when there is one, else
 * the paper's thumbnail (its figure, the Hugging Face card or the repo card),
 * else a tile of its initials. A paper with no deck is the usual case until
 * the deck writer runs, so this panel is never empty.
 */
function LeadPanel({
  figure,
  thumb,
  lang,
  large,
}: {
  figure: Visual | null;
  thumb: { src: string | null; title: string; paperId: string | null };
  lang: Lang;
  large?: boolean;
}) {
  if (figure)
    return (
      <div
        className={`flex flex-col justify-center bg-muted ${large ? "p-5 sm:p-7" : "min-h-44 p-4"}`}
      >
        <DeckVisual
          visual={figure}
          lang={lang}
          caption={large}
          compact={!large}
        />
      </div>
    );
  return (
    <div className={`bg-muted ${large ? "p-5 sm:p-7" : "p-3"}`}>
      <PaperThumb
        src={thumb.src}
        title={thumb.title}
        paperId={thumb.paperId}
        className="w-full"
      />
    </div>
  );
}

/** One ranked paper. It opens in place (details and summary), with no script. */
export function PaperCard({ card, lang }: { card: Card; lang: Lang }) {
  const t = PAPERS_COPY[lang];
  const slide = leadSlide(card);
  const openable = card.deck !== null || card.facts !== null;
  const summary = (
    <>
      <LeadPanel
        figure={slide?.visual ?? null}
        thumb={{
          src: card.thumbnail_url,
          title: card.title,
          paperId: card.paper_id,
        }}
        lang={lang}
      />
      <div className="flex flex-col gap-1.5 px-4 pt-3.5 pb-4">
        <p className="flex flex-wrap items-center gap-x-2 text-[11.5px] font-semibold text-accent">
          {card.rank ? (
            <span className="font-mono tabular-nums text-muted-foreground">
              {t.rank(card.rank)}
            </span>
          ) : null}
          {slide ? (
            <span>{`${t.section[slide.section]} · ${slide.title}`}</span>
          ) : null}
        </p>
        <h3 className="text-balance text-[16px] font-semibold leading-[1.3] tracking-[-0.01em] text-foreground">
          {card.title}
        </h3>
        {slide && card.deck ? (
          <p className="line-clamp-3 text-pretty text-[13.5px] leading-[1.45] text-body">
            <Rich text={slide.idea} glossary={card.deck.glossary} />
          </p>
        ) : null}
        <Meta card={card} lang={lang} />
        {openable ? (
          <span className="pt-1">
            <Toggle
              open={card.deck ? t.open : t.openFacts}
              close={t.close}
              quiet
            />
          </span>
        ) : null}
      </div>
    </>
  );
  if (!openable)
    return (
      <article
        data-paper={card.paper_id}
        className="overflow-hidden rounded-xl border border-border bg-card"
      >
        {summary}
        <p className="px-4 pb-4">
          <a
            href={card.paper_url}
            target="_blank"
            rel="noopener"
            className="chip"
          >
            {`arXiv ${card.paper_id}`}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </a>
        </p>
      </article>
    );
  return (
    <details
      data-paper={card.paper_id}
      className="group overflow-hidden rounded-xl border border-border bg-card open:col-span-full"
    >
      <summary className={SUMMARY}>{summary}</summary>
      <div className="border-t border-border px-4 py-5">
        <PaperOpenBody
          card={card}
          lang={lang}
          idPrefix={`fc-${card.paper_id}`}
        />
      </div>
    </details>
  );
}

/** The paper of the day: its figure beside its title, opening into the whole deck. */
export function PaperFeature({
  pick,
  card,
  lang,
  open = false,
  headingLevel = "h2",
}: {
  pick: PaperOfDay;
  card: Card | null;
  lang: Lang;
  open?: boolean;
  headingLevel?: "h1" | "h2";
}) {
  const t = PAPERS_COPY[lang];
  const Heading = headingLevel;
  const explainer = paperExplainerFor(pick, lang);
  const slide = card ? leadSlide(card) : null;
  const figure = slide?.visual ?? null;
  const oldFigure = !figure && explainer?.figure ? explainer.figure : null;
  // The summary already draws the diagram; the open body must not repeat it.
  const bodyExplainer =
    explainer && oldFigure ? { ...explainer, figure: undefined } : explainer;
  const authors = authorLine(pick.authors, lang);
  const why = whyPicked(pick, lang);
  const vi = lang === "vi";
  return (
    <details
      open={open}
      data-pick={pick.date}
      className="group rounded-2xl border border-border bg-card"
    >
      <summary
        className={`${SUMMARY} grid overflow-hidden rounded-2xl group-open:rounded-b-none md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]`}
      >
        {figure ? (
          <LeadPanel
            figure={figure}
            thumb={{ src: null, title: pick.title, paperId: pick.paper_id }}
            lang={lang}
            large
          />
        ) : oldFigure ? (
          <div className="bg-muted p-4 sm:p-6 [&_figure]:border-0 [&_figure]:bg-transparent [&_figure]:p-0">
            <PaperFigure figure={oldFigure} lang={lang} />
          </div>
        ) : (
          <LeadPanel
            figure={null}
            thumb={{
              src: card?.thumbnail_url ?? pick.thumbnail_url,
              title: pick.title,
              paperId: pick.paper_id,
            }}
            lang={lang}
            large
          />
        )}
        <div className="flex flex-col items-start gap-2.5 p-5 sm:p-7">
          <span className="rounded-full bg-signal px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-signal-ink">
            {t.pickBadge}
          </span>
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[12px] text-muted-foreground">
            <time dateTime={pick.date}>{formatPaperDate(pick.date, lang)}</time>
            <span>
              {lang === "vi"
                ? "Bản thảo, chưa bình duyệt"
                : "Preprint, not peer reviewed"}
            </span>
          </p>
          <Heading className="text-balance text-[clamp(22px,3vw,28px)] font-bold leading-[1.15] tracking-[-0.02em] text-foreground">
            {paperTitleFor(pick, lang)}
          </Heading>
          {authors ? (
            <p className="text-[13.5px] text-muted-foreground">{authors}</p>
          ) : null}
          {slide && card?.deck ? (
            <p className="text-pretty text-[16px] leading-[1.45] text-body">
              <Rich text={slide.idea} glossary={card.deck.glossary} />
            </p>
          ) : explainer ? (
            <p className="text-pretty text-[16px] leading-[1.45] text-body">
              {explainer.tldr}
            </p>
          ) : null}
          {card ? (
            <Meta card={card} lang={lang}>
              {card.deck ? (
                <span>{t.termCount(card.deck.glossary.length)}</span>
              ) : null}
            </Meta>
          ) : null}
          <span className="pt-1">
            <Toggle open={card?.deck ? t.open : t.openFacts} close={t.close} />
          </span>
        </div>
      </summary>
      <div className="flex flex-col gap-6 border-t border-border px-4 py-5 sm:px-7">
        {card ? (
          <PaperOpenBody
            card={card}
            lang={lang}
            idPrefix={`fc-pick-${pick.date}`}
            link={false}
            fallback={
              bodyExplainer ? (
                <PaperDiagram explainer={bodyExplainer} lang={lang} />
              ) : null
            }
          />
        ) : bodyExplainer ? (
          <PaperDiagram explainer={bodyExplainer} lang={lang} />
        ) : null}
        <p className="flex flex-wrap gap-2">
          <a
            href={pick.paper_url}
            target="_blank"
            rel="noopener"
            className="chip"
          >
            {pick.paper_id ? `arXiv ${pick.paper_id}` : t.readPaper}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </a>
          <a href={withLang(paperPath(pick.date), lang)} className="chip">
            {formatPaperDate(pick.date, lang)}
          </a>
          <a href={storyPath({ id: pick.item_id }, lang)} className="chip">
            {t.storyLink}
          </a>
        </p>
        <footer className="flex flex-col gap-1 text-[12.5px] leading-[1.55] text-muted-foreground">
          {why ? <p>{why}</p> : null}
          <p>
            {card?.deck
              ? t.aiNote
              : vi
                ? "AI viết phần giải thích chỉ từ tiêu đề và tóm tắt (abstract) của bài báo; câu nào có con số không có trong tóm tắt đều bị loại. Sơ đồ do AI;DR vẽ. Toàn văn và hình ảnh thuộc về nhóm tác giả."
                : "An AI wrote this explanation from the paper's title and abstract only, and any number the abstract does not state is rejected. The diagram is drawn by AI;DR. The full text and figures belong to the authors."}
          </p>
        </footer>
      </div>
    </details>
  );
}

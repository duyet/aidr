import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { withLang } from "../../lib/locale-url";
import {
  type PaperOfDay,
  paperExplainerFor,
  paperPath,
  paperTitleFor,
  rankedPaperPath,
  readableAbstract,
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
import { PaperThumb } from "../paper/PaperThumb";
import { PAPERS_COPY } from "./copy";
import { FlashCards, Slides } from "./DeckParts";
import { DeckVisual, NumberHighlight, Rich } from "./DeckVisual";
import { ConceptMap, Lineage, SourceGraph, TrendSpark } from "./Figures";
import { FindingFigure } from "./FindingFigure";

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

function shortName(title: string): string {
  return title.split(":")[0].trim();
}

function leadSlide(card: Card): Slide | null {
  const index = leadSlideIndex(card.deck);
  return card.deck && index !== null ? card.deck.slides[index] : null;
}

function Cue({ label, quiet }: { label: string; quiet?: boolean }) {
  return (
    <span
      className={`inline-flex w-fit items-center rounded-full px-3.5 py-1.5 text-[13px] font-semibold ${quiet ? "border border-border text-foreground" : "bg-primary text-primary-foreground"}`}
    >
      {label}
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

/** Slides, the number, flash cards, concept map, sources and lineage for one paper. */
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
      {/* The paper of the day shows its finding beside the title instead. */}
      {link && card.finding ? (
        <FindingFigure finding={card.finding} lang={lang} />
      ) : null}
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

const CARD_LINK =
  "overflow-hidden rounded-xl border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const FEATURE_FACE =
  "grid overflow-hidden md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]";

/** One ranked paper. The card links to its page. */
export function PaperCard({ card, lang }: { card: Card; lang: Lang }) {
  const t = PAPERS_COPY[lang];
  const slide = leadSlide(card);
  const readable = card.deck !== null || card.facts !== null;
  return (
    <a
      href={withLang(rankedPaperPath(card.paper_id), lang)}
      data-paper={card.paper_id}
      className={CARD_LINK}
    >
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
        {readable ? (
          <span className="pt-1">
            <Cue label={card.deck ? t.open : t.openFacts} quiet />
          </span>
        ) : null}
      </div>
    </a>
  );
}

function PaperAbstract({ text }: { text: string }) {
  const body = readableAbstract(text);
  if (!body) return null;
  return (
    <section data-paper-abstract className="flex flex-col gap-1.5 pt-1">
      <h2 className="text-[13px] font-semibold text-muted-foreground">
        Abstract
      </h2>
      <p className="text-pretty text-[calc(15.5px*var(--reader-font-size,1))] leading-[1.55] text-body">
        {body}
      </p>
    </section>
  );
}

function FeatureFace({
  pick,
  card,
  lang,
  headingLevel,
  cue,
  showAbstract = false,
}: {
  pick: PaperOfDay;
  card: Card | null;
  lang: Lang;
  headingLevel: "h1" | "h2";
  cue: boolean;
  /** The paper page only. The board card stays a short link. */
  showAbstract?: boolean;
}) {
  const t = PAPERS_COPY[lang];
  const Heading = headingLevel;
  const explainer = paperExplainerFor(pick, lang);
  const slide = card ? leadSlide(card) : null;
  const figure = slide?.visual ?? null;
  const authors = authorLine(pick.authors, lang);
  return (
    <>
      {card?.finding ? (
        <div className="bg-muted p-5 sm:p-7">
          <FindingFigure finding={card.finding} lang={lang} />
        </div>
      ) : figure ? (
        <LeadPanel
          figure={figure}
          thumb={{ src: null, title: pick.title, paperId: pick.paper_id }}
          lang={lang}
          large
        />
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
        {showAbstract ? <PaperAbstract text={pick.abstract} /> : null}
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
        {cue ? (
          <span className="pt-1">
            <Cue label={card?.deck ? t.open : t.openFacts} />
          </span>
        ) : null}
      </div>
    </>
  );
}

function FeatureBody({
  pick,
  card,
  lang,
}: {
  pick: PaperOfDay;
  card: Card | null;
  lang: Lang;
}) {
  const t = PAPERS_COPY[lang];
  const explainer = paperExplainerFor(pick, lang);
  const why = whyPicked(pick, lang);
  const vi = lang === "vi";
  return (
    <div className="flex flex-col gap-6 border-t border-border px-4 py-5 sm:px-7">
      {card ? (
        <PaperOpenBody
          card={card}
          lang={lang}
          idPrefix={`fc-pick-${pick.date}`}
          link={false}
          fallback={
            explainer ? (
              <PaperDiagram explainer={explainer} lang={lang} />
            ) : null
          }
        />
      ) : explainer ? (
        <PaperDiagram explainer={explainer} lang={lang} />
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
              ? "AI viết phần giải thích chỉ từ tiêu đề và abstract của bài báo. Phần kiểm tra loại câu nào có số mà abstract không nêu. AI;DR vẽ sơ đồ. Toàn văn và hình ảnh thuộc về các tác giả."
              : "An AI wrote this explanation from the paper's title and abstract only. The check rejects any number the abstract does not state. AI;DR draws the diagram. The full text and the figures belong to the authors."}
        </p>
      </footer>
    </div>
  );
}

/** The paper of the day. The card links to that day's page. */
export function PaperFeature({
  pick,
  card,
  lang,
  headingLevel = "h2",
}: {
  pick: PaperOfDay;
  card: Card | null;
  lang: Lang;
  headingLevel?: "h1" | "h2";
}) {
  return (
    <a
      href={withLang(paperPath(pick.date), lang)}
      data-pick={pick.date}
      className={`${FEATURE_FACE} rounded-2xl border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`}
    >
      <FeatureFace
        pick={pick}
        card={card}
        lang={lang}
        headingLevel={headingLevel}
        cue
      />
    </a>
  );
}

/** One day's paper, with its explainer, slides, facts and sources. */
export function PaperDetail({
  pick,
  card,
  lang,
}: {
  pick: PaperOfDay;
  card: Card | null;
  lang: Lang;
}) {
  return (
    <article
      data-pick={pick.date}
      className="rounded-2xl border border-border bg-card"
    >
      <div className={`${FEATURE_FACE} rounded-t-2xl`}>
        <FeatureFace
          pick={pick}
          card={card}
          lang={lang}
          headingLevel="h1"
          cue={false}
          showAbstract
        />
      </div>
      <FeatureBody pick={pick} card={card} lang={lang} />
    </article>
  );
}

import { useEffect, useRef } from "react";
import type { Deck } from "../../lib/paper-deck";
import type { Lang } from "../../lib/types";
import { PAPERS_COPY } from "./copy";
import { DeckVisual, Rich } from "./DeckVisual";

const SHY = "\u00AD";

/**
 * Marks where a long unbroken word may break, so a narrow card breaks it with
 * a hyphen ("Coding2-Anything") and never mid-word without one. Breaks go at a
 * lower-to-upper or letter-to-digit change first, then inside any piece that
 * is still longer than 8 characters.
 */
export function softHyphens(text: string): string {
  return text
    .split(/(\s+|-)/)
    .map((token) => {
      if (token.length <= 10) return token;
      const pieces = token
        .replace(/(?<=\p{Ll})(?=[\p{Lu}\d])|(?<=\d)(?=\p{L})/gu, SHY)
        .split(SHY);
      return pieces
        .map((piece) => {
          if (piece.length <= 8) return piece;
          const parts = Math.ceil(piece.length / 7);
          const size = Math.ceil(piece.length / parts);
          const chunks: string[] = [];
          for (let i = 0; i < piece.length; i += size)
            chunks.push(piece.slice(i, i + size));
          return chunks.join(SHY);
        })
        .join(SHY);
    })
    .join("");
}

export const PART_TITLE = "text-[15px] font-semibold text-foreground";
export const PART_HINT = "text-[12.5px] text-muted-foreground";

/**
 * Slides differ in height, and a scroller is as tall as its tallest child, so
 * the shorter slides would leave a blank block under them. Once the page runs,
 * the strip is cut to the tallest slide that is more than half in view, so a
 * visible slide is never clipped; without
 * script it stays as tall as the tallest slide, which is only extra space.
 */
function useFitActiveSlide(strip: React.RefObject<HTMLOListElement | null>) {
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      const view = el.getBoundingClientRect();
      let tallest = 0;
      for (const slide of el.children as HTMLCollectionOf<HTMLElement>) {
        const box = slide.getBoundingClientRect();
        const seen =
          Math.min(box.right, view.right) - Math.max(box.left, view.left);
        if (seen > box.width / 2)
          tallest = Math.max(tallest, slide.offsetHeight);
      }
      if (tallest)
        el.style.height = `${tallest + Number.parseFloat(getComputedStyle(el).paddingBottom)}px`;
    };
    const queue = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    el.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    const sizes =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(queue);
    for (const slide of el.children) sizes?.observe(slide);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      sizes?.disconnect();
      el.style.height = "";
    };
  }, [strip]);
}

/** Every slide in the HTML, side by side with scroll snap. */
export function Slides({ deck, lang }: { deck: Deck; lang: Lang }) {
  const t = PAPERS_COPY[lang];
  const n = deck.slides.length;
  const strip = useRef<HTMLOListElement>(null);
  useFitActiveSlide(strip);
  return (
    <section className="flex flex-col gap-3" aria-label={t.slides}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h3 className={PART_TITLE}>{t.slides}</h3>
        <span className={PART_HINT}>{t.slidesHint}</span>
      </header>
      <ol
        ref={strip}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the scroller must take keyboard focus to scroll with arrow keys
        tabIndex={0}
        className="-mx-4 grid scroll-mb-24 snap-x snap-mandatory min-[700px]:scroll-mb-0 auto-cols-[86%] grid-flow-col items-start gap-3 overflow-x-auto overflow-y-hidden px-4 pb-3 motion-safe:transition-[height] sm:auto-cols-[minmax(320px,32%)] print:h-auto! print:grid-flow-row print:auto-cols-auto"
      >
        {deck.slides.map((slide, i) => (
          <li
            key={slide.section}
            data-slide={slide.section}
            className="flex snap-start flex-col gap-2.5 rounded-xl border border-border bg-card p-4"
          >
            <p className="flex items-center gap-2 text-[12px]">
              <span className="rounded-md bg-signal px-1.5 py-px font-mono text-[11px] tabular-nums text-signal-ink">
                {i + 1} / {n}
              </span>
              <span className="font-semibold text-muted-foreground">
                {t.section[slide.section]}
              </span>
            </p>
            <h4 className="text-balance text-[17px] font-bold leading-[1.2] tracking-[-0.015em] text-foreground">
              {slide.title}
            </h4>
            <p className="text-pretty text-[13.5px] leading-[1.5] text-body">
              <Rich text={slide.lede} glossary={deck.glossary} />
            </p>
            <div className="rounded-lg bg-muted p-3">
              <DeckVisual visual={slide.visual} lang={lang} />
            </div>
            <p className="rounded-lg bg-[color-mix(in_srgb,var(--heat-4)_12%,var(--card))] px-2.5 py-2 text-[13px] leading-[1.45] text-foreground">
              <b className="mb-0.5 block text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                {t.idea}
              </b>
              <Rich text={slide.idea} glossary={deck.glossary} />
            </p>
            <p className="text-[13px] leading-[1.45] text-body">
              <b className="mb-0.5 block text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                {slide.takeaway.kind === "use" ? t.use : t.matters}
              </b>
              <Rich text={slide.takeaway.text} glossary={deck.glossary} />
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** One card per glossary term. The checkbox flips it, so it works with no script. */
export function FlashCards({
  deck,
  lang,
  idPrefix,
}: {
  deck: Deck;
  lang: Lang;
  idPrefix: string;
}) {
  const t = PAPERS_COPY[lang];
  return (
    <section className="flex flex-col gap-3" aria-label={t.flashCards}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h3 className={PART_TITLE}>{t.flashCards}</h3>
        <span className={PART_HINT}>{t.flashHint(deck.glossary.length)}</span>
      </header>
      <ul className="grid grid-cols-2 items-start gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
        {deck.glossary.map((term) => {
          const id = `${idPrefix}-${term.id}`;
          return (
            <li key={term.id} data-card={term.id} className="flex">
              <label
                htmlFor={id}
                className="group relative grid flex-1 cursor-pointer"
              >
                <input
                  id={id}
                  type="checkbox"
                  aria-label={t.flip(term.term)}
                  className="peer sr-only"
                />
                <span className="col-start-1 row-start-1 flex flex-col gap-1.5 rounded-xl border border-input bg-card p-3 peer-checked:hidden peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
                  <span className="text-[11.5px] text-muted-foreground">
                    {t.whatIsIt}
                  </span>
                  <b className="text-balance text-[15px] font-bold leading-[1.2] tracking-[-0.01em] text-foreground sm:text-[16px]">
                    {softHyphens(term.term)}
                  </b>
                  <span className="text-[11.5px] text-muted-foreground">
                    {t.fromSlide(term.slide)}
                  </span>
                </span>
                <span className="col-start-1 row-start-1 hidden flex-col gap-1.5 rounded-xl bg-primary p-3 text-[12.5px] leading-[1.4] text-primary-foreground peer-checked:flex peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
                  <b className="text-[13px]">{softHyphens(term.term)}</b>
                  <span>{term.short}</span>
                  <span className="text-[11.5px] opacity-80">
                    <i className="font-semibold not-italic">{t.inPaper}</i>{" "}
                    {term.inPaper}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

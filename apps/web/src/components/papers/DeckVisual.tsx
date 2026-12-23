import type { CSSProperties } from "react";
import type { NumberHighlight as Highlight } from "../../lib/paper-board";
import type {
  CellState,
  GlossaryTerm,
  RichText,
  Tone,
  Visual,
} from "../../lib/paper-deck";
import type { Lang } from "../../lib/types";
import { fmtNum, PAPERS_COPY, withUnit } from "./copy";

const TONE_BOX: Record<Tone, string> = {
  plain: "border-border bg-card",
  accent:
    "border-[color-mix(in_srgb,var(--heat-4)_55%,transparent)] bg-[color-mix(in_srgb,var(--heat-4)_14%,var(--card))]",
  good: "border-[color-mix(in_srgb,var(--heat-4)_55%,transparent)] bg-[color-mix(in_srgb,var(--heat-4)_14%,var(--card))]",
  bad: "border-[color-mix(in_srgb,var(--destructive)_35%,transparent)] bg-[color-mix(in_srgb,var(--destructive)_8%,var(--card))]",
};

const TONE_INK: Record<Tone, string> = {
  plain: "text-foreground",
  accent: "text-foreground",
  good: "text-foreground",
  bad: "text-destructive",
};

/** Text with glossary terms underlined; the definition is the term's title. */
export function Rich({
  text,
  glossary,
}: {
  text: RichText;
  glossary: readonly GlossaryTerm[];
}) {
  return (
    <>
      {text.map((part, i) => {
        if (!("term" in part)) return <span key={i}>{part.text}</span>;
        const term = glossary.find((g) => g.id === part.term);
        return (
          <span
            key={i}
            data-term={part.term}
            title={term?.short}
            className="underline decoration-heat-4 decoration-2 underline-offset-[3px]"
          >
            {part.text}
          </span>
        );
      })}
    </>
  );
}

function Flow({
  stages,
}: {
  stages: Extract<Visual, { kind: "flow" }>["stages"];
}) {
  return (
    <ol className="flex flex-col items-stretch gap-1.5 @md:flex-row @md:items-center">
      {stages.map((stage, s) => (
        <li
          key={s}
          className="flex min-w-0 flex-1 flex-col items-stretch gap-1.5 @md:flex-row @md:items-center"
        >
          {s > 0 ? (
            <span
              aria-hidden
              className="self-center text-muted-foreground @md:px-0.5"
            >
              <span className="@md:hidden">↓</span>
              <span className="hidden @md:inline">→</span>
            </span>
          ) : null}
          <ul className="flex min-w-0 flex-1 flex-col gap-1.5">
            {stage.map((node) => (
              <li
                key={node.label}
                data-node
                className={`rounded-lg border px-2.5 py-2 ${TONE_BOX[node.tone ?? "plain"]}`}
              >
                <span className="block text-pretty text-[13px] font-semibold leading-[1.3] text-foreground [overflow-wrap:anywhere]">
                  {node.label}
                </span>
                {node.detail ? (
                  <span className="mt-0.5 block text-pretty text-[12px] leading-[1.35] text-muted-foreground group-data-[compact]/vis:hidden">
                    {node.detail}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function Compare({
  visual,
  lang,
}: {
  visual: Extract<Visual, { kind: "compare" }>;
  lang: Lang;
}) {
  const t = PAPERS_COPY[lang];
  const side = (s: typeof visual.left, tag: string) => (
    <div
      className={`flex min-w-0 flex-1 flex-col gap-1 rounded-lg border p-3 ${TONE_BOX[s.tone]}`}
    >
      <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">
        {tag}
      </span>
      <span className="text-[12.5px] font-semibold text-muted-foreground">
        {s.label}
      </span>
      {s.big ? (
        <b
          className={`text-balance text-[22px] font-bold leading-[1.1] tracking-[-0.02em] ${TONE_INK[s.tone]}`}
        >
          {s.big}
        </b>
      ) : null}
      <span className="text-pretty text-[13px] leading-[1.45] text-body group-data-[compact]/vis:hidden">
        {s.text}
      </span>
    </div>
  );
  return (
    <div className="flex flex-col items-stretch gap-2 @xs:flex-row @xs:items-center group-data-[compact]/vis:flex-row group-data-[compact]/vis:items-center">
      {side(visual.left, t.before)}
      <span aria-hidden className="self-center text-muted-foreground">
        <span className="@xs:hidden group-data-[compact]/vis:hidden">↓</span>
        <span className="hidden @xs:inline group-data-[compact]/vis:inline">
          →
        </span>
      </span>
      {side(visual.right, t.after)}
    </div>
  );
}

function Rows({ visual }: { visual: Extract<Visual, { kind: "rows" }> }) {
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex flex-col gap-1.5">
        {visual.rows.map((row) => (
          <li
            key={row.tag + row.text}
            className={`grid grid-cols-[minmax(0,7rem)_1fr] gap-2 rounded-lg border px-2.5 py-2 ${TONE_BOX[row.tone]}`}
          >
            <span
              className={`text-[12px] font-semibold leading-[1.35] ${TONE_INK[row.tone]}`}
            >
              {row.tag}
            </span>
            <span className="text-pretty text-[13px] leading-[1.4] text-body">
              {row.text}
            </span>
          </li>
        ))}
      </ul>
      {visual.footer ? (
        <p
          className={`text-[12.5px] font-medium ${TONE_INK[visual.footer.tone]}`}
        >
          {visual.footer.text}
        </p>
      ) : null}
    </div>
  );
}

/** Results against baselines: one bar per row on one scale, the method's bars in the highlight colour. */
export function ResultBars({
  visual,
  lang,
  legend = true,
}: {
  visual: Extract<Visual, { kind: "bars" }>;
  lang: Lang;
  legend?: boolean;
}) {
  const t = PAPERS_COPY[lang];
  const hasBoth =
    visual.bars.some((b) => b.highlight) &&
    visual.bars.some((b) => !b.highlight);
  // One width for every number, so the tracks are equally long and the bars compare.
  const digits = Math.max(
    ...visual.bars.map((b) => withUnit(b.value, visual.unit, lang).length)
  );
  return (
    <div data-figure="bars" className="flex flex-col gap-2">
      <ul className="flex flex-col gap-1.5">
        {visual.bars.map((bar) => {
          const pct =
            visual.max > 0
              ? Math.max(0, Math.min(1, bar.value / visual.max)) * 100
              : 0;
          return (
            <li
              key={bar.label}
              title={`${bar.label}: ${withUnit(bar.value, visual.unit, lang)}${bar.note ? `, ${bar.note}` : ""}`}
              className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2"
            >
              <span className="text-right text-[12px] leading-[1.25] text-foreground [overflow-wrap:anywhere]">
                {bar.label}
              </span>
              <span className="relative h-3.5 rounded-r-[4px] bg-[color-mix(in_srgb,var(--muted-foreground)_10%,transparent)]">
                <span
                  data-bar={bar.highlight ? "method" : "baseline"}
                  className={`absolute inset-y-0 left-0 rounded-r-[4px] ${bar.highlight ? "bg-heat-4" : "bg-[color-mix(in_srgb,var(--muted-foreground)_45%,transparent)]"}`}
                  style={{ width: `${pct}%` } as CSSProperties}
                />
              </span>
              <span
                className="font-mono text-[12px] font-semibold tabular-nums text-foreground"
                style={{ minWidth: `${digits}ch` }}
              >
                {withUnit(bar.value, visual.unit, lang)}
              </span>
            </li>
          );
        })}
      </ul>
      {legend && hasBoth ? (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <i
              aria-hidden
              className="inline-block size-2.5 rounded-[3px] bg-heat-4"
            />
            {t.method}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i
              aria-hidden
              className="inline-block size-2.5 rounded-[3px] bg-[color-mix(in_srgb,var(--muted-foreground)_45%,transparent)]"
            />
            {t.baseline}
          </span>
        </p>
      ) : null}
    </div>
  );
}

const CELL: Record<CellState, string> = {
  on: "bg-[color-mix(in_srgb,var(--muted-foreground)_45%,transparent)]",
  off: "bg-[color-mix(in_srgb,var(--muted-foreground)_10%,transparent)]",
  hot: "bg-heat-4",
};

function Grid({ visual }: { visual: Extract<Visual, { kind: "grid" }> }) {
  return (
    <div className="flex flex-col gap-2">
      <div
        aria-hidden
        className="grid max-w-72 gap-[3px]"
        style={{
          gridTemplateColumns: `repeat(${visual.cols}, minmax(0, 1fr))`,
        }}
      >
        {visual.cells.map((cell, i) => (
          <span
            key={i}
            className={`aspect-square rounded-[3px] ${CELL[cell]}`}
          />
        ))}
      </div>
      <ul className="flex flex-col gap-1 text-[12px] text-muted-foreground">
        {visual.legend.map((l) => (
          <li key={l.state} className="inline-flex items-center gap-1.5">
            <i
              aria-hidden
              className={`inline-block size-2.5 shrink-0 rounded-[3px] ${CELL[l.state]}`}
            />
            {l.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One deck diagram: method pipeline, before and after, rows, results bars or a cell grid. */
export function DeckVisual({
  visual,
  lang,
  caption = true,
  compact = false,
}: {
  visual: Visual;
  lang: Lang;
  caption?: boolean;
  /** A card's lead figure: node details and side text are hidden. */
  compact?: boolean;
}) {
  return (
    <figure
      data-visual={visual.kind}
      data-compact={compact ? "" : undefined}
      className="group/vis @container flex min-w-0 flex-col gap-2"
    >
      {visual.kind === "flow" ? <Flow stages={visual.stages} /> : null}
      {visual.kind === "compare" ? (
        <Compare visual={visual} lang={lang} />
      ) : null}
      {visual.kind === "rows" ? <Rows visual={visual} /> : null}
      {visual.kind === "bars" ? (
        <ResultBars visual={visual} lang={lang} legend={!compact} />
      ) : null}
      {visual.kind === "grid" ? <Grid visual={visual} /> : null}
      {caption && visual.caption ? (
        <figcaption className="text-pretty text-[12px] leading-[1.45] text-muted-foreground">
          {visual.caption}
        </figcaption>
      ) : null}
    </figure>
  );
}

/** The one number a result carries, with its lead over the best comparison and a two-part meter. */
export function NumberHighlight({
  value,
  lang,
}: {
  value: Highlight;
  lang: Lang;
}) {
  const t = PAPERS_COPY[lang];
  const gap = value.value - value.base.value;
  const delta =
    value.unit === "%"
      ? `${fmtNum(gap, lang)} ${t.points}`
      : withUnit(gap, value.unit, lang);
  const pct = (n: number) =>
    value.max > 0 ? Math.max(0, Math.min(1, n / value.max)) * 100 : 0;
  return (
    <figure data-figure="number" className="flex flex-col gap-1.5">
      <figcaption className="text-[13px] text-muted-foreground">
        {value.label}
      </figcaption>
      <b className="font-bold text-[clamp(40px,7vw,60px)] leading-none tracking-[-0.03em] tabular-nums text-foreground">
        {withUnit(value.value, value.unit, lang)}
      </b>
      <span className="text-[14px] text-body">
        {t.overBase(
          delta,
          value.base.label,
          withUnit(value.base.value, value.unit, lang)
        )}
      </span>
      <span
        aria-hidden
        className="mt-1 flex h-2 gap-[2px] rounded bg-[color-mix(in_srgb,var(--muted-foreground)_10%,transparent)]"
      >
        <span
          className="h-2 rounded bg-[color-mix(in_srgb,var(--muted-foreground)_45%,transparent)]"
          style={{ width: `${pct(value.base.value)}%` }}
        />
        <span
          className="h-2 rounded bg-heat-4"
          style={{ width: `${pct(value.value) - pct(value.base.value)}%` }}
        />
      </span>
    </figure>
  );
}

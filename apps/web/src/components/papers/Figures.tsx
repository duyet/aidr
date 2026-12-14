import {
  conceptEdges,
  lineageByYear,
  median,
  type PaperFacts,
  type QuadrantPoint,
  type TrendPoint,
  trendShape,
} from "../../lib/paper-board";
import type { Deck } from "../../lib/paper-deck";
import type { Lang } from "../../lib/types";
import { compact, PAPERS_COPY, shortDay } from "./copy";
import { PART_HINT, PART_TITLE } from "./DeckParts";

const SVG_TEXT = "fill-foreground";
const SVG_MUTED = "fill-muted-foreground";
const LINE =
  "stroke-[color-mix(in_srgb,var(--muted-foreground)_45%,transparent)]";
const GRIDLINE = "stroke-border";

function wrap(text: string, max: number, lines = 2): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && `${line} ${word}`.length > max) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  if (out.length > lines) {
    const kept = out.slice(0, lines);
    kept[lines - 1] = `${kept[lines - 1].slice(0, max - 1).trimEnd()}…`;
    return kept;
  }
  return out;
}

function Part({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={title}>
      <header className="flex flex-col gap-0.5">
        <h3 className={PART_TITLE}>{title}</h3>
        <p className={PART_HINT}>{hint}</p>
      </header>
      <div className="-mx-4 overflow-x-auto px-4">{children}</div>
    </section>
  );
}

/** The glossary terms around the paper, joined when two terms share a slide. */
export function ConceptMap({
  deck,
  name,
  lang,
}: {
  deck: Deck;
  name: string;
  lang: Lang;
}) {
  const t = PAPERS_COPY[lang];
  const W = 440;
  const H = 300;
  const cx = W / 2;
  const cy = H / 2;
  const terms = deck.glossary;
  const pos = new Map(
    terms.map((term, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / terms.length;
      return [
        term.id,
        { x: cx + 158 * Math.cos(a), y: cy + 112 * Math.sin(a) },
      ] as const;
    })
  );
  const edges = conceptEdges(deck);
  const centre = wrap(name, 18, 1)[0];
  return (
    <Part title={t.conceptMap} hint={t.conceptHint}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full min-w-[380px] max-w-[520px]"
        role="img"
        aria-label={`${t.conceptMap}: ${terms.map((g) => g.term).join(", ")}`}
      >
        {terms.map((term) => {
          const p = pos.get(term.id);
          return p ? (
            <line
              key={`c-${term.id}`}
              x1={cx}
              y1={cy}
              x2={p.x}
              y2={p.y}
              className={GRIDLINE}
              strokeWidth={1}
            />
          ) : null;
        })}
        {edges.map((e) => {
          const a = pos.get(e.a);
          const b = pos.get(e.b);
          if (!a || !b) return null;
          return (
            <line
              key={`${e.a}-${e.b}`}
              data-edge={`${e.a}|${e.b}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              className={LINE}
              strokeWidth={1 + e.shared}
            >
              <title>{`${terms.find((g) => g.id === e.a)?.term} + ${terms.find((g) => g.id === e.b)?.term}: ${e.shared}`}</title>
            </line>
          );
        })}
        <rect
          x={cx - 66}
          y={cy - 18}
          width={132}
          height={36}
          rx={18}
          className="fill-foreground"
        />
        <text
          x={cx}
          y={cy + 4.5}
          textAnchor="middle"
          fontSize={12.5}
          fontWeight={650}
          className="fill-background"
        >
          {centre}
        </text>
        {terms.map((term) => {
          const p = pos.get(term.id);
          if (!p) return null;
          const lines = wrap(term.term, 16);
          const w = Math.max(...lines.map((l) => l.length)) * 6.6 + 20;
          const h = lines.length * 13 + 19;
          return (
            <g key={term.id} data-term={term.id}>
              <title>{`${term.term}: ${term.short}`}</title>
              <rect
                x={p.x - w / 2}
                y={p.y - h / 2}
                width={w}
                height={h}
                rx={8}
                className="fill-[color-mix(in_srgb,var(--heat-4)_14%,var(--card))] stroke-[color-mix(in_srgb,var(--heat-4)_55%,transparent)]"
              />
              <text
                x={p.x}
                y={p.y - h / 2 + 14}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={600}
                className={SVG_TEXT}
              >
                {lines.map((l, i) => (
                  <tspan key={l} x={p.x} dy={i ? 13 : 0}>
                    {l}
                  </tspan>
                ))}
              </text>
              <text
                x={p.x}
                y={p.y + h / 2 - 5}
                textAnchor="middle"
                fontSize={9.5}
                className={`${SVG_MUTED} font-mono`}
              >
                {t.slideShort(term.slide)}
              </text>
            </g>
          );
        })}
      </svg>
    </Part>
  );
}

type NodeKey = keyof (typeof PAPERS_COPY)["en"]["source"];

/** Every source the explanation could be built from: solid when read, dashed when looked for and missing. */
export function SourceGraph({
  facts,
  stories,
  name,
  upvotes,
  lang,
}: {
  facts: PaperFacts;
  stories: number;
  name: string;
  upvotes: number;
  lang: Lang;
}) {
  const t = PAPERS_COPY[lang];
  const has = (k: NodeKey) =>
    k === "arxiv" ||
    (k === "aidr" ? stories > 0 : facts.found.includes(k as never));
  const detail: Record<NodeKey, string> = {
    arxiv: t.read,
    hf: t.upvotes(upvotes),
    pwc: t.methodsTasks(facts.methodCount, facts.taskCount),
    fulltext: t.read,
    repo: facts.githubRepo
      ? `${facts.githubRepo.replace(/^https?:\/\/github\.com\//, "")} · ${compact(facts.githubStars)}★`
      : t.read,
    x: facts.xHandle ?? t.read,
    "model-card": facts.modelRepos[0] ?? t.read,
    aidr: t.stories(stories),
  };
  const keys: NodeKey[] = [
    "arxiv",
    "hf",
    "pwc",
    "repo",
    "fulltext",
    "model-card",
    "x",
    "aidr",
  ];
  const shown = keys.filter((k) => has(k) || facts.swept);
  const W = 440;
  const H = 300;
  const cx = W / 2;
  const cy = H / 2;
  const nodes = shown.map((k, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / shown.length;
    return {
      k,
      found: has(k),
      x: cx + 150 * Math.cos(a),
      y: cy + 108 * Math.sin(a),
    };
  });
  return (
    <Part title={t.sourceGraph} hint={t.sourceHint}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full min-w-[380px] max-w-[520px]"
        role="img"
        aria-label={`${t.sourceGraph}: ${nodes.map((n) => `${t.source[n.k]} (${n.found ? detail[n.k] : t.notFound})`).join(", ")}`}
      >
        {nodes.map((n) => (
          <line
            key={`l-${n.k}`}
            x1={cx}
            y1={cy}
            x2={n.x}
            y2={n.y}
            className={n.found ? "stroke-muted-foreground" : LINE}
            strokeWidth={1.5}
            strokeDasharray={n.found ? undefined : "4 4"}
          />
        ))}
        <rect
          x={cx - 62}
          y={cy - 18}
          width={124}
          height={36}
          rx={18}
          className="fill-foreground"
        />
        <text
          x={cx}
          y={cy + 4.5}
          textAnchor="middle"
          fontSize={12.5}
          fontWeight={650}
          className="fill-background"
        >
          {wrap(name, 18, 1)[0]}
        </text>
        {nodes.map((n) => {
          const label = t.source[n.k];
          const sub = wrap(n.found ? detail[n.k] : t.notFound, 24, 1)[0];
          const w = Math.max(label.length * 6.9, sub.length * 5.6) + 20;
          return (
            <g key={n.k} data-source={n.k} data-found={n.found ? "1" : "0"}>
              <title>{`${label}: ${n.found ? detail[n.k] : t.notFound}`}</title>
              <rect
                x={n.x - w / 2}
                y={n.y - 19}
                width={w}
                height={38}
                rx={8}
                className={
                  n.found
                    ? "fill-card stroke-[color-mix(in_srgb,var(--foreground)_25%,transparent)]"
                    : "fill-muted stroke-border"
                }
                strokeDasharray={n.found ? undefined : "4 3"}
              />
              <text
                x={n.x}
                y={n.y - 3}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={650}
                className={n.found ? SVG_TEXT : SVG_MUTED}
              >
                {label}
              </text>
              <text
                x={n.x}
                y={n.y + 11}
                textAnchor="middle"
                fontSize={9.5}
                className={SVG_MUTED}
              >
                {sub}
              </text>
            </g>
          );
        })}
      </svg>
    </Part>
  );
}

/** The methods the paper builds on, by the year their origin paper appeared. */
export function Lineage({ facts, lang }: { facts: PaperFacts; lang: Lang }) {
  const t = PAPERS_COPY[lang];
  const years = lineageByYear(facts.lineage);
  if (years.length === 0) return null;
  const last = years[years.length - 1].year;
  return (
    <Part title={t.lineage} hint={t.lineageHint(facts.lineage.length)}>
      <ol className="relative flex flex-col">
        {years.map(({ year, names }) => (
          <li
            key={year}
            className="relative grid grid-cols-[2.75rem_1.5rem_1fr] items-start gap-1.5 py-1 before:absolute before:top-0 before:bottom-0 before:left-[3.75rem] before:w-px before:bg-border"
          >
            <span className="pt-0.5 font-mono text-[12px] tabular-nums text-muted-foreground">
              {year}
            </span>
            <span
              aria-hidden
              className={`relative z-[1] mt-1 justify-self-center rounded-full border-2 border-card ${year === last ? "bg-heat-4" : "bg-[color-mix(in_srgb,var(--muted-foreground)_45%,transparent)]"}`}
              style={{
                width: 8 + Math.min(names.length, 6) * 2,
                height: 8 + Math.min(names.length, 6) * 2,
              }}
            />
            <span className="flex flex-wrap gap-1">
              {names.map((n) => (
                <span
                  key={n}
                  className="rounded-full border border-border px-2 py-px text-[11.5px] text-foreground"
                >
                  {n}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
    </Part>
  );
}

/** Rank over the stored days (3 or more), a slope from 2, nothing from fewer. Never an invented point. */
export function TrendSpark({
  points,
  lang,
}: {
  points: readonly TrendPoint[];
  lang: Lang;
}) {
  const t = PAPERS_COPY[lang];
  const shape = trendShape(points);
  if (shape.kind === "none") return null;
  if (shape.kind === "slope") {
    const d = shape.from.rank - shape.to.rank;
    const since = shortDay(shape.from.day, lang);
    const text =
      d > 0
        ? t.slopeUp(d, since)
        : d < 0
          ? t.slopeDown(-d, since)
          : t.slopeSame(since);
    return (
      <span
        data-trend="slope"
        className={`inline-flex items-center gap-1 text-[12px] ${d > 0 ? "font-semibold text-foreground" : "text-muted-foreground"}`}
      >
        <span aria-hidden>{d > 0 ? "↑" : d < 0 ? "↓" : "→"}</span>
        {text}
      </span>
    );
  }
  const W = 84;
  const H = 22;
  const ranks = shape.points.map((p) => p.rank);
  const lo = Math.min(...ranks);
  const hi = Math.max(...ranks);
  const x = (i: number) => 2 + (i / (shape.points.length - 1)) * (W - 4);
  const y = (r: number) =>
    hi === lo ? H / 2 : 2 + ((r - lo) / (hi - lo)) * (H - 4);
  const d = shape.points
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.rank).toFixed(1)}`)
    .join(" ");
  const now = shape.points[shape.points.length - 1];
  return (
    <span data-trend="spark" className="inline-flex items-center gap-1.5">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={t.sparkLabel(shape.points.length, now.rank)}
      >
        <title>
          {shape.points
            .map((p) => `${shortDay(p.day, lang)} #${p.rank}`)
            .join(", ")}
        </title>
        <path
          d={d}
          fill="none"
          className="stroke-heat-4"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx={x(shape.points.length - 1)}
          cy={y(now.rank)}
          r={2.5}
          className="fill-heat-4"
        />
      </svg>
      <span className="font-mono text-[12px] tabular-nums text-foreground">
        {t.rank(now.rank)}
      </span>
    </span>
  );
}

/** Attention (upvotes) against adoption (stars), log scales split at the medians. */
export function Quadrant({
  points,
  highlight,
  lang,
}: {
  points: readonly QuadrantPoint[];
  highlight: ReadonlySet<string>;
  lang: Lang;
}) {
  const t = PAPERS_COPY[lang];
  const W = 640;
  const H = 380;
  const L = 52;
  const B = 40;
  const T = 12;
  const R = 16;
  const lg = Math.log10;
  const xs = points.map((p) => lg(p.upvotes));
  const ys = points.map((p) => lg(p.stars));
  const x0 = Math.floor(Math.min(...xs));
  const x1 = Math.ceil(Math.max(...xs));
  const y0 = Math.floor(Math.min(...ys));
  const y1 = Math.max(y0 + 1, Math.ceil(Math.max(...ys)));
  const X = (v: number) =>
    L + ((lg(v) - x0) / Math.max(1e-9, x1 - x0)) * (W - L - R);
  const Y = (v: number) =>
    H - B - ((lg(v) - y0) / Math.max(1e-9, y1 - y0)) * (H - B - T);
  const mu = median(points.map((p) => p.upvotes));
  const ms = median(points.map((p) => p.stars));
  const ticks = (a: number, b: number) =>
    Array.from({ length: b - a + 1 }, (_, i) => 10 ** (a + i));
  const others = points.filter((p) => !highlight.has(p.paper_id));
  const marked = points.filter((p) => highlight.has(p.paper_id));
  const corners: [string, number, number, "start" | "end"][] = [
    [t.quadrants[0], W - R - 4, T + 14, "end"],
    [t.quadrants[1], L + 6, T + 14, "start"],
    [t.quadrants[2], W - R - 4, H - B - 8, "end"],
    [t.quadrants[3], L + 6, H - B - 8, "start"],
  ];
  return (
    <figure data-figure="quadrant" className="flex flex-col gap-2">
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full min-w-[520px]"
          role="img"
          aria-label={`${t.quadrant} ${t.quadrantHint(points.length)}`}
        >
          {ticks(y0, y1).map((v) => (
            <g key={`y${v}`}>
              <line
                x1={L}
                x2={W - R}
                y1={Y(v)}
                y2={Y(v)}
                className={GRIDLINE}
              />
              <text
                x={L - 6}
                y={Y(v) + 4}
                textAnchor="end"
                fontSize={11}
                className={`${SVG_MUTED} font-mono`}
              >
                {compact(v)}
              </text>
            </g>
          ))}
          {ticks(x0, x1).map((v) => (
            <text
              key={`x${v}`}
              x={X(v)}
              y={H - B + 16}
              textAnchor="middle"
              fontSize={11}
              className={`${SVG_MUTED} font-mono`}
            >
              {compact(v)}
            </text>
          ))}
          <line
            x1={X(mu)}
            x2={X(mu)}
            y1={T}
            y2={H - B}
            className="stroke-muted-foreground"
            strokeWidth={1.25}
            strokeDasharray="6 4"
          />
          <line
            x1={L}
            x2={W - R}
            y1={Y(ms)}
            y2={Y(ms)}
            className="stroke-muted-foreground"
            strokeWidth={1.25}
            strokeDasharray="6 4"
          />
          <text x={X(mu) + 4} y={T + 30} fontSize={10.5} className={SVG_MUTED}>
            {t.median(compact(mu))}
          </text>
          <text
            x={W - R - 4}
            y={Y(ms) - 5}
            fontSize={10.5}
            textAnchor="end"
            className={SVG_MUTED}
          >
            {t.median(compact(ms))}
          </text>
          {corners.map(([label, x, y, anchor]) => (
            <text
              key={label}
              x={x}
              y={y}
              textAnchor={anchor}
              fontSize={11.5}
              fontWeight={600}
              className={SVG_MUTED}
            >
              {label}
            </text>
          ))}
          {others.map((p) => (
            <circle
              key={p.paper_id}
              cx={X(p.upvotes)}
              cy={Y(p.stars)}
              r={4}
              className="fill-[color-mix(in_srgb,var(--muted-foreground)_45%,transparent)] stroke-card"
              strokeWidth={2}
            >
              <title>{`${p.title}: ${t.upvotes(p.upvotes)}, ${t.stars(p.stars)}`}</title>
            </circle>
          ))}
          {marked.map((p) => {
            const right = X(p.upvotes) > W - 170;
            return (
              <g key={p.paper_id} data-marked={p.paper_id}>
                <title>{`${p.title}: ${t.upvotes(p.upvotes)}, ${t.stars(p.stars)}`}</title>
                <circle
                  cx={X(p.upvotes)}
                  cy={Y(p.stars)}
                  r={5.5}
                  className="fill-heat-4 stroke-card"
                  strokeWidth={2}
                />
                <text
                  x={X(p.upvotes) + (right ? -9 : 9)}
                  y={Y(p.stars) + 4}
                  textAnchor={right ? "end" : "start"}
                  fontSize={11.5}
                  fontWeight={600}
                  className={SVG_TEXT}
                >
                  {wrap(p.title.split(":")[0], 26, 1)[0]}
                </text>
              </g>
            );
          })}
          <text
            x={(L + W - R) / 2}
            y={H - 4}
            textAnchor="middle"
            fontSize={11}
            className={SVG_MUTED}
          >
            {t.axisX}
          </text>
          <text
            transform={`translate(12 ${(H - B) / 2}) rotate(-90)`}
            textAnchor="middle"
            fontSize={11}
            className={SVG_MUTED}
          >
            {t.axisY}
          </text>
        </svg>
      </div>
      <figcaption className="flex flex-col gap-1 text-[12px] text-muted-foreground">
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <i
              aria-hidden
              className="inline-block size-2.5 rounded-full bg-heat-4"
            />
            {t.onPage}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i
              aria-hidden
              className="inline-block size-2.5 rounded-full bg-[color-mix(in_srgb,var(--muted-foreground)_45%,transparent)]"
            />
            {t.otherPapers}
          </span>
        </span>
        <span>{t.quadrantHint(points.length)}</span>
      </figcaption>
    </figure>
  );
}

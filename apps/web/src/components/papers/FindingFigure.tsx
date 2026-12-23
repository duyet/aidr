import {
  type Finding,
  findingScale,
  placeLabels,
} from "../../lib/paper-finding";
import type { Lang } from "../../lib/types";
import { fmtNum, withUnit } from "./copy";
import { ResultBars } from "./DeckVisual";

type Of<K extends Finding["kind"]> = Extract<Finding, { kind: K }>;

const W = 360;
const H = 270;
const BOX = { left: 34, right: W - 8, top: 24, bottom: H - 40 };
const MUTED = "fill-muted-foreground";

const axis = (a: { label: string; unit: string }) =>
  a.unit ? `${a.label}, ${a.unit}` : a.label;

/** The y axis: its name on top, and a line and a number for each tick. */
function YAxis({
  label,
  ticks,
  y,
  lang,
}: {
  label: string;
  ticks: number[];
  y: (v: number) => number;
  lang: Lang;
}) {
  return (
    <>
      <text x={0} y={11} fontSize={12} className={MUTED}>
        {label}
      </text>
      {ticks.map((v) => (
        <g key={v}>
          <line
            x1={BOX.left}
            x2={BOX.right}
            y1={y(v)}
            y2={y(v)}
            className="stroke-border"
          />
          <text
            x={BOX.left - 6}
            y={y(v) + 4}
            textAnchor="end"
            fontSize={11}
            className={MUTED}
          >
            {fmtNum(v, lang)}
          </text>
        </g>
      ))}
    </>
  );
}

function Scatter({ f, lang }: { f: Of<"scatter">; lang: Lang }) {
  const sx = findingScale(
    f.points.map((p) => p.x),
    true
  );
  const sy = findingScale(
    f.points.map((p) => p.y),
    false
  );
  const x = (v: number) => BOX.left + 6 + sx.at(v) * (BOX.right - BOX.left - 6);
  const y = (v: number) => BOX.bottom - sy.at(v) * (BOX.bottom - BOX.top);
  const dots = f.points.map((p) => ({ ...p, x: x(p.x), y: y(p.y) }));
  const spots = placeLabels(dots, BOX);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      role="img"
      aria-label={`${axis(f.y)}; ${axis(f.x)}. ${f.points
        .map(
          (p) =>
            `${p.label}: ${withUnit(p.y, f.y.unit, lang)}, ${withUnit(p.x, f.x.unit, lang)}`
        )
        .join("; ")}`}
    >
      <YAxis label={axis(f.y)} ticks={sy.ticks} y={y} lang={lang} />
      {sx.ticks.map((v, i) => (
        <text
          key={v}
          x={x(v)}
          y={BOX.bottom + 16}
          textAnchor={i === sx.ticks.length - 1 ? "end" : "middle"}
          fontSize={11}
          className={MUTED}
        >
          {fmtNum(v, lang)}
        </text>
      ))}
      <text
        x={BOX.right}
        y={H - 5}
        textAnchor="end"
        fontSize={12}
        className={MUTED}
      >
        {axis(f.x)}
      </text>
      {dots.map((d, i) => {
        const spot = spots[i];
        const p = f.points[i];
        return (
          <g key={d.label} data-point={d.main ? "main" : "other"}>
            <title>{`${d.label}: ${withUnit(p.y, f.y.unit, lang)}, ${withUnit(p.x, f.x.unit, lang)}`}</title>
            <circle
              cx={d.x}
              cy={d.y}
              r={d.main ? 6 : 4.5}
              strokeWidth={2}
              className={`stroke-card ${d.main ? "fill-heat-4" : MUTED}`}
            />
            {spot ? (
              <text
                x={spot.x}
                y={spot.y}
                textAnchor={spot.anchor}
                fontSize={12}
                fontWeight={d.main ? 700 : 400}
                className={d.main ? "fill-foreground" : MUTED}
              >
                {d.label}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

function Lines({ f, lang }: { f: Of<"lines">; lang: Lang }) {
  const sy = findingScale(
    f.series.flatMap((s) => s.values),
    false
  );
  const n = f.x.ticks.length;
  const x = (i: number) =>
    BOX.left + 22 + (i / (n - 1)) * (BOX.right - BOX.left - 44);
  const y = (v: number) => BOX.bottom - sy.at(v) * (BOX.bottom - BOX.top);
  // The higher line at the end is named above its last dot, the other below.
  const last = (s: { values: number[] }) => s.values[n - 1];
  const top = Math.max(...f.series.map(last));
  const series = [...f.series].sort(
    (a, b) => Number(a.main ?? false) - Number(b.main ?? false)
  );
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      role="img"
      aria-label={`${axis(f.y)}; ${f.x.label}. ${f.series
        .map(
          (s) =>
            `${s.label}: ${s.values.map((v, i) => `${f.x.ticks[i]} ${withUnit(v, f.y.unit, lang)}`).join(", ")}`
        )
        .join("; ")}`}
    >
      <YAxis label={axis(f.y)} ticks={sy.ticks} y={y} lang={lang} />
      {f.x.ticks.map((t, i) => (
        <text
          key={t}
          x={x(i)}
          y={BOX.bottom + 16}
          textAnchor="middle"
          fontSize={11}
          className={MUTED}
        >
          {t}
        </text>
      ))}
      <text
        x={BOX.right}
        y={H - 5}
        textAnchor="end"
        fontSize={12}
        className={MUTED}
      >
        {f.x.label}
      </text>
      {series.map((s) => {
        const above = f.series.length === 1 || last(s) === top;
        // Clear of the line's whole last stretch, which the name lies along.
        const end = s.values.slice(-2).map(y);
        const labelY = above ? Math.min(...end) - 10 : Math.max(...end) + 20;
        return (
          <g key={s.label} data-series={s.main ? "main" : "other"}>
            <polyline
              points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
              fill="none"
              strokeWidth={2.5}
              strokeLinejoin="round"
              className={s.main ? "stroke-heat-4" : "stroke-muted-foreground"}
            />
            {s.values.map((v, i) => (
              <circle
                key={f.x.ticks[i]}
                cx={x(i)}
                cy={y(v)}
                r={4.5}
                strokeWidth={2}
                className={`stroke-card ${s.main ? "fill-heat-4" : MUTED}`}
              >
                <title>{`${s.label}, ${f.x.ticks[i]}: ${withUnit(v, f.y.unit, lang)}`}</title>
              </circle>
            ))}
            <text
              x={BOX.right}
              y={labelY}
              textAnchor="end"
              fontSize={12}
              fontWeight={s.main ? 700 : 400}
              className={s.main ? "fill-foreground" : MUTED}
            >
              {`${s.label} ${withUnit(last(s), f.y.unit, lang)}`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const PER_ROW = 14;

function Dots({ f, lang }: { f: Of<"dots">; lang: Lang }) {
  const step = W / PER_ROW;
  const r = Math.min(9.5, step / 2 - 2);
  const rows = Math.ceil(f.total / PER_ROW);
  return (
    <div className="flex flex-col gap-3">
      <svg
        viewBox={`0 0 ${W} ${rows * step}`}
        className="h-auto w-full"
        role="img"
        aria-label={`${fmtNum(f.filled, lang)}/${fmtNum(f.total, lang)}. ${f.says}`}
      >
        {Array.from({ length: f.total }, (_, i) => (
          <circle
            key={i}
            data-dot={i < f.filled ? "filled" : "open"}
            cx={((i % PER_ROW) + 0.5) * step}
            cy={(Math.floor(i / PER_ROW) + 0.5) * step}
            r={i < f.filled ? r : r - 0.75}
            strokeWidth={1.5}
            fill={i < f.filled ? undefined : "none"}
            className={i < f.filled ? "fill-heat-4" : "stroke-muted-foreground"}
          />
        ))}
      </svg>
      <p className="text-[13px] text-body">{f.says}</p>
      {f.split ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold text-foreground">
            {f.split.label}
          </p>
          <FindingBars bars={f.split.bars} unit={f.split.unit} lang={lang} />
        </div>
      ) : null}
    </div>
  );
}

function FindingBars({
  bars,
  unit,
  lang,
}: {
  bars: { label: string; value: number; main?: boolean }[];
  unit: string;
  lang: Lang;
}) {
  return (
    <ResultBars
      visual={{
        kind: "bars",
        unit,
        max: Math.max(...bars.map((b) => b.value), 0),
        bars: bars.map(({ label, value, main }) => ({
          label,
          value,
          highlight: main,
        })),
      }}
      lang={lang}
      legend={false}
    />
  );
}

/** The picture of a paper's main finding: its result as the title, the drawing, then what to look at. */
export function FindingFigure({
  finding: f,
  lang,
}: {
  finding: Finding;
  lang: Lang;
}) {
  return (
    <figure
      data-figure={`finding-${f.kind}`}
      className="flex w-full max-w-xl flex-col gap-3"
    >
      <p className="text-balance text-[16px] font-semibold leading-[1.3] tracking-[-0.01em] text-foreground">
        {f.title}
      </p>
      {f.kind === "scatter" ? <Scatter f={f} lang={lang} /> : null}
      {f.kind === "lines" ? <Lines f={f} lang={lang} /> : null}
      {f.kind === "dots" ? <Dots f={f} lang={lang} /> : null}
      {f.kind === "bars" ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-muted-foreground">{f.y.label}</p>
          <FindingBars bars={f.bars} unit={f.y.unit} lang={lang} />
        </div>
      ) : null}
      <figcaption className="text-pretty text-[13.5px] leading-[1.45] text-body">
        {f.caption}
      </figcaption>
    </figure>
  );
}

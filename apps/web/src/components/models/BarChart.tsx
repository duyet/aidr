import { useId, useState } from "react";
import type { BenchmarkUnit } from "../../../worker/model-benchmarks/registry.js";
import { formatBarValue, formatScore } from "../../lib/benchmark-format";
import { linearTicks, niceMax, truncate } from "../../lib/chart-layout";
import type { LabColor } from "../../lib/lab-colors";
import type { Lang } from "../../lib/types";
import { LabStyle } from "./LabStyle";

export interface BarDatum {
  key: string;
  name: string;
  lab: string;
  labName: string;
  logo: string | null;
  value: number;
  asOf: string | null;
  /** The best bar of the chart gets the heading's weight. */
  best?: boolean;
}

const SLOT = 64;
const BAR_W = 36;
const PLOT_H = 200;
const TOP = 30;
const LEFT = 44;
const LOGO = 24;
const NAME_MAX = 20;

/**
 * Ranked columns: value in the top of each bar, the lab's logo under it and
 * the model's name under that, angled when names are long. One fixed colour
 * per lab. Scrolls sideways on a narrow screen. A table with the same
 * numbers follows the chart.
 */
export function BarChart({
  data,
  unit,
  title,
  colors,
  lang,
  valueLabel,
}: {
  data: readonly BarDatum[];
  unit: BenchmarkUnit;
  /** What the chart shows, for the accessible name. */
  title: string;
  colors: Record<string, LabColor>;
  lang: Lang;
  /** Column header of the values in the table, e.g. the benchmark and source. */
  valueLabel: string;
}) {
  const id = useId().replace(/:/g, "");
  const [active, setActive] = useState<number | null>(null);
  const vi = lang === "vi";
  const top = niceMax(Math.max(...data.map((d) => d.value), 0));
  const angled = data.some((d) => d.name.length > 9);
  const nameH = angled ? 96 : 30;
  const width = LEFT + data.length * SLOT + 12;
  const height = TOP + PLOT_H + 16 + LOGO + 8 + nameH;
  const y = (v: number) => TOP + PLOT_H - (v / top) * PLOT_H;
  const summary = data
    .map((d, i) => `${i + 1}. ${d.name}, ${formatScore(d.value, unit)}`)
    .join("; ");
  const hot = active === null ? null : data[active];
  return (
    <figure className="m-0 min-w-0">
      <LabStyle colors={colors} />
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <svg
          role="img"
          aria-label={`${title}. ${summary}`}
          width="100%"
          viewBox={`0 0 ${width} ${height}`}
          style={{ minWidth: width, maxWidth: width * 1.25 }}
          className="block text-foreground"
        >
          <defs>
            {data.map((d, i) => (
              <clipPath key={d.key} id={`${id}-c${i}`}>
                <circle
                  cx={LEFT + i * SLOT + SLOT / 2}
                  cy={TOP + PLOT_H + 16 + LOGO / 2}
                  r={LOGO / 2}
                />
              </clipPath>
            ))}
          </defs>
          {linearTicks(top).map((t) => (
            <g key={t}>
              <line
                x1={LEFT}
                x2={width - 8}
                y1={y(t)}
                y2={y(t)}
                className="stroke-border"
                strokeWidth={1}
              />
              <text
                x={LEFT - 8}
                y={y(t) + 4}
                textAnchor="end"
                fontSize={11}
                className="fill-muted-foreground"
              >
                {unit === "pct"
                  ? `${Math.round(t)}`
                  : formatBarValue(t, unit).replace(/\.0$/, "")}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = LEFT + i * SLOT + SLOT / 2;
            const barTop = y(d.value);
            const h = TOP + PLOT_H - barTop;
            const inside = h >= 24;
            const text = formatBarValue(d.value, unit);
            return (
              // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a button element
              <g
                key={d.key}
                role="button"
                tabIndex={0}
                aria-label={`${d.name}, ${d.labName}, ${formatScore(d.value, unit)}`}
                className={`lab-${d.lab} cursor-pointer outline-none`}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                opacity={active === null || active === i ? 1 : 0.55}
              >
                <rect
                  x={cx - SLOT / 2}
                  y={TOP}
                  width={SLOT}
                  height={PLOT_H + 70 + nameH}
                  fill="transparent"
                />
                <path
                  d={`M${cx - BAR_W / 2},${TOP + PLOT_H} V${barTop + 4} Q${cx - BAR_W / 2},${barTop} ${cx - BAR_W / 2 + 4},${barTop} H${cx + BAR_W / 2 - 4} Q${cx + BAR_W / 2},${barTop} ${cx + BAR_W / 2},${barTop + 4} V${TOP + PLOT_H} Z`}
                  fill="var(--lab)"
                />
                <text
                  x={cx}
                  y={inside ? barTop + 16 : barTop - 6}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={600}
                  className={inside ? undefined : "fill-foreground"}
                  style={inside ? { fill: "var(--lab-ink)" } : undefined}
                >
                  {text}
                </text>
                {d.logo ? (
                  <image
                    href={d.logo}
                    x={cx - LOGO / 2}
                    y={TOP + PLOT_H + 16}
                    width={LOGO}
                    height={LOGO}
                    clipPath={`url(#${id}-c${i})`}
                    preserveAspectRatio="xMidYMid slice"
                  />
                ) : (
                  <g>
                    <circle
                      cx={cx}
                      cy={TOP + PLOT_H + 16 + LOGO / 2}
                      r={LOGO / 2}
                      fill="var(--lab)"
                    />
                    <text
                      x={cx}
                      y={TOP + PLOT_H + 16 + LOGO / 2 + 4}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={600}
                      style={{ fill: "var(--lab-ink)" }}
                    >
                      {d.labName.slice(0, 2).toUpperCase()}
                    </text>
                  </g>
                )}
                <text
                  x={cx}
                  y={TOP + PLOT_H + 16 + LOGO + 16}
                  textAnchor={angled ? "end" : "middle"}
                  fontSize={11}
                  className={`${d.best ? "font-semibold " : ""}fill-foreground`}
                  transform={
                    angled
                      ? `rotate(-40 ${cx} ${TOP + PLOT_H + 16 + LOGO + 16})`
                      : undefined
                  }
                >
                  {truncate(d.name, NAME_MAX)}
                </text>
              </g>
            );
          })}
          {hot ? (
            <Tip
              x={Math.min(
                Math.max(LEFT + (active ?? 0) * SLOT + SLOT / 2, 70),
                width - 70
              )}
              y={Math.max(y(hot.value) - 12, 40)}
              lines={[
                hot.name,
                `${formatScore(hot.value, unit)} · ${hot.labName}`,
                ...(hot.asOf ? [hot.asOf] : []),
              ]}
            />
          ) : null}
        </svg>
      </div>
      <details className="mt-2 text-[13px] text-muted-foreground">
        <summary className="cursor-pointer">
          {vi ? "Xem dạng bảng" : "Show as table"}
        </summary>
        <table className="mt-2 w-full text-left text-[13px]">
          <thead>
            <tr className="text-muted-foreground">
              <th className="py-1 pr-3 font-medium">
                {vi ? "Model" : "Model"}
              </th>
              <th className="py-1 pr-3 font-medium">Lab</th>
              <th className="py-1 text-right font-medium">{valueLabel}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr
                key={d.key}
                className="border-t border-border text-foreground"
              >
                <td className="py-1 pr-3">{d.name}</td>
                <td className="py-1 pr-3">{d.labName}</td>
                <td className="py-1 text-right tabular-nums">
                  {formatScore(d.value, unit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** A tooltip box in SVG: the first line leads, the rest are secondary. */
export function Tip({
  x,
  y,
  lines,
}: {
  x: number;
  y: number;
  lines: string[];
}) {
  const w = Math.max(...lines.map((l) => l.length)) * 6.4 + 20;
  const h = lines.length * 16 + 12;
  const left = x - w / 2;
  const topY = y - h;
  return (
    <g pointerEvents="none">
      <rect
        x={left}
        y={topY}
        width={w}
        height={h}
        rx={6}
        className="fill-popover stroke-border"
      />
      {lines.map((l, i) => (
        <text
          key={l}
          x={left + 10}
          y={topY + 18 + i * 16}
          fontSize={11.5}
          fontWeight={i === 0 ? 600 : 400}
          className={i === 0 ? "fill-foreground" : "fill-muted-foreground"}
        >
          {l}
        </text>
      ))}
    </g>
  );
}

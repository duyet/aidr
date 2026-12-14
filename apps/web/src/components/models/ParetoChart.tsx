import { useId, useState } from "react";
import type { BenchmarkUnit } from "../../../worker/model-benchmarks/registry.js";
import { formatCost, formatScore } from "../../lib/benchmark-format";
import {
  logTicks,
  placeLabels,
  textWidth,
  truncate,
} from "../../lib/chart-layout";
import type { LabColor } from "../../lib/lab-colors";
import type { ParetoEntry, ParetoXKind } from "../../lib/model-benchmarks";
import type { Lang } from "../../lib/types";
import { Tip } from "./BarChart";
import { LabStyle } from "./LabStyle";

const W = 640;
const H = 420;
const M = { top: 20, right: 24, bottom: 52, left: 54 };

/**
 * Score against cost on a log axis. The frontier is the line through the
 * models no cheaper model beats; the shaded corner is the cheaper, better
 * half by median. Dots are the lab's colour with a surface ring and a 28px
 * hit area. Labels are placed so none covers another; a label that fits
 * nowhere is left to the tooltip and the table. The svg keeps its size and
 * scrolls sideways on a narrow screen, so the text stays readable.
 */
export function ParetoChart({
  points,
  unit,
  xKind,
  xLabel,
  yLabel,
  attractive,
  colors,
  lang,
}: {
  points: readonly ParetoEntry[];
  unit: BenchmarkUnit;
  xKind: ParetoXKind;
  xLabel: string;
  yLabel: string;
  attractive: { x_max: number; y_min: number } | null;
  colors: Record<string, LabColor>;
  lang: Lang;
}) {
  const id = useId().replace(/:/g, "");
  const [active, setActive] = useState<string | null>(null);
  const vi = lang === "vi";
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const xMin = Math.min(...xs) / 1.4;
  const xMax = Math.max(...xs) * 1.4;
  const yPad = (Math.max(...ys) - Math.min(...ys) || 10) * 0.12;
  const yMin = Math.max(0, Math.min(...ys) - yPad);
  const yMax =
    unit === "pct"
      ? Math.min(100, Math.max(...ys) + yPad)
      : Math.max(...ys) + yPad;
  const pw = W - M.left - M.right;
  const ph = H - M.top - M.bottom;
  const sx = (v: number) =>
    M.left +
    ((Math.log(v) - Math.log(xMin)) / (Math.log(xMax) - Math.log(xMin))) * pw;
  const sy = (v: number) => M.top + ph - ((v - yMin) / (yMax - yMin)) * ph;
  const frontier = points.filter((p) => p.frontier);
  const yTicks = Array.from(
    { length: 5 },
    (_, i) => yMin + ((yMax - yMin) * i) / 4
  ).map((v) => Math.round(v * 10) / 10);
  const ordered = [...points].sort(
    (a, b) => Number(b.frontier) - Number(a.frontier) || b.y - a.y
  );
  const labels = placeLabels(
    ordered.map((p) => ({
      id: p.model.key,
      x: sx(p.x),
      y: sy(p.y),
      w: textWidth(truncate(p.model.name, 22)),
    })),
    { x: M.left, y: M.top, w: pw + M.right - 4, h: ph }
  );
  const hot = points.find((p) => p.model.key === active);
  const summary = frontier
    .map(
      (p) =>
        `${p.model.name} ${formatScore(p.y, unit)} at ${formatCost(p.x, xKind)}`
    )
    .join("; ");
  return (
    <figure className="m-0 min-w-0">
      <LabStyle colors={colors} />
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <svg
          role="img"
          aria-label={`${yLabel} against ${xLabel}. On the frontier: ${summary}`}
          width="100%"
          viewBox={`0 0 ${W} ${H}`}
          style={{ minWidth: W }}
          className="block text-foreground"
        >
          <defs>
            <clipPath id={`${id}-plot`}>
              <rect x={M.left} y={M.top} width={pw} height={ph} />
            </clipPath>
          </defs>
          {attractive ? (
            <g clipPath={`url(#${id}-plot)`}>
              <rect
                x={M.left}
                y={M.top}
                width={Math.max(sx(attractive.x_max) - M.left, 0)}
                height={Math.max(sy(attractive.y_min) - M.top, 0)}
                className="fill-emerald-500/10"
              />
              <text
                x={M.left + 8}
                y={M.top + 16}
                fontSize={11}
                className="fill-muted-foreground"
              >
                {vi
                  ? "Hấp dẫn nhất: điểm cao, chi phí thấp"
                  : "Most attractive: high score, low cost"}
              </text>
            </g>
          ) : null}
          {yTicks.map((t) => (
            <g key={t}>
              <line
                x1={M.left}
                x2={W - M.right}
                y1={sy(t)}
                y2={sy(t)}
                className="stroke-border"
                strokeWidth={1}
              />
              <text
                x={M.left - 8}
                y={sy(t) + 4}
                textAnchor="end"
                fontSize={11}
                className="fill-muted-foreground"
              >
                {Math.round(t)}
              </text>
            </g>
          ))}
          {logTicks(xMin, xMax).map((t) => (
            <g key={t}>
              <line
                x1={sx(t)}
                x2={sx(t)}
                y1={M.top}
                y2={M.top + ph}
                className="stroke-border"
                strokeWidth={1}
              />
              <text
                x={sx(t)}
                y={M.top + ph + 16}
                textAnchor="middle"
                fontSize={11}
                className="fill-muted-foreground"
              >
                {formatCost(t, xKind)}
              </text>
            </g>
          ))}
          <text
            x={M.left + pw / 2}
            y={H - 8}
            textAnchor="middle"
            fontSize={12}
            className="fill-muted-foreground"
          >
            {xLabel}
          </text>
          <text
            x={14}
            y={M.top + ph / 2}
            textAnchor="middle"
            fontSize={12}
            transform={`rotate(-90 14 ${M.top + ph / 2})`}
            className="fill-muted-foreground"
          >
            {yLabel}
          </text>
          {frontier.length > 1 ? (
            <polyline
              points={frontier.map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")}
              fill="none"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              className="stroke-foreground/60"
            />
          ) : null}
          {labels.map((l) =>
            l.leader ? (
              <line
                key={l.id}
                x1={l.leader.x1}
                y1={l.leader.y1}
                x2={l.leader.x2}
                y2={l.leader.y2}
                className="stroke-muted-foreground"
                strokeWidth={1}
              />
            ) : null
          )}
          {labels.map((l) => {
            const p = points.find((q) => q.model.key === l.id);
            return (
              <text
                key={l.id}
                x={l.x}
                y={l.y}
                textAnchor={l.anchor}
                fontSize={11}
                className={`${p?.frontier ? "font-semibold " : ""}fill-foreground`}
                pointerEvents="none"
              >
                {truncate(p?.model.name ?? "", 22)}
              </text>
            );
          })}
          {[...points].reverse().map((p) => (
            // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a button element
            <g
              key={p.model.key}
              role="button"
              tabIndex={0}
              aria-label={`${p.model.name}, ${p.model.lab_name}, ${formatScore(p.y, unit)} at ${formatCost(p.x, xKind)}`}
              className={`lab-${p.model.lab} cursor-pointer outline-none`}
              onPointerEnter={() => setActive(p.model.key)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(p.model.key)}
              onBlur={() => setActive(null)}
              onClick={() => setActive(p.model.key)}
            >
              <circle cx={sx(p.x)} cy={sy(p.y)} r={14} fill="transparent" />
              <circle
                cx={sx(p.x)}
                cy={sy(p.y)}
                r={active === p.model.key ? 7 : 5}
                fill="var(--lab)"
                strokeWidth={2}
                className="stroke-card"
              />
            </g>
          ))}
          {hot ? (
            <Tip
              x={Math.min(Math.max(sx(hot.x), 90), W - 90)}
              y={Math.max(sy(hot.y) - 12, 66)}
              lines={[
                hot.model.name,
                `${formatScore(hot.y, unit)} · ${formatCost(hot.x, xKind)}`,
                hot.model.lab_name,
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
            <tr>
              <th className="py-1 pr-3 font-medium">Model</th>
              <th className="py-1 pr-3 text-right font-medium">{yLabel}</th>
              <th className="py-1 pr-3 text-right font-medium">{xLabel}</th>
              <th className="py-1 font-medium">
                {vi ? "Biên Pareto" : "Pareto frontier"}
              </th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr
                key={p.model.key}
                className="border-t border-border text-foreground"
              >
                <td className="py-1 pr-3">{p.model.name}</td>
                <td className="py-1 pr-3 text-right tabular-nums">
                  {formatScore(p.y, unit)}
                </td>
                <td className="py-1 pr-3 text-right tabular-nums">
                  {formatCost(p.x, xKind)}
                </td>
                <td className="py-1">
                  {p.frontier ? (vi ? "Có" : "Yes") : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

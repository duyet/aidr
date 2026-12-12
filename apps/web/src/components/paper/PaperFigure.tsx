import type { CSSProperties } from "react";
import type { PaperFigure as Figure, FigureNode } from "../../lib/paper-figure";
import type { Lang } from "../../lib/types";

const LABELS = {
  en: { heading: "At a glance", leadsTo: "leads to", aspect: "Aspect" },
  vi: { heading: "Sơ đồ nhanh", leadsTo: "dẫn tới", aspect: "Khía cạnh" },
} as const;

const HEADING =
  "font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";
const CAPTION =
  "mt-1 text-pretty text-[calc(14px*var(--reader-font-size,1))] leading-[1.45] text-body";

function columns(n: number): CSSProperties {
  return { gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` };
}

function center(index: number, count: number): number {
  return ((index + 0.5) / count) * 100;
}

function Box({
  node,
  last,
  next,
  leadsTo,
}: {
  node: FigureNode;
  last: boolean;
  next: string[];
  leadsTo: string;
}) {
  return (
    <li data-node={node.id} className="px-1">
      <div
        className={`h-full rounded-lg border px-3 py-2 text-center ${
          last
            ? "border-[color-mix(in_srgb,var(--signal)_55%,transparent)] bg-[color-mix(in_srgb,var(--signal)_12%,var(--card))]"
            : "border-border bg-card"
        }`}
      >
        <span className="block text-balance text-[calc(14px*var(--reader-font-size,1))] font-semibold leading-[1.3] text-foreground">
          {node.label}
        </span>
        {node.detail ? (
          <span className="mt-1 block text-pretty text-[calc(12.5px*var(--reader-font-size,1))] leading-[1.4] text-muted-foreground">
            {node.detail}
          </span>
        ) : null}
        {next.length > 0 ? (
          <span className="sr-only">{`, ${leadsTo}: ${next.join(", ")}`}</span>
        ) : null}
      </div>
    </li>
  );
}

function Arrows({
  from,
  to,
  edges,
}: {
  from: FigureNode[];
  to: FigureNode[];
  edges: { from: string; to: string }[];
}) {
  const fromAt = new Map(from.map((n, i) => [n.id, center(i, from.length)]));
  const toAt = new Map(to.map((n, i) => [n.id, center(i, to.length)]));
  const paths = edges.flatMap((e) => {
    const x1 = fromAt.get(e.from);
    const x2 = toAt.get(e.to);
    return x1 === undefined || x2 === undefined
      ? []
      : [
          {
            key: `${e.from}>${e.to}`,
            d: `M ${x1} 0 C ${x1} 12, ${x2} 12, ${x2} 24`,
          },
        ];
  });
  return (
    <div aria-hidden className="text-muted-foreground">
      <svg
        className="block h-5 w-full"
        viewBox="0 0 100 24"
        preserveAspectRatio="none"
        focusable="false"
      >
        {paths.map((p) => (
          <path
            key={p.key}
            data-edge={p.key}
            d={p.d}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <div className="grid" style={columns(to.length)}>
        {to.map((n) => (
          <svg
            key={n.id}
            className="mx-auto block h-[5px] w-2"
            viewBox="0 0 8 5"
            focusable="false"
          >
            <path d="M0 0 L4 5 L8 0 Z" fill="currentColor" />
          </svg>
        ))}
      </div>
    </div>
  );
}

function Flow({
  figure,
  lang,
}: {
  figure: Extract<Figure, { kind: "flow" }>;
  lang: Lang;
}) {
  const t = LABELS[lang];
  const label = new Map(figure.stages.flat().map((n) => [n.id, n.label]));
  const next = (id: string) =>
    figure.edges
      .filter((e) => e.from === id)
      .map((e) => label.get(e.to) ?? e.to);
  return (
    <ol className="flex flex-col">
      {figure.stages.map((stage, s) => (
        <li key={stage.map((n) => n.id).join("+")}>
          {s > 0 ? (
            <Arrows
              from={figure.stages[s - 1]}
              to={stage}
              edges={figure.edges}
            />
          ) : null}
          <ul className="grid" style={columns(stage.length)}>
            {stage.map((node) => (
              <Box
                key={node.id}
                node={node}
                last={s === figure.stages.length - 1}
                next={next(node.id)}
                leadsTo={t.leadsTo}
              />
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function Compare({
  figure,
  lang,
}: {
  figure: Extract<Figure, { kind: "compare" }>;
  lang: Lang;
}) {
  const t = LABELS[lang];
  const cell =
    "px-3 py-2 text-left align-top text-pretty text-[calc(13.5px*var(--reader-font-size,1))] leading-[1.4]";
  const method =
    "bg-[color-mix(in_srgb,var(--signal)_12%,var(--card))] text-foreground";
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr className="border-b border-border bg-muted">
            <th scope="col" className={`${cell} ${HEADING}`}>
              {t.aspect}
            </th>
            <th scope="col" className={`${cell} font-semibold text-foreground`}>
              {figure.baseline}
            </th>
            <th scope="col" className={`${cell} ${method} font-semibold`}>
              {figure.method}
            </th>
          </tr>
        </thead>
        <tbody>
          {figure.rows.map((row) => (
            <tr
              key={row.aspect}
              className="border-b border-border last:border-b-0"
            >
              <th scope="row" className={`${cell} font-medium text-foreground`}>
                {row.aspect}
              </th>
              <td className={`${cell} text-body`}>{row.baseline}</td>
              <td className={`${cell} ${method}`}>{row.method}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The generated diagram of one paper, drawn from its typed data (`lib/paper-figure.ts`). */
export function PaperFigure({ figure, lang }: { figure: Figure; lang: Lang }) {
  const t = LABELS[lang];
  return (
    <figure
      data-figure={figure.kind}
      className="flex flex-col gap-3 rounded-xl border border-border bg-[color-mix(in_srgb,var(--muted)_45%,var(--card))] p-4"
    >
      <figcaption>
        <span className={`block ${HEADING}`}>{t.heading}</span>
        <span className={`block ${CAPTION}`}>{figure.caption}</span>
      </figcaption>
      {figure.kind === "flow" ? (
        <Flow figure={figure} lang={lang} />
      ) : (
        <Compare figure={figure} lang={lang} />
      )}
    </figure>
  );
}

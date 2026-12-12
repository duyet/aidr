import {
  ArrowDown,
  ArrowRight,
  CircleCheck,
  CircleHelp,
  Lightbulb,
  TriangleAlert,
  Workflow,
} from "lucide-react";
import type { ReactNode } from "react";
import type { PaperExplainer } from "../../lib/paper";
import type { Lang } from "../../lib/types";
import { PaperFigure } from "./PaperFigure";

const LABELS = {
  en: {
    figure: "Visual summary of the paper",
    problem: "Problem",
    idea: "Key idea",
    how: "How it works",
    result: "Result",
    limits: "Limits",
  },
  vi: {
    figure: "Tóm tắt trực quan của bài báo",
    problem: "Vấn đề",
    idea: "Ý tưởng chính",
    how: "Cách hoạt động",
    result: "Kết quả",
    limits: "Giới hạn",
  },
} as const;

const NODE_LABEL =
  "flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";
const NODE_TEXT =
  "mt-2 text-pretty text-[calc(15px*var(--reader-font-size,1))] leading-[1.5] text-body";

function Node({
  icon,
  label,
  children,
  tone = "plain",
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  tone?: "plain" | "result";
}) {
  return (
    <section
      className={`flex min-w-0 flex-col rounded-xl border p-4 ${
        tone === "result"
          ? "border-[color-mix(in_srgb,var(--signal)_55%,transparent)] bg-[color-mix(in_srgb,var(--signal)_12%,var(--card))]"
          : "border-border bg-card"
      }`}
    >
      <h3 className={NODE_LABEL}>
        <span aria-hidden className="[&>svg]:size-3.5">
          {icon}
        </span>
        {label}
      </h3>
      {children}
    </section>
  );
}

/** The arrow between two nodes: right on wide screens, down when stacked. */
function Flow() {
  return (
    <div
      aria-hidden
      className="flex items-center justify-center text-muted-foreground"
    >
      <ArrowDown className="size-4 min-[900px]:hidden" strokeWidth={2} />
      <ArrowRight className="hidden size-4 min-[900px]:block" strokeWidth={2} />
    </div>
  );
}

/**
 * The paper as a flow: problem, key idea, the steps of how it works, the
 * result, then its limits. Drawn from the explainer's fields only; no art
 * from the paper is reused.
 */
export function PaperDiagram({
  explainer,
  lang,
}: {
  explainer: PaperExplainer;
  lang: Lang;
}) {
  const t = LABELS[lang];
  return (
    <figure aria-label={t.figure} className="flex flex-col gap-3">
      {explainer.figure ? (
        <PaperFigure figure={explainer.figure} lang={lang} />
      ) : null}
      <div className="grid gap-2 min-[900px]:grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1fr)_1.25rem_minmax(0,1.35fr)_1.25rem_minmax(0,1fr)] min-[900px]:items-stretch">
        <Node icon={<CircleHelp />} label={t.problem}>
          <p className={NODE_TEXT}>{explainer.problem}</p>
        </Node>
        <Flow />
        <Node icon={<Lightbulb />} label={t.idea}>
          <p className={NODE_TEXT}>{explainer.idea}</p>
        </Node>
        <Flow />
        <Node icon={<Workflow />} label={t.how}>
          <ol className="relative mt-2 flex flex-col gap-2.5">
            <span
              aria-hidden
              className="absolute top-3 bottom-3 left-[0.6875rem] w-px bg-border"
            />
            {explainer.steps.map((step, i) => (
              <li key={step} className="relative flex gap-2.5">
                <span
                  aria-hidden
                  className="z-10 flex size-[1.375rem] shrink-0 items-center justify-center rounded-full border border-border bg-muted font-mono text-[11px] font-semibold tabular-nums text-foreground"
                >
                  {i + 1}
                </span>
                <span className="text-pretty text-[calc(14.5px*var(--reader-font-size,1))] leading-[1.45] text-body">
                  {step}
                </span>
              </li>
            ))}
          </ol>
        </Node>
        <Flow />
        <Node icon={<CircleCheck />} label={t.result} tone="result">
          <p className={`${NODE_TEXT} text-foreground`}>{explainer.result}</p>
        </Node>
      </div>
      <aside className="flex gap-2.5 rounded-xl border border-dashed border-input px-4 py-3">
        <TriangleAlert
          aria-hidden
          className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
        />
        <p className="text-pretty text-[calc(14px*var(--reader-font-size,1))] leading-[1.5] text-muted-foreground">
          <span className="font-semibold text-foreground">{t.limits}. </span>
          {explainer.limits}
        </p>
      </aside>
    </figure>
  );
}

import { ArrowRight, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { withLang } from "../../lib/locale-url";
import {
  type PaperOfDay,
  paperExplainerFor,
  paperPath,
  paperTitleFor,
} from "../../lib/paper";
import type { Lang } from "../../lib/types";
import { PaperThumb } from "./PaperThumb";

export function PaperOfDayCard({ lang }: { lang: Lang }) {
  const [paper, setPaper] = useState<PaperOfDay | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/papers?limit=1")
      .then((res) =>
        res.ok ? (res.json() as Promise<{ papers: PaperOfDay[] }>) : null
      )
      .then((body) => {
        if (!cancelled) setPaper(body?.papers[0] ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  if (!paper) return null;
  const vi = lang === "vi";
  const explainer = paperExplainerFor(paper, lang);
  return (
    <a
      href={withLang(paperPath(paper.date), lang)}
      className="group grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-2 rounded-2xl border border-border bg-card px-4 py-4 transition-colors hover:bg-muted sm:grid-cols-[minmax(0,1fr)_10rem] sm:px-5"
    >
      <span className="flex min-w-0 flex-col gap-2">
        <span className="inline-flex w-fit items-center gap-1 rounded-full bg-signal px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-signal-ink">
          <FileText aria-hidden className="size-3" strokeWidth={2.5} />
          {vi ? "Bài báo của ngày" : "Paper of the day"}
        </span>
        <span className="text-balance text-[calc(19px*var(--reader-font-size,1))] font-medium leading-[1.3] text-foreground">
          {paperTitleFor(paper, lang)}
        </span>
        {explainer ? (
          <span className="text-pretty text-[calc(15px*var(--reader-font-size,1))] leading-[1.5] text-body">
            {explainer.tldr}
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1 text-[13px] font-medium text-accent">
          {vi ? "Xem sơ đồ giải thích" : "See the visual summary"}
          <ArrowRight
            aria-hidden
            className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
          />
        </span>
      </span>
      <PaperThumb
        src={paper.thumbnail_url}
        title={paper.title}
        paperId={paper.paper_id}
        className="w-full sm:order-last sm:self-start"
      />
    </a>
  );
}

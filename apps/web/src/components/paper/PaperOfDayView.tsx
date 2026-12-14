import { ArrowUpRight, FileText } from "lucide-react";
import { withLang } from "../../lib/locale-url";
import { EYEBROW, PAGE_TITLE } from "../../lib/page-style";
import {
  PAPERS_INDEX_PATH,
  type PaperOfDay,
  paperExplainerFor,
  paperTitleFor,
} from "../../lib/paper";
import { storyPath } from "../../lib/slug";
import type { Lang } from "../../lib/types";
import { PaperDiagram } from "./PaperDiagram";
import { PaperThumb } from "./PaperThumb";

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

export function PaperOfDayView({
  paper,
  lang,
  headingLevel = "h1",
}: {
  paper: PaperOfDay;
  lang: Lang;
  headingLevel?: "h1" | "h2";
}) {
  const vi = lang === "vi";
  const explainer = paperExplainerFor(paper, lang);
  const Heading = headingLevel;
  const authors = authorLine(paper.authors, lang);
  const why = whyPicked(paper, lang);
  return (
    <article className="flex flex-col gap-5">
      <header className="grid grid-cols-[minmax(0,1fr)] gap-5 sm:grid-cols-[minmax(0,1fr)_17rem] sm:items-start">
        <div className="flex flex-col gap-2.5">
          <p
            className={`${EYEBROW} flex flex-wrap items-center gap-x-3 gap-y-1`}
          >
            <a
              href={withLang(PAPERS_INDEX_PATH, lang)}
              className="inline-flex items-center gap-1 rounded-full bg-signal px-2 py-0.5 font-sans text-[11px] font-bold uppercase tracking-[0.08em] text-signal-ink"
            >
              <FileText aria-hidden className="size-3" strokeWidth={2.5} />
              {vi ? "Bài báo của ngày" : "Paper of the day"}
            </a>
            <time dateTime={paper.date} className="tabular-nums">
              {formatPaperDate(paper.date, lang)}
            </time>
            <span>
              {vi ? "Bản thảo, chưa bình duyệt" : "Preprint, not peer reviewed"}
            </span>
          </p>
          <Heading className={PAGE_TITLE}>{paperTitleFor(paper, lang)}</Heading>
          {authors ? (
            <p className="text-[calc(14px*var(--reader-font-size,1))] text-muted-foreground">
              {authors}
            </p>
          ) : null}
          <p className="flex flex-wrap gap-2 pt-1">
            <a
              href={paper.paper_url}
              target="_blank"
              rel="noopener"
              className="chip"
            >
              {paper.paper_id
                ? `arXiv ${paper.paper_id}`
                : vi
                  ? "Đọc bài báo"
                  : "Read the paper"}
              <ArrowUpRight aria-hidden className="size-3.5" />
            </a>
            <a href={storyPath({ id: paper.item_id }, lang)} className="chip">
              {vi ? "Tin trên AI;DR" : "Story on AI;DR"}
            </a>
          </p>
        </div>
        <PaperThumb
          src={paper.thumbnail_url}
          title={paper.title}
          paperId={paper.paper_id}
          className="w-full sm:order-last"
        />
      </header>
      {explainer ? (
        <>
          <p className="text-pretty text-[calc(18px*var(--reader-font-size,1))] font-medium leading-[1.5] text-foreground">
            {explainer.tldr}
          </p>
          <PaperDiagram explainer={explainer} lang={lang} />
        </>
      ) : (
        <p className="rounded-xl border border-dashed border-border px-4 py-5 text-[calc(15px*var(--reader-font-size,1))] text-muted-foreground">
          {vi
            ? "Phần giải thích tiếng Việt cho bài báo này chưa sẵn sàng. Bài báo vẫn đọc được qua đường dẫn ở trên."
            : "The explanation for this paper is not ready yet. The paper is linked above."}
        </p>
      )}
      <footer className="flex flex-col gap-1 text-[calc(12.5px*var(--reader-font-size,1))] leading-[1.55] text-muted-foreground">
        {why ? <p>{why}</p> : null}
        <p>
          {vi
            ? "AI viết phần giải thích chỉ từ tiêu đề và tóm tắt (abstract) của bài báo; câu nào có con số không có trong tóm tắt đều bị loại. Sơ đồ do AI;DR vẽ. Toàn văn và hình ảnh thuộc về nhóm tác giả."
            : "An AI wrote this explanation from the paper's title and abstract only, and any number the abstract does not state is rejected. The diagram is drawn by AI;DR. The full text and figures belong to the authors."}
        </p>
      </footer>
    </article>
  );
}

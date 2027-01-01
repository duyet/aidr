import { ChevronLeft } from "lucide-react";
import { type ReactNode, useState } from "react";
import { dayArchivePath } from "../../lib/day-archive";
import { categoryLabel, formatDayTitle } from "../../lib/lang";
import { PAGE_TITLE } from "../../lib/page-style";
import { PAPERS_TOPIC } from "../../lib/paper";
import type { Lang } from "../../lib/types";
import { FeedViewControl } from "../FeedViewControl";

/** The home page's one header row: the day, its count, and the topic filters. */
export function HomeHead({
  date,
  prevDate,
  count,
  inBrief,
  selected,
  topics,
  lang,
}: {
  date: string;
  prevDate: string | null;
  count: number;
  inBrief: boolean;
  selected: ReadonlySet<string>;
  topics: ReactNode;
  lang: Lang;
}) {
  const vi = lang === "vi";
  const [open, setOpen] = useState(false);
  const stories = vi ? "tin" : count === 1 ? "story" : "stories";
  const [only] = selected;
  const topicsLabel =
    selected.size === 0
      ? vi
        ? "Mọi chủ đề"
        : "All topics"
      : selected.size === 1
        ? only === PAPERS_TOPIC
          ? vi
            ? "Bài báo"
            : "Papers"
          : categoryLabel(only, lang)
        : `${selected.size} ${vi ? "chủ đề" : "topics"}`;
  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <h2
          className={`${PAGE_TITLE} min-w-0 truncate max-[699px]:text-[17px]`}
        >
          <a
            href={dayArchivePath(date, lang)}
            className="rounded-[6px] hover:text-accent"
          >
            {formatDayTitle(date, lang)}
          </a>
        </h2>
        <p className="text-[12.5px] text-muted-foreground max-[699px]:sr-only">
          {count} {stories}
          {inBrief && (vi ? " trong bản tóm tắt" : " in the brief")}
        </p>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {/* Phones have it in Aa: the day needs the room here. */}
          <FeedViewControl className="max-[699px]:hidden" />
          {prevDate && (
            <a
              href={dayArchivePath(prevDate, lang)}
              aria-label={vi ? "Ngày trước" : "Previous day"}
              className="btn-soft tap w-9 px-0"
            >
              <ChevronLeft aria-hidden />
            </a>
          )}
          {topics && (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className="btn-soft tap px-3"
            >
              {topicsLabel}
            </button>
          )}
        </div>
      </div>
      {open && topics}
    </header>
  );
}

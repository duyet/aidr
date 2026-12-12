import { ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { dayArchivePath } from "../lib/day-archive";
import { formatDayHeading } from "../lib/lang";
import { type RankMark, rankMarks } from "../lib/rank-marks";
import type { DayGroup, Lang } from "../lib/types";
import { Bi } from "./Bi";
import { CategoryLabel } from "./CategoryLabel";
import { anyVotes, StoryRow } from "./StoryRow";

export function useDayMarks(
  date: string,
  ids: string[]
): Map<string, RankMark> {
  const key = ids.join("\n");
  const [marks, setMarks] = useState<Map<string, RankMark>>(() => new Map());
  useEffect(() => {
    const storageKey = `aidr.ranks.${date}`;
    let previous: string[] = [];
    let kept: Record<string, RankMark> = {};
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null") as {
        ids?: unknown;
        marks?: Record<string, RankMark>;
      } | null;
      if (saved && Array.isArray(saved.ids)) {
        previous = saved.ids.filter((id) => typeof id === "string");
      }
      if (saved?.marks) kept = saved.marks;
    } catch {
      previous = [];
    }
    const same =
      previous.length === ids.length &&
      previous.every((id, index) => id === ids[index]);
    const next = same
      ? new Map(Object.entries(kept))
      : rankMarks(previous, ids);
    setMarks(next);
    if (!same) {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ ids, marks: Object.fromEntries(next) })
      );
    }
  }, [date, key]);
  return marks;
}

const LABEL =
  "text-[12.5px] font-bold uppercase leading-tight tracking-[0.07em] text-foreground";

export function DaySection({
  day,
  lang,
  selectedTag,
  linkToDay = false,
  limit,
  onLoadAll,
  firstRank = 1,
  label,
  showVotes = anyVotes(day.items),
}: {
  day: DayGroup;
  lang: Lang;
  selectedTag?: string | null;
  linkToDay?: boolean;
  limit?: number;
  /** Fetch the rest of a day the payload carries only part of
   * (`day.totalItems`). Resolves false when the fetch failed. */
  onLoadAll?: (day: DayGroup) => Promise<boolean>;
  /** Rank of the first row, when a lead story above the list took the ranks
   * before it. */
  firstRank?: number;
  /** Replaces the date heading, for a list the page already dates. */
  label?: ReactNode;
  /** Defaults to whether this day has any vote. */
  showVotes?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const total = day.totalItems ?? day.items.length;
  const visible =
    limit === undefined || expanded ? day.items : day.items.slice(0, limit);
  const marks = useDayMarks(
    day.date,
    day.rankedIds?.slice(0, expanded ? undefined : limit) ??
      visible.map((item) => item.id)
  );
  const hidden = total - visible.length;

  async function loadMore() {
    if (day.totalItems !== undefined && day.totalItems > day.items.length) {
      if (!onLoadAll) return;
      setLoading(true);
      try {
        if (!(await onLoadAll(day))) return;
      } finally {
        setLoading(false);
      }
    }
    setExpanded(true);
  }

  const counts = Object.entries(day.categoryCounts).sort((a, b) => b[1] - a[1]);
  const shown = counts.slice(0, 7);
  const more = counts.length - shown.length;

  return (
    // content-visibility lets the browser skip layout/paint for day
    // sections below the fold; SSR markup stays intact for SEO and
    // find-in-page. contain-intrinsic-size keeps the scrollbar estimate
    // sane until a section first renders (~a day of stories ≈ 1600px).
    // Its paint containment clips at the padding box, so the section pads
    // 12px to hold the rows' hover tint, which bleeds 12px past the text.
    <section className="-mx-3 px-3 [content-visibility:auto] [contain-intrinsic-size:auto_1600px]">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 pb-1.5">
        {label ? (
          <h3 className={LABEL}>{label}</h3>
        ) : (
          <>
            <h2 className={LABEL}>
              {linkToDay ? (
                <a
                  href={dayArchivePath(day.date, lang)}
                  className="rounded-[6px] hover:text-accent"
                >
                  {formatDayHeading(day.date, lang)}
                </a>
              ) : (
                formatDayHeading(day.date, lang)
              )}
            </h2>
            <span className="text-[12.5px] tabular-nums text-muted-foreground">
              {total}{" "}
              {lang === "vi" ? "tin" : total === 1 ? "story" : "stories"}
            </span>
            <span className="hidden flex-wrap gap-x-3.5 text-[12.5px] text-muted-foreground md:flex">
              {shown.map(([name, count]) => (
                <span key={name}>
                  <CategoryLabel name={name} lang={lang} quiet />{" "}
                  <span className="font-medium text-foreground tabular-nums">
                    {count}
                  </span>
                </span>
              ))}
              {more > 0 && (
                <span>{lang === "vi" ? `+${more} nữa` : `+${more} more`}</span>
              )}
            </span>
          </>
        )}
      </div>
      <div className="np-columns">
        {visible.map((item, i) => (
          <StoryRow
            key={item.id}
            item={item}
            index={firstRank + i}
            lang={lang}
            hot={
              firstRank === 1 &&
              i === 0 &&
              item.rank_score > 0 &&
              day.items.length > 1
            }
            selectedTag={selectedTag}
            showVotes={showVotes}
            mark={marks.get(item.id)}
          />
        ))}
      </div>
      {hidden > 0 && (
        <div className="py-3">
          <button
            type="button"
            disabled={loading}
            onClick={loadMore}
            className="btn-link w-full tabular-nums"
          >
            <ChevronDown aria-hidden="true" />
            {loading ? (
              <Bi vi="Đang tải…" en="Loading…" inline />
            ) : (
              <Bi
                vi={`Xem thêm (${hidden})`}
                en={`Load more (${hidden})`}
                inline
              />
            )}
          </button>
        </div>
      )}
    </section>
  );
}

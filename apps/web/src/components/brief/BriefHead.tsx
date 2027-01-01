import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { feedTag } from "../../lib/analytics/schema";
import { track } from "../../lib/analytics/track";
import { dayArchivePath } from "../../lib/day-archive";
import { dayOgDateParts } from "../../lib/day-og";
import { TITLE_KEYWORDS } from "../../lib/highlight";
import { withoutVersion } from "../../lib/keyword-highlight";
import { formatDayTitle } from "../../lib/lang";
import { usePrefs } from "../../lib/prefs";
import type { FeedResponse, Lang } from "../../lib/types";
import { FeedViewControl } from "../FeedViewControl";
import {
  BriefViewSwitch,
  TldrCountSwitch,
  useTldrCount,
} from "../TldrControls";

const TRENDING_NAMES = 2;

/** Trending tags that are a name we know in some version, so "Grok 5" stays and
 *  a headline fragment such as "Scores 60" goes. */
function namesOnly(
  trending: FeedResponse["trending"],
  learned: readonly string[]
): FeedResponse["trending"] {
  const family = (name: string) => withoutVersion(name).toLowerCase();
  const known = new Set([...TITLE_KEYWORDS, ...learned].map(family));
  return trending.filter(({ tag }) => known.has(family(tag)));
}

/** The top of the home card: the day, how to show it, and the topics in it. */
export function BriefHead({
  date,
  prevDate,
  total,
  topics,
  trending,
  learned = [],
  selectedTag,
  onSelectTag,
  lang,
}: {
  date: string;
  prevDate: string | null;
  /** Stories in the brief. */
  total: number;
  topics: ReactNode;
  trending: FeedResponse["trending"];
  learned?: string[];
  selectedTag: string | null;
  onSelectTag: (tag: string | null) => void;
  lang: Lang;
}) {
  const vi = lang === "vi";
  const { prefs } = usePrefs();
  const count = useTldrCount(total, prefs.tldrCount);
  const parts = dayOgDateParts(date, lang);
  const names = namesOnly(trending, learned).slice(0, TRENDING_NAMES);
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex items-center gap-3 max-[699px]:w-full max-[699px]:justify-between">
          <h2 className="min-w-0 text-foreground">
            <a
              href={dayArchivePath(date, lang)}
              className="flex min-w-0 items-center gap-3 rounded-[6px] hover:text-accent"
            >
              <span className="sr-only">{formatDayTitle(date, lang)}</span>
              <span
                aria-hidden="true"
                className="text-[32px] font-semibold leading-none tracking-[-0.03em] tabular-nums"
              >
                {parts.day}
              </span>
              <span
                aria-hidden="true"
                className="flex min-w-0 flex-col font-mono text-[11px] font-normal uppercase leading-[1.45] tracking-[0.1em]"
              >
                <span className="inline-flex items-center gap-1.5 font-medium text-accent">
                  <span className="size-1.5 shrink-0 rounded-full bg-signal" />
                  AI;DR
                </span>
                <span className="truncate text-muted-foreground">
                  {parts.weekday} · {parts.monthYear}
                </span>
              </span>
            </a>
          </h2>
          {prevDate && (
            <a
              href={dayArchivePath(prevDate, lang)}
              aria-label={vi ? "Ngày trước" : "Previous day"}
              className="btn-soft tap w-8 shrink-0 px-0 max-[699px]:w-11"
            >
              <ChevronLeft aria-hidden />
            </a>
          )}
        </div>
        <div className="flex items-center gap-2 max-[699px]:w-full max-[699px]:justify-between">
          {/* Phones have it in Aa: these two switches need the room here. */}
          <FeedViewControl className="max-[699px]:hidden" />
          <BriefViewSwitch lang={lang} />
          {count.selected && prefs.tldrView !== "image" && (
            <TldrCountSwitch
              lang={lang}
              options={count.options}
              selected={count.selected.nominal}
              onChange={count.setCount}
            />
          )}
        </div>
      </div>
      <div className="flex flex-col gap-x-6 gap-y-1 min-[900px]:flex-row min-[900px]:items-center min-[900px]:justify-between">
        {topics && (
          // The row scrolls, so it has to hold the chips' 44px tap boxes itself.
          <div className="min-w-0 max-[699px]:[&_nav]:py-[7px]">{topics}</div>
        )}
        {prefs.sections.trending && names.length > 0 && (
          <p className="flex shrink-0 flex-wrap items-center gap-x-1.5 text-[12.5px] text-muted-foreground max-[699px]:min-h-11">
            <span>{vi ? "Nổi bật:" : "Trending:"}</span>
            {names.map(({ tag }) => {
              const on = selectedTag?.toLowerCase() === tag.toLowerCase();
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    const known =
                      !on &&
                      feedTag(
                        tag,
                        trending.map((t) => t.tag)
                      );
                    if (known) {
                      track("topic_filter", { tag: known, from: "trending" });
                    }
                    onSelectTag(on ? null : tag);
                  }}
                  className="rounded-[6px] px-0.5 font-medium text-foreground underline-offset-[3px] hover:underline aria-pressed:text-accent aria-pressed:underline max-[699px]:min-h-11 max-[699px]:px-1.5"
                >
                  {tag}
                </button>
              );
            })}
          </p>
        )}
      </div>
    </header>
  );
}

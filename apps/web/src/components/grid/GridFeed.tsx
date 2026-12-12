import { type ReactNode, useEffect, useRef, useState } from "react";
import { dayArchivePath } from "../../lib/day-archive";
import { emptyFeedCopy } from "../../lib/empty-feed";
import {
  dayFeedParams,
  GRID_CARD_COUNT,
  homepageFeedUrl,
} from "../../lib/homepage-feed";
import { formatDayHeading } from "../../lib/lang";
import { usePrefs } from "../../lib/prefs";
import { orderDays, tasteDay } from "../../lib/taste";
import { useTaste } from "../../lib/taste-store";
import type { DayGroup, FeedItem, FeedResponse, Lang } from "../../lib/types";
import { Bi } from "../Bi";
import { dayBefore } from "../DayHeader";
import { DayVideo } from "../DayVideo";
import { filterDays } from "../FeedDays";
import { TopicsEmpty } from "../topics/TopicsEmpty";
import { DayStories } from "./DayStories";
import { LoadAccessGate, LoadMore } from "./LoadMore";

/** Empty days one press steps over before it gives up and keeps its place. */
const MAX_EMPTY_DAYS = 14;

/**
 * The home feed as a card grid. The newest day is whole in the first render.
 * Earlier days are not in it: each press of Load more fetches one day and
 * shows it, and only a signed-in reader may press (a signed-out press opens
 * the sign-in prompt and fetches nothing). `feed.days` can hold days the
 * reader has not asked for (a refresh brings back a window), so only the
 * newest day and the days a press revealed are rendered.
 */
export function GridFeed({
  feed,
  lang,
  selectedTag,
  selectedCategories,
  afterCards,
  rail,
  onMergeOlder,
  onLoadDay,
}: {
  feed: FeedResponse;
  lang: Lang;
  selectedTag: string | null;
  selectedCategories: ReadonlySet<string>;
  /** Between the first day's cards and its list (the AI;DR digest). */
  afterCards?: ReactNode;
  /** After the first day, before the earlier days. */
  rail?: ReactNode;
  onMergeOlder: (older: FeedResponse) => void;
  onLoadDay: (day: DayGroup) => void;
}) {
  const { prefs } = usePrefs();
  const taste = useTaste();
  const top = feed.days[0];
  const [revealed, setRevealed] = useState(
    () => new Set(top ? [top.date] : [])
  );
  const [cursor, setCursor] = useState(top?.date ?? null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const filled = useRef(new Set<string>());

  const filtered = filterDays(
    feed.days.filter((day) => revealed.has(day.date)),
    selectedCategories
  );
  const days = orderDays(filtered, prefs, taste, tasteDay(Date.now()));
  const emptiedByTopics = days.length === 0 && filtered.length > 0;
  const first = days[0];
  const lead = first && first.date === top?.date;

  async function loadNextDay() {
    if (!cursor || busy.current) return;
    busy.current = true;
    setLoading(true);
    setFailed(false);
    try {
      let before = cursor;
      for (let step = 0; step < MAX_EMPTY_DAYS; step++) {
        const res = await fetch(homepageFeedUrl({ days: "1", before }, lang));
        if (!res.ok) throw new Error(`feed ${res.status}`);
        const page = (await res.json()) as FeedResponse;
        if (page.days.length > 0) {
          onMergeOlder(page);
          setRevealed((prev) => {
            const next = new Set(prev);
            for (const day of page.days) next.add(day.date);
            return next;
          });
          setCursor(page.days[page.days.length - 1].date);
          return;
        }
        if (!page.hasMore) {
          onMergeOlder(page);
          return;
        }
        // A day with no stories: step back, or the cursor never moves.
        before = dayBefore(before);
      }
      setCursor(before);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  // A reader who shows summaries under the titles gets the first day in
  // full once; the first render carries summaries for the cards only.
  // So do a reader's topics, when they move a story into a card.
  const bare = (i: FeedItem) => i.lazyDetail && !i.summary && !i.summary_vi;
  const needsSummaries =
    (prefs.summaries && Boolean(top?.items.some(bare))) ||
    (prefs.interests.length > 0 &&
      Boolean(lead && first.items.slice(0, 1 + GRID_CARD_COUNT).some(bare)));
  useEffect(() => {
    if (!needsSummaries || !top || filled.current.has(top.date)) return;
    filled.current.add(top.date);
    void (async () => {
      try {
        const res = await fetch(homepageFeedUrl(dayFeedParams(top.date), lang));
        if (!res.ok) return;
        const page = (await res.json()) as FeedResponse;
        const full = page.days.find((d) => d.date === top.date);
        if (full) onLoadDay(full);
      } catch {
        // keep the collapsed rows
      }
    })();
  }, [needsSummaries, top?.date]);

  const video = top?.videos?.[lang] ?? null;
  const total = (day: DayGroup) => day.totalItems ?? day.items.length;

  return (
    <>
      {video && top && (
        <DayVideo
          video={video.youtube_id ? { ...video, short_id: null } : video}
          fallbackTitle={`AI;DR — ${formatDayHeading(top.date, lang)}`}
          lang={lang}
        />
      )}
      {first ? (
        <>
          <h2 className="sr-only">{formatDayHeading(first.date, lang)}</h2>
          <DayStories
            day={first}
            lang={lang}
            selectedTag={selectedTag}
            withLead={Boolean(lead)}
            listLabel={
              lead ? (
                <Bi vi="Tin khác hôm nay" en="More today" />
              ) : (
                <Bi vi="Tin khác" en="More stories" />
              )
            }
            between={afterCards}
          />
        </>
      ) : (
        afterCards
      )}
      {rail}
      {days.slice(1).map((day) => (
        <section
          key={day.date}
          className="flex flex-col gap-(--home-section-gap)"
        >
          <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
            <h2 className="text-[22.5px] font-semibold leading-[1.1] tracking-[-0.015em] text-foreground">
              <a
                href={dayArchivePath(day.date, lang)}
                className="rounded-[6px] hover:text-accent"
              >
                {formatDayHeading(day.date, lang)}
              </a>
            </h2>
            <span className="text-[12.5px] tabular-nums text-muted-foreground">
              {total(day)}{" "}
              {lang === "vi" ? "tin" : total(day) === 1 ? "story" : "stories"}
            </span>
          </div>
          <DayStories
            day={day}
            lang={lang}
            selectedTag={selectedTag}
            withLead={false}
            listLabel={<Bi vi="Tin khác" en="More stories" />}
          />
        </section>
      ))}
      {feed.hasMore && cursor && (
        <LoadAccessGate>
          {(access) => (
            <>
              <LoadMore
                access={access}
                lang={lang}
                loading={loading}
                failed={failed}
                onLoad={() => void loadNextDay()}
              />
              {prefs.infiniteDays && access === "in" && !failed && (
                <EndSentinel
                  onReach={() => void loadNextDay()}
                  watching={!loading}
                  count={revealed.size}
                />
              )}
            </>
          )}
        </LoadAccessGate>
      )}
      {emptiedByTopics && <TopicsEmpty />}
      {days.length === 0 && !emptiedByTopics && (
        <p className="py-16 text-center text-muted-foreground">
          {emptyFeedCopy({
            lang,
            q: undefined,
            selectedCategoryCount: selectedCategories.size,
          })}
        </p>
      )}
    </>
  );
}

/** Calls `onReach` when scrolled near, for a signed-in reader who turned on
 * infinite days. Rebuilt after each load so a short feed keeps loading. */
function EndSentinel({
  onReach,
  watching,
  count,
}: {
  onReach: () => void;
  watching: boolean;
  count: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!watching || !el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onReach();
      },
      { rootMargin: "400px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [watching, count]);
  return <div ref={ref} aria-hidden="true" />;
}

import { ChevronDown, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { emptyFeedCopy } from "../lib/empty-feed";
import {
  DAY_STORY_LIMIT,
  dayFeedParams,
  homepageFeedUrl,
} from "../lib/homepage-feed";
import { formatDayHeading } from "../lib/lang";
import { inTopics } from "../lib/paper";
import { usePrefs } from "../lib/prefs";
import { placeDays, tasteDay } from "../lib/taste";
import { TasteReasons, useTaste } from "../lib/taste-store";
import type { DayGroup, FeedResponse, Lang } from "../lib/types";
import { Bi } from "./Bi";
import { DaySection } from "./DaySection";
import { DayVideo } from "./DayVideo";
import { type LoadAccess, LoadAccessGate, SignInPrompt } from "./grid/LoadMore";
import { LeadStory } from "./LeadStory";
import { anyVotes } from "./StoryRow";
import { TopicsEmpty } from "./topics/TopicsEmpty";

const OLDER_STEP = 5;

export function filterDays(
  days: DayGroup[],
  selected: ReadonlySet<string>
): DayGroup[] {
  if (selected.size === 0) return days;
  return days
    .map((day) => {
      const items = day.items.filter((item) => inTopics(item, selected));
      const categoryCounts: Record<string, number> = {};
      for (const item of items) {
        if (item.category) {
          categoryCounts[item.category] =
            (categoryCounts[item.category] ?? 0) + 1;
        }
      }
      return { ...day, items, categoryCounts, totalItems: undefined };
    })
    .filter((day) => day.items.length > 0);
}

export function FeedDays(props: FeedDaysProps) {
  const [access, setAccess] = useState<LoadAccess>("pending");
  return (
    <>
      <LoadAccessGate>
        {(next) => <AccessReport access={next} onChange={setAccess} />}
      </LoadAccessGate>
      <FeedDaysList {...props} access={access} />
    </>
  );
}

function AccessReport({
  access,
  onChange,
}: {
  access: LoadAccess;
  onChange: (access: LoadAccess) => void;
}) {
  useEffect(() => onChange(access), [access, onChange]);
  return null;
}

interface FeedDaysProps {
  feed: FeedResponse;
  lang: Lang;
  selectedTag: string | null;
  q: string | undefined;
  selectedCategories: ReadonlySet<string>;
  showList?: boolean;
  onMergeOlder: (older: FeedResponse) => void;
  onLoadDay: (day: DayGroup) => void;
}

function FeedDaysList({
  feed,
  lang,
  selectedTag,
  q,
  selectedCategories,
  showList = true,
  onMergeOlder,
  onLoadDay,
  access,
}: FeedDaysProps & { access: LoadAccess }) {
  const { prefs } = usePrefs();
  const taste = useTaste();
  const [extra, setExtra] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [failed, setFailed] = useState(false);
  const [prompting, setPrompting] = useState(false);
  const loading = useRef(false);
  const sentinel = useRef<HTMLDivElement | null>(null);
  const filled = useRef(new Set<string>());

  const loaded = feed.days.length;
  const wanted = (q ? loaded : prefs.feedDays) + extra;
  const filtered = filterDays(feed.days.slice(0, wanted), selectedCategories);
  const placed = q
    ? { days: filtered, reasons: new Map() }
    : placeDays(filtered, prefs, taste, tasteDay(Date.now()));
  const days = placed.days;
  const emptiedByTopics = days.length === 0 && filtered.length > 0;
  const needed = wanted - loaded;
  const canShowMore = loaded > wanted || feed.hasMore;
  const signedIn = access === "in";
  const autoLoad =
    signedIn && showList && !failed && needed > 0 && feed.hasMore;
  const watchEnd =
    signedIn && prefs.infiniteDays && showList && !failed && feed.hasMore;
  const top = feed.days[0];
  const needsSummaries =
    !q &&
    showList &&
    (prefs.summaries || prefs.layout === "newspaper") &&
    Boolean(
      top?.items.some((i) => i.lazyDetail && !i.summary && !i.summary_vi)
    );

  async function loadDay(day: DayGroup): Promise<boolean> {
    try {
      const res = await fetch(homepageFeedUrl(dayFeedParams(day.date), lang));
      if (!res.ok) return false;
      const page = (await res.json()) as FeedResponse;
      const full = page.days.find((d) => d.date === day.date);
      if (!full) return false;
      onLoadDay(full);
      return true;
    } catch {
      return false;
    }
  }

  async function loadOlder(count: number) {
    const oldest = feed.days[feed.days.length - 1]?.date;
    if (!oldest || loading.current) return;
    loading.current = true;
    setLoadingOlder(true);
    try {
      const res = await fetch(
        homepageFeedUrl({ days: String(count), before: oldest }, lang)
      );
      if (!res.ok) throw new Error(`feed ${res.status}`);
      onMergeOlder((await res.json()) as FeedResponse);
    } catch {
      setFailed(true);
    } finally {
      loading.current = false;
      setLoadingOlder(false);
    }
  }

  useEffect(() => {
    if (!signedIn || !prompting) return;
    setPrompting(false);
    setExtra((n) => n + OLDER_STEP);
  }, [signedIn, prompting]);

  useEffect(() => {
    if (autoLoad && !loading.current) void loadOlder(needed);
  }, [autoLoad, needed]);

  useEffect(() => {
    if (!needsSummaries || !top || filled.current.has(top.date)) return;
    filled.current.add(top.date);
    void loadDay(top);
  }, [needsSummaries, top?.date]);

  useEffect(() => {
    const el = sentinel.current;
    if (!watchEnd || !el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !loading.current) {
          setExtra((n) => n + OLDER_STEP);
        }
      },
      { rootMargin: "400px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [watchEnd, loaded]);

  const first = days[0];
  const lead =
    q || !first || first.date !== top?.date ? undefined : first.items[0];
  const ranked: DayGroup[] =
    lead && first
      ? [
          {
            ...first,
            items: first.items.slice(1),
            rankedIds: first.rankedIds?.filter((id) => id !== lead.id),
            totalItems:
              first.totalItems === undefined ? undefined : first.totalItems - 1,
          },
          ...days.slice(1),
        ]
      : days;
  const showVotes = anyVotes(days.flatMap((day) => day.items));
  const video = q ? null : (top?.videos?.[lang] ?? null);

  return (
    <TasteReasons.Provider value={placed.reasons}>
      {video && top && (
        <DayVideo
          video={video.youtube_id ? { ...video, short_id: null } : video}
          fallbackTitle={`AI;DR — ${formatDayHeading(top.date, lang)}`}
          lang={lang}
        />
      )}
      {lead && <LeadStory item={lead} lang={lang} />}
      {showList &&
        ranked.map((day, i) => {
          const listsFromLead = lead !== undefined && i === 0;
          if (day.items.length === 0 && !day.totalItems) return null;
          return (
            <DaySection
              key={day.date}
              day={day}
              lang={lang}
              selectedTag={selectedTag}
              linkToDay
              limit={DAY_STORY_LIMIT}
              onLoadAll={loadDay}
              firstRank={listsFromLead ? 2 : 1}
              label={
                listsFromLead ? (
                  <Bi vi="Tin xếp hạng hôm nay" en="Ranked today" />
                ) : undefined
              }
              showVotes={showVotes}
            />
          );
        })}
      {showList && canShowMore && (
        <div className="flex flex-col items-center gap-3 text-center">
          {loadingOlder && (
            <p
              role="status"
              className="flex items-center gap-2 text-[13px] text-muted-foreground"
            >
              <LoaderCircle
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />
              <Bi vi="Đang tải…" en="Loading…" inline />
            </p>
          )}
          {failed && (
            <p role="alert" className="text-[13px] text-muted-foreground">
              <Bi
                vi="Không tải được các ngày cũ hơn."
                en="Couldn't load older days."
                inline
              />
            </p>
          )}
          <button
            type="button"
            disabled={loadingOlder || access === "pending"}
            onClick={() => {
              if (!signedIn) {
                if (access === "out") setPrompting(true);
                return;
              }
              setFailed(false);
              setExtra((n) => n + OLDER_STEP);
            }}
            className="btn-link"
          >
            <ChevronDown aria-hidden="true" />
            <Bi
              vi={failed ? "Thử lại" : "Ngày cũ hơn"}
              en={failed ? "Try again" : "Older days"}
              inline
            />
          </button>
          {prompting && access === "out" && (
            <SignInPrompt lang={lang} from="list" />
          )}
        </div>
      )}
      {watchEnd && <div ref={sentinel} aria-hidden="true" />}
      {emptiedByTopics && <TopicsEmpty />}
      {days.length === 0 && !emptiedByTopics && (
        <p className="py-16 text-center text-muted-foreground">
          {emptyFeedCopy({
            lang,
            q,
            selectedCategoryCount: selectedCategories.size,
          })}
        </p>
      )}
    </TasteReasons.Provider>
  );
}

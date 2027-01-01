import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BriefHead } from "../components/brief/BriefHead";
import { HomeBrief } from "../components/brief/HomeBrief";
import { HomeHead } from "../components/brief/HomeHead";
import { HomeWeekly } from "../components/brief/HomeWeekly";
import { CategoryNav } from "../components/CategoryNav";
import { DayHeader, dayBefore } from "../components/DayHeader";
import { FeedDays } from "../components/FeedDays";
import { FeedSkeleton } from "../components/FeedSkeleton";
import { FeedViewControl } from "../components/FeedViewControl";
import { GridFeed } from "../components/grid/GridFeed";
import { HomeFaq } from "../components/HomeFaq";
import { HomeRail } from "../components/HomeRail";
import { PaperOfDayCard } from "../components/paper/lazy";
import {
  FEED_SHORTCUTS,
  KBD_CLASS,
  ShortcutSheet,
} from "../components/story-page/ShortcutSheet";
import { TldrSection } from "../components/TldrSection";
import { TopicsPrompt } from "../components/topics/TopicsPrompt";
import { parseAidrLayout } from "../lib/aidr-layout";
import { AIDR_END_ID, AIDR_PAINT_GATE_LINK } from "../lib/aidr-paint-gate";
import { briefStories } from "../lib/brief";
import { dayArchivePath } from "../lib/day-archive";
import { showFeedBrowseChrome } from "../lib/empty-feed";
import { setCachedFeed, setFeedMeta } from "../lib/feed-cache";
import { fetchFeed } from "../lib/feed-fn";
import { headRouteInput } from "../lib/head-route";
import {
  dayStoryCount,
  homepageFeedUrl,
  mergeRefreshedFeed,
} from "../lib/homepage-feed";
import { timeAgo } from "../lib/lang";
import { useLang } from "../lib/lang-context";
import { isPaperItem, PAPERS_TOPIC } from "../lib/paper";
import { usePrefs } from "../lib/prefs";
import { homepageHead } from "../lib/seo";
import { storyPath } from "../lib/slug";
import { arrangeBrief, tasteDay } from "../lib/taste";
import { useSettledTaste } from "../lib/taste-store";
import { displayTldrBullets } from "../lib/tldr-fallback";
import { tldrShownCount } from "../lib/tldr-links";
import type { BriefItem, DayGroup, FeedResponse } from "../lib/types";
import { useFeedKeyNav } from "../lib/use-feed-keynav";
import { pollWhileVisible } from "../lib/visible-poll";

export interface IndexSearch {
  q?: string;
  tag?: string;
  category?: string;
  aidr?: "a" | "b" | "c";
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): IndexSearch => {
    const out: IndexSearch = {};
    if (typeof search.q === "string" && search.q) out.q = search.q;
    if (typeof search.tag === "string" && search.tag) out.tag = search.tag;
    if (typeof search.category === "string" && search.category) {
      out.category = search.category;
    }
    if (search.aidr === "a" || search.aidr === "b" || search.aidr === "c") {
      out.aidr = search.aidr;
    }
    return out;
  },
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps, context }) =>
    fetchFeed({
      data: {
        ...(deps.q ? { q: deps.q } : { days: 3 }),
        lang: context.lang,
      },
    }),
  head: ({ match, loaderData }) => {
    const head = homepageHead(match.context.lang, {
      feed: loaderData,
      route: headRouteInput(match),
    });
    if (match.search.q || !loaderData) return head;
    return { ...head, links: [...(head.links ?? []), AIDR_PAINT_GATE_LINK] };
  },
  component: IndexPage,
});

function IndexPage() {
  const { q, tag, category, aidr } = Route.useSearch();
  const lang = useLang();
  const { prefs } = usePrefs();
  const taste = useSettledTaste();
  const [keysOpen, setKeysOpen] = useState(false);
  useFeedKeyNav({
    onHelp: () => setKeysOpen((v) => !v),
    onEscape: () => setKeysOpen(false),
  });
  const loaderFeed = Route.useLoaderData();
  const [feed, setFeed] = useState<FeedResponse | null>(
    () => loaderFeed ?? null
  );
  const [error, setError] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(
    () => new Set()
  );

  useEffect(() => {
    if (tag) setSelectedTag(tag);
  }, [tag]);
  useEffect(() => {
    if (category) setSelectedCategories(new Set([category]));
  }, [category]);

  useEffect(() => {
    if (loaderFeed) {
      setFeed(loaderFeed);
      setError(false);
      if (!q) setFeedMeta(loaderFeed);
    }
  }, [loaderFeed, q]);

  useEffect(() => {
    let cancelled = false;
    if (!loaderFeed) {
      setFeed(null);
      setError(false);
      fetch(homepageFeedUrl(q ? { q } : { days: "1" }, lang))
        .then((res) => (res.ok ? (res.json() as Promise<FeedResponse>) : null))
        .then((res) => {
          if (cancelled) return;
          if (res) {
            setFeed(res);
            if (!q) setCachedFeed(res, lang);
          } else {
            setError(true);
          }
        })
        .catch(() => {
          if (!cancelled) setError(true);
        });
    }
    const stopRefresh = pollWhileVisible(() => {
      if (q) return;
      fetch(homepageFeedUrl({ days: "3" }, lang))
        .then((res) => (res.ok ? (res.json() as Promise<FeedResponse>) : null))
        .then((res) => {
          if (!cancelled && res) {
            setFeed((prev) => (prev ? mergeRefreshedFeed(prev, res) : res));
            setCachedFeed(res, lang);
          }
        })
        .catch(() => {});
    }, 120_000);
    return () => {
      cancelled = true;
      stopRefresh();
    };
  }, [q, loaderFeed, lang]);

  if (error) {
    return (
      <p className="py-16 text-center text-muted-foreground">
        {lang === "vi"
          ? "Không tải được bảng tin. Thử tải lại trang."
          : "Couldn't load the feed. Try reloading the page."}
      </p>
    );
  }

  if (!feed) return <FeedSkeleton />;

  const bullets = displayTldrBullets(feed.tldr, lang);

  const topicByItemId = new Map<string, string>();
  const categoryByItemId = new Map<string, string>();
  const pathByItemId = new Map<string, string>();
  const tagsByItemId = new Map<string, string[]>();
  const imageByItemId = new Map<string, string>();
  const paperItemIds = new Set<string>();
  const itemById = new Map<string, BriefItem>();
  const linkedItems: BriefItem[] = [
    ...feed.days.flatMap((day) => day.items),
    ...(feed.tldrItems ?? []),
  ];
  for (const item of linkedItems) {
    itemById.set(item.id, item);
    const topic = item.tags[0] ?? item.category;
    if (topic) topicByItemId.set(item.id, topic);
    if (item.category) categoryByItemId.set(item.id, item.category);
    pathByItemId.set(item.id, storyPath(item, lang));
    if (item.tags.length > 0) tagsByItemId.set(item.id, item.tags);
    if (item.image_url) imageByItemId.set(item.id, item.image_url);
  }

  const toggleCategory = (name: string) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const browseChrome = showFeedBrowseChrome(q);

  function mergeOlderDays(older: FeedResponse) {
    setFeed((prev) => {
      if (!prev) return older;
      const incoming = new Set(older.days.map((d) => d.date));
      const merged = [
        ...prev.days.filter((d) => !incoming.has(d.date)),
        ...older.days,
      ].sort((a, b) => b.date.localeCompare(a.date));
      return {
        ...prev,
        days: merged,
        hasMore: older.hasMore,
        totalStories: prev.totalStories + older.totalStories,
      };
    });
  }

  function replaceDay(full: DayGroup) {
    setFeed((prev) =>
      prev
        ? {
            ...prev,
            days: prev.days.map((d) =>
              d.date === full.date ? { ...full, published: d.published } : d
            ),
          }
        : prev
    );
  }

  for (const day of feed.days) {
    for (const item of day.items) {
      if (isPaperItem(item)) paperItemIds.add(item.id);
    }
  }
  const inSelection = (itemIds: readonly string[] = []) =>
    selectedCategories.size === 0 ||
    itemIds.some((id) => {
      const category = categoryByItemId.get(id);
      return (
        (category !== undefined && selectedCategories.has(category)) ||
        (selectedCategories.has(PAPERS_TOPIC) && paperItemIds.has(id))
      );
    });

  const firstDay = feed.days[0];
  const date = firstDay?.date ?? feed.tldr?.date;
  const dayTotal = dayStoryCount(feed);
  const showList = Boolean(q) || prefs.sections.days;
  const grid =
    browseChrome &&
    showList &&
    (prefs.layout !== "newspaper" || prefs.feedView === "grid");

  const secondBullets = prefs.bilingual
    ? displayTldrBullets(feed.tldr, lang === "vi" ? "en" : "vi").filter((b) =>
        inSelection(b.item_ids)
      )
    : undefined;
  const shortcutsHint = (
    <button
      type="button"
      onClick={() => setKeysOpen((v) => !v)}
      aria-expanded={keysOpen}
      className="hidden items-center gap-1.5 rounded-[6px] hover:text-foreground sm:inline-flex [@media(hover:none)_and_(max-width:699px)]:hidden"
    >
      <kbd className={KBD_CLASS}>?</kbd>
      {lang === "vi" ? "Phím tắt" : "Shortcuts"}
    </button>
  );
  const briefOn = !q && prefs.sections.tldr;
  const inBrief = briefOn ? bullets.filter((b) => inSelection(b.item_ids)) : [];
  // The reader's order comes first, then the topic chips, then the count.
  const ordered =
    grid && briefOn
      ? arrangeBrief(
          briefStories(bullets, secondBullets ?? [], itemById, lang, prefs),
          prefs,
          taste,
          tasteDay(Date.now())
        ).filter(({ story }) =>
          inSelection(story.id ? [story.id, ...story.relatedIds] : [])
        )
      : [];
  const stories = ordered.slice(
    0,
    tldrShownCount(ordered.length, prefs.tldrCount)
  );
  const detailCard =
    grid && briefOn && prefs.feedView === "mix" && bullets.length > 0;

  const digest =
    !grid && inBrief.length > 0 ? (
      <div>
        <TldrSection
          bullets={inBrief}
          secondBullets={secondBullets}
          defaultCount={prefs.tldrCount}
          lang={lang}
          totalStories={dayTotal}
          updatedAt={feed.updatedAt}
          lastFetchedAt={feed.lastFetchedAt}
          topicByItemId={topicByItemId}
          categoryByItemId={categoryByItemId}
          pathByItemId={pathByItemId}
          tagsByItemId={tagsByItemId}
          imageByItemId={imageByItemId}
          snapshotDate={feed.tldr?.date}
          dateHref={
            feed.tldr?.date ? dayArchivePath(feed.tldr.date, lang) : undefined
          }
          layout={parseAidrLayout(aidr)}
          layoutLabeled={Boolean(aidr)}
          footerHint={shortcutsHint}
        />
        <span id={AIDR_END_ID} hidden />
      </div>
    ) : null;

  const prevDate =
    date === undefined
      ? null
      : (feed.days[1]?.date ?? (feed.hasMore ? dayBefore(date) : null));
  const topics =
    prefs.sections.categories && feed.categories.length > 0 ? (
      <CategoryNav
        categories={feed.categories}
        selected={selectedCategories}
        onToggle={toggleCategory}
        lang={lang}
        paperCount={paperItemIds.size}
      />
    ) : null;

  return (
    <div className="flex flex-col gap-(--home-section-gap) pt-4">
      <h1 className="sr-only">
        {lang === "vi"
          ? "AI;DR: tin AI xếp hạng mỗi 30 phút"
          : "AI;DR: AI news, ranked every 30 minutes"}
      </h1>
      {q ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-muted-foreground">
          <span>
            {lang === "vi" ? "Kết quả cho" : "Results for"}{" "}
            <span className="font-semibold text-foreground">“{q}”</span> —{" "}
            {feed.totalStories}
          </span>
          <span className="ml-auto flex items-center gap-3">
            <FeedViewControl />
            {feed.lastFetchedAt && (
              <span className="text-xs">
                {lang === "vi" ? "Cập nhật" : "Updated"}{" "}
                {timeAgo(feed.lastFetchedAt, feed.updatedAt, lang)}
              </span>
            )}
          </span>
        </div>
      ) : null}
      {browseChrome && (date || topics) && (
        <div className="flex flex-col gap-3">
          {date && detailCard ? (
            <BriefHead
              date={date}
              prevDate={prevDate}
              total={ordered.length}
              topics={topics}
              trending={feed.trending}
              learned={feed.learnedKeywords}
              selectedTag={selectedTag}
              onSelectTag={setSelectedTag}
              lang={lang}
            />
          ) : date && grid ? (
            <HomeHead
              date={date}
              prevDate={prevDate}
              count={stories.length || dayTotal}
              inBrief={stories.length > 0}
              selected={selectedCategories}
              topics={topics}
              lang={lang}
            />
          ) : (
            <>
              {date && (
                <DayHeader
                  date={date}
                  prevDate={prevDate}
                  total={dayTotal}
                  updatedAt={feed.updatedAt}
                  lastFetchedAt={feed.lastFetchedAt}
                  lang={lang}
                />
              )}
              {topics}
            </>
          )}
          {selectedCategories.has(PAPERS_TOPIC) && (
            <PaperOfDayCard lang={lang} />
          )}
        </div>
      )}
      {digest}
      {grid ? (
        <div className="flex min-w-0 flex-col gap-(--home-section-gap) [--row-pad:var(--home-row-pad)] [--thumb-size:var(--home-thumb-size)]">
          <GridFeed
            feed={feed}
            lang={lang}
            selectedTag={selectedTag}
            selectedCategories={selectedCategories}
            brief={
              stories.length > 0 ? (
                <div>
                  <HomeBrief
                    feed={feed}
                    stories={stories}
                    total={ordered.length}
                    lang={lang}
                    footerHint={shortcutsHint}
                  />
                  <span id={AIDR_END_ID} hidden />
                  <HomeWeekly lang={lang} />
                </div>
              ) : undefined
            }
            briefIds={
              new Set(
                stories.flatMap(({ story }) => (story.id ? [story.id] : []))
              )
            }
            rail={
              prefs.sidebar ? (
                <HomeRail
                  feed={feed}
                  lang={lang}
                  selectedTag={selectedTag}
                  onSelectTag={setSelectedTag}
                  showTrending={prefs.sections.trending}
                  strip
                />
              ) : null
            }
            onMergeOlder={mergeOlderDays}
            onLoadDay={replaceDay}
          />
        </div>
      ) : (
        <div
          className={
            browseChrome
              ? `grid items-start gap-x-(--home-col-gap) gap-y-(--home-section-gap) ${
                  prefs.sidebar
                    ? "min-[900px]:grid-cols-[minmax(0,1fr)_var(--rail-width)]"
                    : ""
                }`
              : undefined
          }
        >
          <div className="flex min-w-0 flex-col gap-(--home-section-gap) [--row-pad:var(--home-row-pad)] [--thumb-size:var(--home-thumb-size)]">
            <FeedDays
              feed={feed}
              lang={lang}
              selectedTag={selectedTag}
              q={q}
              selectedCategories={selectedCategories}
              showList={showList}
              onMergeOlder={mergeOlderDays}
              onLoadDay={replaceDay}
            />
          </div>
          {browseChrome && prefs.sidebar && (
            <HomeRail
              feed={feed}
              lang={lang}
              selectedTag={selectedTag}
              onSelectTag={setSelectedTag}
              showTrending={prefs.sections.trending}
            />
          )}
        </div>
      )}
      {q ? null : <TopicsPrompt />}
      {q ? null : <HomeFaq lang={lang} />}
      {keysOpen && (
        <ShortcutSheet
          lang={lang}
          keys={FEED_SHORTCUTS}
          onClose={() => setKeysOpen(false)}
        />
      )}
    </div>
  );
}

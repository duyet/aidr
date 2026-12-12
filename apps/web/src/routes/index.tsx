import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CategoryNav } from "../components/CategoryNav";
import { DayHeader, dayBefore } from "../components/DayHeader";
import { FeedDays } from "../components/FeedDays";
import { FeedSkeleton } from "../components/FeedSkeleton";
import { GridFeed } from "../components/grid/GridFeed";
import { HomeRail } from "../components/HomeRail";
import { HomeSections } from "../components/HomeSections";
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
import { dayArchivePath } from "../lib/day-archive";
import { showFeedBrowseChrome } from "../lib/empty-feed";
import { setCachedFeed, setFeedMeta } from "../lib/feed-cache";
import { fetchFeed } from "../lib/feed-fn";
import { headRouteInput } from "../lib/head-route";
import { homepageFeedUrl, mergeRefreshedFeed } from "../lib/homepage-feed";
import { timeAgo } from "../lib/lang";
import { useLang } from "../lib/lang-context";
import { isPaperItem, PAPERS_TOPIC } from "../lib/paper";
import { usePrefs } from "../lib/prefs";
import { homepageHead } from "../lib/seo";
import { storyPath } from "../lib/slug";
import { displayTldrBullets } from "../lib/tldr-fallback";
import type { DayGroup, FeedResponse, TldrBullet } from "../lib/types";
import { useFeedKeyNav } from "../lib/use-feed-keynav";
import { pollWhileVisible } from "../lib/visible-poll";

export interface IndexSearch {
  q?: string;
  tag?: string;
  category?: string;
  /** QA-only AI;DR layout: a (default) | b | c. */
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
      // The digest bullets are the only source of story permalinks, and they
      // come from the same SSR payload the AI;DR section paints, so the
      // JSON-LD ItemList can only list links that are in this response.
      feed: loaderData,
      route: headRouteInput(match),
    });
    // Gate the first paint only when the AI;DR section is in this response.
    // A search page has no section, and without loader data the page SSRs
    // FeedSkeleton; either way the marker never comes and the gate would
    // hold paint until the whole document is parsed.
    if (match.search.q || !loaderData) return head;
    return { ...head, links: [...(head.links ?? []), AIDR_PAINT_GATE_LINK] };
  },
  component: IndexPage,
});

function IndexPage() {
  const { q, tag, category, aidr } = Route.useSearch();
  const lang = useLang();
  const { prefs } = usePrefs();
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
  // The server renders every `?tag=`/`?category=` view unfiltered, so all
  // of them share one cached copy per language (edge-cache-routes.ts). The
  // filter starts empty to hydrate that markup, then the effects below apply
  // it.
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(
    () => new Set()
  );

  // Applies ?tag=/?category= after the first render, and again when a
  // header SearchBox "filter" suggestion navigates here while this component
  // is already mounted (SPA nav doesn't remount).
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
      // Rows are not cached for the header typeahead: the loader carries one
      // trimmed day (shapeHomepageFeed), and the typeahead fetches /api/feed
      // itself when the cache is empty.
      if (!q) setFeedMeta(loaderFeed);
    }
  }, [loaderFeed, q]);

  // Client refresh (and first paint when the loader had no D1, e.g. prerender).
  useEffect(() => {
    let cancelled = false;
    if (!loaderFeed) {
      setFeed(null);
      setError(false);
      // One day: the card grid shows the newest day, and earlier days load
      // one at a time behind Load more.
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
        .catch(() => {
          // keep the last good feed
        });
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
  const linkedItems = [
    ...feed.days.flatMap((day) => day.items),
    ...(feed.tldrItems ?? []),
  ];
  for (const item of linkedItems) {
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
      // A day the reader asked for replaces a copy a refresh window cut short.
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
            days: prev.days.map((d) => (d.date === full.date ? full : d)),
          }
        : prev
    );
  }

  for (const day of feed.days) {
    for (const item of day.items) {
      if (isPaperItem(item)) paperItemIds.add(item.id);
    }
  }
  const inSelectedCategory = (bullet: TldrBullet) =>
    bullet.item_ids?.some((id) => {
      const category = categoryByItemId.get(id);
      return (
        (category !== undefined && selectedCategories.has(category)) ||
        (selectedCategories.has(PAPERS_TOPIC) && paperItemIds.has(id))
      );
    }) ?? false;
  const chosen = (list: TldrBullet[]) =>
    selectedCategories.size === 0 ? list : list.filter(inSelectedCategory);

  const firstDay = feed.days[0];
  const date = firstDay?.date ?? feed.tldr?.date;
  const showList = Boolean(q) || prefs.sections.days;
  // The card grid is the home page; search results and the newspaper layout
  // keep the ranked list.
  const grid = browseChrome && showList && prefs.layout !== "newspaper";

  const digest =
    !q && prefs.sections.tldr ? (
      <div>
        <TldrSection
          bullets={chosen(bullets)}
          secondBullets={
            prefs.bilingual
              ? chosen(
                  displayTldrBullets(feed.tldr, lang === "vi" ? "en" : "vi")
                )
              : undefined
          }
          defaultCount={prefs.tldrCount}
          lang={lang}
          totalStories={feed.totalStories}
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
          footerHint={
            <button
              type="button"
              onClick={() => setKeysOpen((v) => !v)}
              aria-expanded={keysOpen}
              className="hidden items-center gap-1.5 rounded-[6px] hover:text-foreground sm:inline-flex [@media(hover:none)]:hidden"
            >
              <kbd className={KBD_CLASS}>?</kbd>
              {lang === "vi" ? "Phím tắt" : "Shortcuts"}
            </button>
          }
        />
        <span id={AIDR_END_ID} hidden />
      </div>
    ) : null;

  return (
    <div className="flex flex-col gap-(--home-section-gap) pt-5">
      <h1 className="sr-only">
        {lang === "vi"
          ? "AI;DR: tin AI xếp hạng mỗi 30 phút"
          : "AI;DR: AI news, ranked every 30 minutes"}
      </h1>
      {q ? (
        <p className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-muted-foreground">
          <span>
            {lang === "vi" ? "Kết quả cho" : "Results for"}{" "}
            <span className="font-semibold text-foreground">“{q}”</span> —{" "}
            {feed.totalStories}
          </span>
          {feed.lastFetchedAt && (
            <span className="text-xs">
              {lang === "vi" ? "Cập nhật" : "Updated"}{" "}
              {timeAgo(feed.lastFetchedAt, feed.updatedAt, lang)}
            </span>
          )}
        </p>
      ) : null}
      {browseChrome && ((date && !grid) || prefs.sections.categories) && (
        <div className="flex flex-col gap-4">
          {date && !grid && (
            <DayHeader
              date={date}
              prevDate={
                feed.days[1]?.date ?? (feed.hasMore ? dayBefore(date) : null)
              }
              total={
                firstDay?.totalItems ??
                firstDay?.items.length ??
                feed.totalStories
              }
              updatedAt={feed.updatedAt}
              lastFetchedAt={feed.lastFetchedAt}
              lang={lang}
            />
          )}
          {prefs.sections.categories && (
            <CategoryNav
              categories={feed.categories}
              selected={selectedCategories}
              onToggle={toggleCategory}
              lang={lang}
              paperCount={paperItemIds.size}
            />
          )}
          {selectedCategories.has(PAPERS_TOPIC) && (
            <PaperOfDayCard lang={lang} />
          )}
        </div>
      )}
      {grid ? null : digest}
      {grid ? (
        <div className="flex min-w-0 flex-col gap-(--home-section-gap) [--row-pad:var(--home-row-pad)] [--thumb-size:var(--home-thumb-size)]">
          <GridFeed
            feed={feed}
            lang={lang}
            selectedTag={selectedTag}
            selectedCategories={selectedCategories}
            afterCards={digest}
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
      {q ? null : <HomeSections />}
      {q ? null : <TopicsPrompt />}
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

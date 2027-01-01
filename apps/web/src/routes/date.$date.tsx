import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Home, Newspaper } from "lucide-react";
import { type ReactNode, useState } from "react";
import { BriefRows } from "../components/brief/BriefRows";
import { DayShare } from "../components/brief/DayShare";
import { DaySection } from "../components/DaySection";
import { DayVideo } from "../components/DayVideo";
import { FeedViewControl } from "../components/FeedViewControl";
import { StoryCard } from "../components/grid/StoryCard";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { NotFoundPage } from "../components/NotFoundPage";
import {
  StoryDialog,
  usePreloadStoryDialog,
} from "../components/story-dialog/lazy";
import { type BriefStory, briefStories } from "../lib/brief";
import {
  dayArchiveMarkdownPath,
  dayArchiveOgPath,
  dayArchivePath,
  dayPageCacheControl,
  isSettledArchiveDate,
} from "../lib/day-archive";
import { fetchDayArchive } from "../lib/day-archive-fn";
import { EDGE_FRESH_HINT_HEADER } from "../lib/edge-cache-window";
import type { DayArchive } from "../lib/feed-queries";
import { headRouteInput } from "../lib/head-route";
import { formatDayHeading, formatDayTitle } from "../lib/lang";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { absoluteSiteUrl } from "../lib/locale-url";
import { notFoundCopy } from "../lib/not-found";
import { NOT_FOUND_HEADER } from "../lib/not-found-status";
import { PAGE_TITLE } from "../lib/page-style";
import { usePrefs } from "../lib/prefs";
import { localizedPageHead, notFoundHead } from "../lib/seo";
import { displayTldrBullets } from "../lib/tldr-fallback";
import type { Lang } from "../lib/types";
import { weekPath } from "../lib/week";

type LoaderResult =
  { kind: "day"; archive: DayArchive } | { kind: "missing"; lang: Lang };

function isEmptyArchive(archive: DayArchive): boolean {
  return !archive.day && !archive.tldr;
}

export const Route = createFileRoute("/date/$date")({
  loader: async ({ params, context }): Promise<LoaderResult> => {
    const archive = await fetchDayArchive({ data: { date: params.date } });
    if (!archive || isEmptyArchive(archive)) {
      return { kind: "missing", lang: context.lang };
    }
    return { kind: "day", archive };
  },
  headers: ({ loaderData, match }): Record<string, string> => {
    if (!loaderData) return loadErrorHeaders(match.context.lang);
    if (loaderData.kind === "missing") {
      return {
        [NOT_FOUND_HEADER]: "1",
        "Cache-Control": "private, no-store",
        "Content-Language": match.context.lang,
        Vary: "Cookie, Accept-Language",
      };
    }
    const explicitLocale =
      match.search.lang !== undefined && match.search.locale === undefined;
    const settled = isSettledArchiveDate(loaderData.archive.date, Date.now());
    return {
      ...(settled ? { [EDGE_FRESH_HINT_HEADER]: "settled" } : {}),
      "Cache-Control": explicitLocale
        ? dayPageCacheControl(loaderData.archive.date, Date.now())
        : "private, no-store",
      "Content-Language": match.context.lang,
      ...(explicitLocale ? {} : { Vary: "Cookie, Accept-Language" }),
    };
  },
  head: ({ loaderData, match }) => {
    if (!loaderData) return loadErrorHead("day", match.context.lang);
    if (loaderData.kind === "missing") {
      return notFoundHead(notFoundCopy(loaderData.lang).documentTitle);
    }
    const lang = match.context.lang;
    const { archive } = loaderData;
    const heading = formatDayHeading(archive.date, lang);
    const count = archive.day?.items.length ?? 0;
    const head = localizedPageHead({
      path: dayArchivePath(archive.date),
      title:
        lang === "vi"
          ? `Tin AI ngày ${heading} | AI;DR`
          : `AI news for ${heading} | AI;DR`,
      description:
        lang === "vi"
          ? `AI;DR và ${count} tin AI được xếp hạng ngày ${heading}.`
          : `The AI;DR digest and ${count} ranked AI stories from ${heading}.`,
      imageUrl: absoluteSiteUrl(dayArchiveOgPath(archive.date), lang),
      lang,
      route: headRouteInput(match),
      dates: { published: archive.publishedAt, modified: archive.modifiedAt },
    });
    return {
      ...head,
      links: [
        ...(head.links ?? []),
        {
          rel: "alternate",
          type: "text/markdown",
          title: "Markdown",
          href: absoluteSiteUrl(dayArchiveMarkdownPath(archive.date), lang),
        },
      ],
    };
  },
  component: DayPage,
  errorComponent: () => <LoadErrorPage subject="day" />,
});

function DayArrow({
  date,
  label,
  lang,
  children,
}: {
  date: string | null;
  label: string;
  lang: Lang;
  children: ReactNode;
}) {
  const arrow = "btn-soft tap w-9 px-0";
  return date ? (
    <a href={dayArchivePath(date, lang)} aria-label={label} className={arrow}>
      {children}
    </a>
  ) : (
    <button type="button" disabled aria-label={label} className={arrow}>
      {children}
    </button>
  );
}

/** The date is the navigation: a day back, the date, a day on. */
function DayNav({ archive, lang }: { archive: DayArchive; lang: Lang }) {
  const vi = lang === "vi";
  const total = archive.day?.items.length ?? 0;
  const stories = vi ? "tin" : total === 1 ? "story" : "stories";
  return (
    <nav
      aria-label={vi ? "Chuyển ngày" : "Day navigation"}
      className="flex items-center justify-between gap-2 pt-3"
    >
      <DayArrow
        date={archive.prevDate}
        label={vi ? "Ngày trước" : "Previous day"}
        lang={lang}
      >
        <ChevronLeft aria-hidden />
      </DayArrow>
      <div className="min-w-0 text-center">
        <h1 className={`${PAGE_TITLE} max-[699px]:text-[17px]`}>
          {formatDayTitle(archive.date, lang)}
        </h1>
        <p className="text-[12.5px] text-muted-foreground">
          {archive.date.slice(0, 4)} · {total} {stories}
        </p>
      </div>
      <DayArrow
        date={archive.nextDate}
        label={vi ? "Ngày sau" : "Next day"}
        lang={lang}
      >
        <ChevronRight aria-hidden />
      </DayArrow>
    </nav>
  );
}

function DayContent({ archive, lang }: { archive: DayArchive; lang: Lang }) {
  const vi = lang === "vi";
  const { prefs } = usePrefs();
  const [showAll, setShowAll] = useState(false);
  const [reading, setReading] = useState<BriefStory | null>(null);
  usePreloadStoryDialog();
  const items = archive.day?.items ?? [];
  const brief = briefStories(
    displayTldrBullets(archive.tldr, lang),
    prefs.bilingual ? displayTldrBullets(archive.tldr, vi ? "en" : "vi") : [],
    new Map(items.map((item) => [item.id, item])),
    lang,
    prefs
  );
  const all = showAll || brief.length === 0;
  const video = archive.videos[lang];

  return (
    <div>
      <DayNav archive={archive} lang={lang} />
      <div className="flex flex-wrap items-center gap-2 py-3">
        {brief.length > 0 && archive.day && (
          <>
            <button
              type="button"
              aria-pressed={!all}
              onClick={() => setShowAll(false)}
              className="chip tap"
            >
              {vi ? "Tóm tắt" : "Brief"}
            </button>
            <button
              type="button"
              aria-pressed={all}
              onClick={() => setShowAll(true)}
              className="chip tap"
            >
              {vi ? "Mọi tin" : "All stories"}
            </button>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <FeedViewControl />
          {items.length > 0 && (
            <DayShare date={archive.date} items={items} lang={lang} />
          )}
        </div>
      </div>
      {brief.length > 0 && (
        <div hidden={all}>
          <BriefRows
            // A past day keeps its own order for everyone.
            stories={brief.map((story) => ({
              story,
              reason: { kind: "rank" },
              raised: false,
            }))}
            lang={lang}
            onRead={setReading}
          />
          {reading?.id && (
            <StoryDialog
              idPrefix={reading.id}
              relatedIds={reading.relatedIds}
              lang={lang}
              onClose={() => setReading(null)}
            />
          )}
        </div>
      )}
      {archive.day ? (
        <div hidden={!all} className="feed-swap">
          {prefs.feedView === "grid" ? (
            <div className="feed-cards">
              <div className="feed-card-grid">
                {items.map((item, i) => (
                  <StoryCard
                    key={item.id}
                    item={item}
                    lang={lang}
                    priority={i < 3}
                  />
                ))}
              </div>
            </div>
          ) : (
            <DaySection day={archive.day} lang={lang} underDayTitle />
          )}
        </div>
      ) : (
        <p className="py-16 text-center text-muted-foreground">
          {vi
            ? "Không có tin nào được đăng trong ngày này."
            : "No stories were published on this day."}
        </p>
      )}
      {video && (
        <div className="mt-8">
          <DayVideo
            video={video}
            fallbackTitle={`AI;DR — ${formatDayHeading(archive.date, lang)}`}
            lang={lang}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2 pt-5">
        {!all && archive.day && (
          <button
            type="button"
            onClick={() => {
              setShowAll(true);
              window.scrollTo({ top: 0 });
            }}
            className="btn-primary tap"
          >
            {vi ? `Xem cả ${items.length} tin` : `All ${items.length} stories`}
          </button>
        )}
        {archive.week && (
          <a href={weekPath(archive.week, lang)} className="btn-soft tap">
            <Newspaper aria-hidden />
            {vi ? "Bản tin tuần" : "Weekly edition"}
          </a>
        )}
        <Link to="/" search={{ lang }} className="btn-soft tap">
          <Home aria-hidden />
          {vi ? "Bảng tin hôm nay" : "Live feed"}
        </Link>
      </div>
    </div>
  );
}

function DayPage() {
  const data = Route.useLoaderData();
  const lang = useLang();
  if (data.kind === "missing") return <NotFoundPage />;
  return <DayContent archive={data.archive} lang={lang} />;
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Home, Newspaper } from "lucide-react";
import { CopyTextButton } from "../components/CopyTextButton";
import { DayBriefing } from "../components/DayBriefing";
import { DaySection } from "../components/DaySection";
import { DayVideo } from "../components/DayVideo";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { NotFoundPage } from "../components/NotFoundPage";
import { TldrSection } from "../components/TldrSection";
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
import { formatDayHeading } from "../lib/lang";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { absoluteSiteUrl } from "../lib/locale-url";
import { notFoundCopy } from "../lib/not-found";
import { NOT_FOUND_HEADER } from "../lib/not-found-status";
import { PAGE_TITLE } from "../lib/page-style";
import { usePrefs } from "../lib/prefs";
import { localizedPageHead, notFoundHead } from "../lib/seo";
import { dayShareText } from "../lib/share-text";
import { storyPath } from "../lib/slug";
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

/** The full date, or day and month alone on a phone. */
function DayName({ date, lang }: { date: string; lang: Lang }) {
  const short = new Date(`${date}T00:00:00Z`).toLocaleDateString(
    lang === "vi" ? "vi-VN" : "en-US",
    {
      month: lang === "vi" ? "numeric" : "short",
      day: "numeric",
      timeZone: "UTC",
    }
  );
  return (
    <>
      <span className="min-[700px]:hidden">{short}</span>
      <span className="max-[699px]:hidden">{formatDayHeading(date, lang)}</span>
    </>
  );
}

function DayNav({ archive, lang }: { archive: DayArchive; lang: Lang }) {
  const pill = "btn-soft max-[699px]:h-11";
  const datePill = `${pill} gap-1 px-3`;
  const iconPill = `${pill} max-[699px]:w-11 max-[699px]:px-0`;
  const muted = `${pill} pointer-events-none opacity-40`;
  const prevLabel = lang === "vi" ? "Ngày trước" : "Previous day";
  const nextLabel = lang === "vi" ? "Ngày sau" : "Next day";
  return (
    <nav
      aria-label={lang === "vi" ? "Chuyển ngày" : "Day navigation"}
      className="flex flex-wrap items-center justify-between gap-1 py-4"
    >
      <div className="flex items-center gap-1">
        {archive.prevDate ? (
          <a
            href={dayArchivePath(archive.prevDate, lang)}
            className={datePill}
            title={prevLabel}
          >
            <ChevronLeft className="size-4" aria-hidden />
            <DayName date={archive.prevDate} lang={lang} />
          </a>
        ) : null}
        {archive.nextDate ? (
          <a
            href={dayArchivePath(archive.nextDate, lang)}
            className={datePill}
            title={nextLabel}
          >
            <DayName date={archive.nextDate} lang={lang} />
            <ChevronRight className="size-4" aria-hidden />
          </a>
        ) : (
          <span className={muted} aria-hidden>
            {nextLabel}
            <ChevronRight className="size-4" />
          </span>
        )}
      </div>
      <div className="flex items-center gap-1">
        {archive.week ? (
          <a href={weekPath(archive.week, lang)} className={iconPill}>
            <Newspaper className="size-4" aria-hidden />
            <span className="max-[699px]:sr-only">
              {lang === "vi" ? "Bản tin tuần" : "Weekly edition"}
            </span>
          </a>
        ) : null}
        <Link to="/" search={{ lang }} className={iconPill}>
          <Home className="size-4" aria-hidden />
          <span className="max-[699px]:sr-only">
            {lang === "vi" ? "Bảng tin hôm nay" : "Live feed"}
          </span>
        </Link>
      </div>
    </nav>
  );
}

function DayContent({ archive, lang }: { archive: DayArchive; lang: Lang }) {
  const { prefs } = usePrefs();
  const items = archive.day?.items ?? [];
  const bullets = displayTldrBullets(archive.tldr, lang);
  const heading = formatDayHeading(archive.date, lang);

  const topicByItemId = new Map<string, string>();
  const categoryByItemId = new Map<string, string>();
  const pathByItemId = new Map<string, string>();
  const tagsByItemId = new Map<string, string[]>();
  const imageByItemId = new Map<string, string>();
  for (const item of items) {
    const topic = item.tags[0] ?? item.category;
    if (topic) topicByItemId.set(item.id, topic);
    if (item.category) categoryByItemId.set(item.id, item.category);
    pathByItemId.set(item.id, storyPath(item, lang));
    if (item.tags.length > 0) tagsByItemId.set(item.id, item.tags);
    if (item.image_url) imageByItemId.set(item.id, item.image_url);
  }

  const video = archive.videos[lang];
  const hero = video ? (
    <DayVideo video={video} fallbackTitle={`AI;DR — ${heading}`} lang={lang} />
  ) : items.length > 0 ? (
    <a
      href={dayArchiveOgPath(archive.date, lang)}
      target="_blank"
      rel="noopener"
      className="block overflow-hidden rounded-[10px] border border-border bg-muted"
    >
      <img
        src={dayArchiveOgPath(archive.date, lang)}
        width={1200}
        height={630}
        alt={
          lang === "vi"
            ? `Top tin AI ngày ${heading}`
            : `Top AI stories, ${heading}`
        }
        fetchPriority="high"
        className="aspect-[1200/630] h-auto w-full"
      />
    </a>
  ) : null;

  const tldr =
    bullets.length > 0 ? (
      <TldrSection
        bullets={bullets}
        defaultCount={prefs.tldrCount}
        lang={lang}
        totalStories={items.length}
        updatedAt={0}
        lastFetchedAt={null}
        topicByItemId={topicByItemId}
        categoryByItemId={categoryByItemId}
        pathByItemId={pathByItemId}
        tagsByItemId={tagsByItemId}
        imageByItemId={imageByItemId}
        snapshotDate={archive.tldr?.date}
        singleColumn={Boolean(hero)}
        showFreshness={false}
      />
    ) : null;

  return (
    <div>
      <DayNav archive={archive} lang={lang} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className={PAGE_TITLE}>{heading}</h1>
        {items.length > 0 && (
          <CopyTextButton
            text={dayShareText(archive.date, items, lang)}
            label={
              lang === "vi" ? "Chép AI;DR để đăng" : "Copy AI;DR for social"
            }
            lang={lang}
          />
        )}
      </div>
      {hero ? (
        <div className="mt-5 grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          {hero}
          {bullets.length > 0 && (
            <div className="relative min-h-[18rem]">
              <div className="md:absolute md:inset-0">
                <DayBriefing
                  bullets={bullets}
                  date={archive.date}
                  lang={lang}
                  topicByItemId={topicByItemId}
                  categoryByItemId={categoryByItemId}
                  pathByItemId={pathByItemId}
                  tagsByItemId={tagsByItemId}
                  imageByItemId={imageByItemId}
                />
              </div>
            </div>
          )}
        </div>
      ) : (
        tldr
      )}
      {archive.day ? (
        <div className="mt-8">
          <DaySection day={archive.day} lang={lang} />
        </div>
      ) : (
        <p className="py-16 text-center text-muted-foreground">
          {lang === "vi"
            ? "Không có tin nào được đăng trong ngày này."
            : "No stories were published on this day."}
        </p>
      )}
      <DayNav archive={archive} lang={lang} />
    </div>
  );
}

function DayPage() {
  const data = Route.useLoaderData();
  const lang = useLang();
  if (data.kind === "missing") return <NotFoundPage />;
  return <DayContent archive={data.archive} lang={lang} />;
}

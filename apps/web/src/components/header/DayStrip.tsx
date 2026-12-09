import { useMatches, useRouterState } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { dayArchivePath } from "../../lib/day-archive";
import { formatDayHeading, timeAgo } from "../../lib/lang";
import { usePrefs } from "../../lib/prefs";
import type { FeedResponse, Lang } from "../../lib/types";
import { dayBefore } from "../DayHeader";

const ARROW =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40";

function Arrow({
  href,
  label,
  children,
}: {
  /** Null renders a disabled button. */
  href: string | null;
  label: string;
  children: ReactNode;
}) {
  return href ? (
    <a href={href} aria-label={label} className={ARROW}>
      {children}
    </a>
  ) : (
    <button type="button" disabled aria-label={label} className={ARROW}>
      {children}
    </button>
  );
}

/**
 * The day the home page shows, as a second row of the sticky header: previous
 * day, the date with its story count, next day. It reads the home route's
 * loader data from the router matches, so the server renders it with the page
 * and it never moves after hydration. It shows on the card grid only: not on
 * other routes, not on a search, not in the newspaper layout (which has its
 * own masthead).
 */
export function DayStrip({ lang }: { lang: Lang }) {
  const { prefs } = usePrefs();
  const feed = useMatches({
    select: (matches) =>
      matches.find((match) => match.routeId === "/")?.loaderData as
        | FeedResponse
        | null
        | undefined,
  });
  const q = useRouterState({
    select: (s) => (s.location.search as { q?: string }).q,
  });
  const first = feed?.days[0];
  if (!first || q || prefs.layout === "newspaper" || !prefs.sections.days) {
    return null;
  }
  const total = first.totalItems ?? first.items.length;
  const prevDate =
    feed?.days[1]?.date ?? (feed?.hasMore ? dayBefore(first.date) : null);
  const count = lang === "vi" ? `${total} tin` : `${total} stories`;
  const updated =
    feed?.lastFetchedAt != null
      ? timeAgo(feed.lastFetchedAt, feed.updatedAt, lang)
      : null;
  return (
    <nav
      aria-label={lang === "vi" ? "Ngày đang xem" : "Day"}
      className="mx-auto flex h-10 max-w-[1080px] items-center justify-center gap-1 px-4 sm:px-6 lg:px-8"
    >
      <Arrow
        href={prevDate ? dayArchivePath(prevDate, lang) : null}
        label={lang === "vi" ? "Ngày trước" : "Previous day"}
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
      </Arrow>
      <a
        href={dayArchivePath(first.date, lang)}
        className="flex min-w-0 items-baseline gap-2 rounded-md px-2"
      >
        <span className="truncate text-[14px] font-semibold text-foreground">
          {formatDayHeading(first.date, lang)}
        </span>
        <span
          className="shrink-0 text-[12.5px] text-muted-foreground"
          suppressHydrationWarning
        >
          {count}
          {updated && (
            <span className="max-[480px]:hidden">
              {lang === "vi"
                ? ` · cập nhật ${updated}`
                : ` · updated ${updated}`}
            </span>
          )}
        </span>
      </a>
      <Arrow href={null} label={lang === "vi" ? "Ngày sau" : "Next day"}>
        <ChevronRight aria-hidden="true" className="size-4" />
      </Arrow>
    </nav>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { CalendarPage } from "../components/calendar/CalendarPage";
import { CALENDAR_PATH } from "../lib/calendar";
import { fetchCalendarMonth } from "../lib/calendar-fn";
import { latestArchiveDate } from "../lib/day-archive";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { localizedPageHead } from "../lib/seo";

export interface CalendarSearch {
  month?: string;
}

const CALENDAR_CACHE_CONTROL =
  "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600";

export const Route = createFileRoute("/calendar")({
  validateSearch: (search: Record<string, unknown>): CalendarSearch =>
    typeof search.month === "string" && search.month
      ? { month: search.month }
      : {},
  loaderDeps: ({ search }) => ({ month: search.month }),
  loader: async ({ deps }) => ({
    cal: await fetchCalendarMonth({ data: { month: deps.month } }),
    today: latestArchiveDate(Date.now()),
  }),
  headers: ({ match }): Record<string, string> => {
    const explicitLocale =
      match.search.lang !== undefined && match.search.locale === undefined;
    return {
      "Cache-Control": explicitLocale
        ? CALENDAR_CACHE_CONTROL
        : "private, no-store",
      "Content-Language": match.context.lang,
      ...(explicitLocale ? {} : { Vary: "Cookie, Accept-Language" }),
    };
  },
  head: ({ match }) => {
    const lang = match.context.lang;
    return localizedPageHead({
      path: CALENDAR_PATH,
      title:
        lang === "vi"
          ? "Lịch tin AI: các số báo theo ngày | AI;DR"
          : "AI news calendar: past editions by date | AI;DR",
      description:
        lang === "vi"
          ? "Chọn một ngày trên lịch để đọc lại tin AI hôm đó. Mỗi ngày có tin đứng đầu và đường dẫn đến bản tin đã xếp hạng."
          : "Pick a date to read that day's AI news. The calendar shows each day's top AI story and opens its ranked AI;DR edition.",
      lang,
      route: headRouteInput(match),
    });
  },
  component: CalendarRoute,
});

function CalendarRoute() {
  const { cal, today } = Route.useLoaderData();
  const lang = useLang();

  if (!cal) {
    return (
      <p className="py-16 text-center text-muted-foreground">
        {lang === "vi"
          ? "Không tải được lịch."
          : "The calendar could not be loaded."}
      </p>
    );
  }

  return <CalendarPage cal={cal} lang={lang} today={today} />;
}

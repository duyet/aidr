import { createFileRoute } from "@tanstack/react-router";
import { LoadErrorPage } from "../components/LoadErrorPage";
import { OpenWeekRow } from "../components/OpenWeekRow";
import { WeeklySignupPanel } from "../components/WeeklySubscribeCta";
import {
  LatestIssue,
  PastIssueRow,
  WeeksLinks,
} from "../components/WeeksIndex";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { loadErrorHead, loadErrorHeaders } from "../lib/load-error";
import { PAGE_TITLE } from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";
import { WEEKS_INDEX_PATH } from "../lib/week";
import { fetchCurrentOpenWeek, fetchWeekIndex } from "../lib/week-fn";
import { weeklyTitle } from "../lib/weekly-title";

const INDEX_CACHE_CONTROL =
  "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600";

export interface WeeksSearch {
  month?: string;
}

export const Route = createFileRoute("/weeks")({
  validateSearch: (search: Record<string, unknown>): WeeksSearch =>
    typeof search.month === "string" && search.month
      ? { month: search.month }
      : {},
  loader: async () => {
    const [weeks, open] = await Promise.all([
      fetchWeekIndex(),
      fetchCurrentOpenWeek(),
    ]);
    return { weeks, open };
  },
  headers: ({ loaderData, match }): Record<string, string> => {
    if (!loaderData) return loadErrorHeaders(match.context.lang);
    const explicitLocale =
      match.search.lang !== undefined && match.search.locale === undefined;
    return {
      "Cache-Control": explicitLocale
        ? INDEX_CACHE_CONTROL
        : "private, no-store",
      "Content-Language": match.context.lang,
      ...(explicitLocale ? {} : { Vary: "Cookie, Accept-Language" }),
    };
  },
  head: ({ loaderData, match }) => {
    const lang = match.context.lang;
    if (!loaderData) return loadErrorHead("weeks", lang);
    return localizedPageHead({
      path: WEEKS_INDEX_PATH,
      title:
        lang === "vi"
          ? `Tin AI theo tuần: mọi số ${weeklyTitle(lang)}`
          : `AI news by week: every ${weeklyTitle(lang)} issue`,
      description:
        lang === "vi"
          ? "Tin AI theo từng tuần. Mỗi số chọn ra những tin đáng đọc nhất trong tuần từ bản tin hằng ngày của AI;DR."
          : "AI news week by week. Each issue picks the AI stories that mattered most that week from the AI;DR daily editions.",
      lang,
      route: headRouteInput(match),
    });
  },
  component: WeeksPage,
  errorComponent: () => <LoadErrorPage subject="weeks" />,
});

function WeeksPage() {
  const { weeks, open } = Route.useLoaderData();
  const lang = useLang();
  const vi = lang === "vi";
  const [latest, ...past] = weeks;
  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl pt-4 pb-6">
      <h1 className={PAGE_TITLE}>{weeklyTitle(lang)}</h1>
      {latest ? <LatestIssue week={latest} lang={lang} /> : null}
      <WeeklySignupPanel lang={lang} />
      {weeks.length === 0 && !open ? (
        <p className="py-10 text-center text-[calc(15px*var(--reader-font-size,1))] text-muted-foreground">
          {vi
            ? "Số đầu tiên sẽ ra sau khi tuần này kết thúc. Đăng ký ở trên để nhận ngay khi có."
            : "The first issue comes out once this week closes. Subscribe above to get it the moment it lands."}
        </p>
      ) : (
        <ol className="mt-3">
          {open ? <OpenWeekRow open={open} lang={lang} /> : null}
          {past.map((week) => (
            <PastIssueRow key={week.week} week={week} lang={lang} />
          ))}
        </ol>
      )}
      <WeeksLinks lang={lang} />
    </div>
  );
}

import { ArrowRight } from "lucide-react";
import { calendarPath } from "../lib/calendar";
import { withLang } from "../lib/locale-url";
import type { Lang } from "../lib/types";
import { formatWeekRange, weekPath } from "../lib/week";
import { leadStoryHeadline, type WeekSummary } from "../lib/week-model";
import { BLANK_IF_BROKEN, smallPicture } from "./calendar/shared";
import { WeekThumb } from "./WeekThumb";

const TOP_SHOWN = 3;
const INTRO_MAX = 120;

export function storyCount(n: number, vi: boolean): string {
  if (vi) return `${n} tin`;
  return n === 1 ? "1 story" : `${n} stories`;
}

function issueLine(week: WeekSummary, lang: Lang): string {
  const vi = lang === "vi";
  return `${vi ? "Số" : "Issue"} ${week.issue} · ${formatWeekRange(week.start_date, week.end_date, lang)}`;
}

/**
 * The headline of a past issue: its lead story's title in the reader's
 * language, else the issue intro in that language. Never the other language.
 */
export function pastIssueHeadline(
  week: WeekSummary,
  lang: Lang
): string | null {
  const title = lang === "vi" ? week.lead_title_vi : week.lead_title;
  if (title?.trim()) return title.trim();
  const intro = (lang === "vi" ? week.intro_vi : week.intro_en)?.trim();
  if (!intro) return null;
  return intro.length > INTRO_MAX ? `${intro.slice(0, INTRO_MAX - 1)}…` : intro;
}

/** The newest issue: picture, dates, its top three stories and one way in. */
export function LatestIssue({ week, lang }: { week: WeekSummary; lang: Lang }) {
  const vi = lang === "vi";
  const href = weekPath(week.week, lang);
  const top = (week.top ?? [])
    .flatMap((story) => {
      const headline = leadStoryHeadline(story, lang);
      return headline ? [{ rank: story.rank, headline }] : [];
    })
    .slice(0, TOP_SHOWN);
  return (
    <section className="mt-5">
      {week.image_url ? (
        <a href={href} aria-label={issueLine(week, lang)} className="block">
          <img
            src={smallPicture(week.lead_id, week.image_url)}
            alt=""
            referrerPolicy="no-referrer"
            {...BLANK_IF_BROKEN}
            className="aspect-video w-full rounded-2xl bg-muted object-cover"
          />
        </a>
      ) : null}
      <p className="mt-3 text-[calc(13px*var(--reader-font-size,1))] leading-[1.5] text-muted-foreground tabular-nums">
        {issueLine(week, lang)}
      </p>
      {top.length > 0 ? (
        <ol className="mt-1">
          {top.map((story, index) => (
            <li key={story.rank} className="flex gap-2.5 py-1.5">
              <span className="w-4 shrink-0 text-right font-semibold tabular-nums text-accent">
                {index + 1}
              </span>
              <a
                href={href}
                className={`min-w-0 text-foreground hover:text-accent ${
                  index === 0
                    ? "text-[calc(22px*var(--reader-font-size,1))] leading-[1.2] font-bold tracking-[-0.03em]"
                    : "text-[calc(16px*var(--reader-font-size,1))] leading-[1.4]"
                }`}
              >
                {story.headline}
              </a>
            </li>
          ))}
        </ol>
      ) : null}
      <a href={href} className="btn-primary mt-3 max-[699px]:h-11">
        {vi
          ? `Đọc cả ${storyCount(week.stories, true)}`
          : `Read all ${storyCount(week.stories, false)}`}
        <ArrowRight aria-hidden />
      </a>
    </section>
  );
}

export function PastIssueRow({
  week,
  lang,
}: {
  week: WeekSummary;
  lang: Lang;
}) {
  const headline = pastIssueHeadline(week, lang);
  return (
    <li>
      <a
        href={weekPath(week.week, lang)}
        className="group flex min-h-14 items-center gap-3 rounded-xl py-2 transition-colors hover:bg-muted/40"
      >
        <WeekThumb week={week} />
        <div className="min-w-0 flex-1">
          <p className="text-[calc(13px*var(--reader-font-size,1))] leading-[1.5] text-muted-foreground tabular-nums">
            {issueLine(week, lang)}
          </p>
          {headline ? (
            <p className="line-clamp-2 text-[calc(16px*var(--reader-font-size,1))] leading-[1.35] font-semibold tracking-[-0.01em] text-foreground group-hover:text-accent">
              {headline}
            </p>
          ) : null}
        </div>
      </a>
    </li>
  );
}

export function WeeksLinks({ lang }: { lang: Lang }) {
  const vi = lang === "vi";
  const link =
    "text-accent hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center";
  return (
    <p className="mt-8 flex flex-wrap gap-x-5 text-[calc(14px*var(--reader-font-size,1))]">
      <a href={calendarPath(undefined, lang)} className={link}>
        {vi ? "Xem lịch các số báo" : "Browse every day in the calendar"}
      </a>
      <a href={withLang("/subscribe?tab=rss", lang)} className={link}>
        {vi ? "Theo dõi qua RSS" : "Follow the RSS feed"}
      </a>
    </p>
  );
}

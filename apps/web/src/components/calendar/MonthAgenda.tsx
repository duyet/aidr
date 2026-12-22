import type { CalendarDay } from "../../lib/calendar";
import { dayArchivePath } from "../../lib/day-archive";
import type { Lang } from "../../lib/types";
import { KeywordText } from "../KeywordText";
import {
  BLANK_IF_BROKEN,
  dayTitle,
  smallPicture,
  storiesLabel,
  weekdayShort,
} from "./shared";

export function MonthAgenda({
  days,
  lang,
}: {
  days: CalendarDay[];
  lang: Lang;
}) {
  const vi = lang === "vi";
  if (days.length === 0) {
    return (
      <p className="py-12 text-center text-muted-foreground">
        {vi ? "Tháng này chưa có tin nào." : "No stories this month yet."}
      </p>
    );
  }
  return (
    <ol className="grid">
      {[...days].reverse().map((day) => {
        const title = dayTitle(day, lang);
        return (
          <li key={day.date}>
            <a
              href={dayArchivePath(day.date, lang)}
              className="group -mx-3 grid grid-cols-[3rem_1fr_auto] items-start gap-3.5 rounded-xl px-3 hover:bg-muted"
              style={{
                paddingTop: "var(--reader-pad, 0.75rem)",
                paddingBottom: "var(--reader-pad, 0.75rem)",
              }}
            >
              <span className="pt-0.5 text-center">
                <span className="block text-[26px] font-medium leading-none tracking-[-0.02em] tabular-nums">
                  {Number(day.date.slice(8))}
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
                  {weekdayShort(day.date, lang)}
                </span>
              </span>
              <span className="min-w-0">
                <span className="line-clamp-3 text-[15px] font-medium leading-[1.4] text-foreground group-hover:text-accent">
                  {title ? (
                    <KeywordText text={title} tags={day.tags} />
                  ) : vi ? (
                    "Xem các tin trong ngày"
                  ) : (
                    "See the day's stories"
                  )}
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  {storiesLabel(day.count, lang)}
                </span>
              </span>
              {day.image_url ? (
                <img
                  key={day.image_url}
                  src={smallPicture(day.lead_id, day.image_url)}
                  alt=""
                  width={72}
                  height={54}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  {...BLANK_IF_BROKEN}
                  className="aspect-[4/3] w-[72px] rounded-[10px] bg-muted object-cover"
                />
              ) : (
                <span className="w-[72px]" aria-hidden />
              )}
            </a>
          </li>
        );
      })}
    </ol>
  );
}

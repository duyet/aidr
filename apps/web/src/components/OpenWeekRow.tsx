import type { Lang } from "../lib/types";
import { formatWeekRange, weekPath } from "../lib/week";
import type { OpenWeekSummary } from "../lib/week-model";
import { weeklyTitle } from "../lib/weekly-title";
import { WeekThumb } from "./WeekThumb";

export function OpenWeekRow({
  open,
  lang,
}: {
  open: OpenWeekSummary;
  lang: Lang;
}) {
  const vi = lang === "vi";
  const range = formatWeekRange(open.start_date, open.end_date, lang);
  return (
    <li>
      <a
        href={weekPath(open.week, lang)}
        aria-label={
          vi
            ? `${weeklyTitle(lang)} tuần này, đang diễn ra, ${range}`
            : `${weeklyTitle(lang)} this week, in progress, ${range}`
        }
        className="group flex min-h-14 items-center gap-3 rounded-xl py-1.5 transition-colors hover:bg-muted/40"
      >
        <WeekThumb week={open} />
        <div className="min-w-0 flex-1">
          <p className="text-[calc(13px*var(--reader-font-size,1))] leading-[1.5] text-muted-foreground">
            <span className="font-semibold text-foreground">
              <span
                className="mr-1.5 inline-block size-1.5 animate-pulse rounded-full align-middle bg-signal motion-reduce:animate-none"
                aria-hidden
              />
              {vi ? "Đang diễn ra" : "In progress"}
            </span>{" "}
            · {range}
          </p>
          <p className="text-[calc(15px*var(--reader-font-size,1))] leading-[1.35] font-semibold tracking-[-0.01em] text-foreground">
            {vi
              ? `${open.stories} tin đến hiện tại`
              : `${open.stories} stories so far`}
          </p>
        </div>
      </a>
    </li>
  );
}

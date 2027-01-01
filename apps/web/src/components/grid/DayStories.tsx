import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";
import { dayArchivePath } from "../../lib/day-archive";
import { GRID_CARD_COUNT } from "../../lib/homepage-feed";
import { usePrefs } from "../../lib/prefs";
import type { DayGroup, Lang } from "../../lib/types";
import { Bi } from "../Bi";
import { useDayMarks } from "../DaySection";
import { anyVotes, StoryRow } from "../StoryRow";
import { GridLead } from "./GridLead";
import { StoryCard } from "./StoryCard";

/** Rows shown before "Show more". */
const ROWS_SHOWN = 20;
/** Cards shown before "Show more". Fills 2, 3 and 4 columns. */
const CARDS_SHOWN = 12;

export const LIST_LABEL =
  "text-[12.5px] font-bold uppercase leading-tight tracking-[0.07em] text-foreground";

export function DayStories({
  day,
  lang,
  selectedTag,
  withLead,
  listLabel,
  brief,
}: {
  day: DayGroup;
  lang: Lang;
  selectedTag: string | null;
  withLead: boolean;
  listLabel: ReactNode;
  /** Stories the page already shows above; the day is then only a list. */
  brief?: ReadonlySet<string>;
}) {
  const { prefs } = usePrefs();
  const view = prefs.feedView;
  const marks = useDayMarks(
    day.date,
    day.rankedIds ?? day.items.map((item) => item.id)
  );
  const [open, setOpen] = useState(false);
  const showVotes = anyVotes(day.items);
  const pool = brief
    ? day.items.filter((item) => !brief.has(item.id))
    : day.items;
  const lead = view === "mix" && withLead && !brief ? pool[0] : undefined;
  const afterLead = lead ? pool.slice(1) : pool;
  // Under the brief, mix is a list, as it was before the other views came.
  const cards =
    view === "grid"
      ? afterLead
      : view === "list" || brief
        ? []
        : afterLead.slice(0, GRID_CARD_COUNT);
  const rest = afterLead.slice(cards.length);
  const shownCards = open || selectedTag ? cards : cards.slice(0, CARDS_SHOWN);
  const shownRows = open || selectedTag ? rest : rest.slice(0, ROWS_SHOWN);
  const hidden =
    (view === "grid" ? cards.length : rest.length) -
    (view === "grid" ? shownCards.length : shownRows.length);
  const firstRank =
    1 +
    (brief ? brief.size : (lead ? 1 : 0) + (view === "mix" ? cards.length : 0));

  return (
    <div className="feed-swap flex flex-col gap-(--home-section-gap)">
      {lead && (
        <div className="feed-lead">
          <GridLead item={lead} lang={lang} />
        </div>
      )}
      {shownCards.length > 0 && (
        <div className="feed-cards">
          <div className="feed-card-grid">
            {shownCards.map((item, i) => (
              <StoryCard
                key={item.id}
                item={item}
                lang={lang}
                priority={i < 3}
              />
            ))}
          </div>
        </div>
      )}
      {shownRows.length > 0 && (
        <section className="feed-rows -mx-3 px-3 [content-visibility:auto] [contain-intrinsic-size:auto_600px]">
          <h3 className={`${LIST_LABEL} pb-1.5`}>{listLabel}</h3>
          <div className="feed-row-grid">
            {shownRows.map((item, i) => (
              <StoryRow
                key={item.id}
                item={item}
                index={firstRank + i}
                lang={lang}
                hot={false}
                selectedTag={selectedTag}
                showVotes={showVotes}
                mark={marks.get(item.id)}
              />
            ))}
          </div>
        </section>
      )}
      {hidden > 0 && (
        <a
          href={dayArchivePath(day.date, lang)}
          onClick={(e) => {
            e.preventDefault();
            setOpen(true);
          }}
          className="btn-link tap mt-2 tabular-nums"
        >
          <ChevronDown aria-hidden />
          <Bi vi={`Xem thêm ${hidden} tin`} en={`Show ${hidden} more`} inline />
        </a>
      )}
    </div>
  );
}

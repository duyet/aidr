import type { ReactNode } from "react";
import { GRID_CARD_COUNT } from "../../lib/homepage-feed";
import type { DayGroup, Lang } from "../../lib/types";
import { useDayMarks } from "../DaySection";
import { anyVotes, StoryRow } from "../StoryRow";
import { GridLead } from "./GridLead";
import { StoryCard } from "./StoryCard";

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
  const marks = useDayMarks(
    day.date,
    day.rankedIds ?? day.items.map((item) => item.id)
  );
  const showVotes = anyVotes(day.items);
  const lead = withLead && !brief ? day.items[0] : undefined;
  const cardStart = lead ? 1 : 0;
  const cards = brief
    ? []
    : day.items.slice(cardStart, cardStart + GRID_CARD_COUNT);
  const rest = brief
    ? day.items.filter((item) => !brief.has(item.id))
    : day.items.slice(cardStart + cards.length);
  const firstRank = 1 + (brief ? brief.size : cardStart + cards.length);

  return (
    <div className="flex flex-col gap-(--home-section-gap)">
      {lead && <GridLead item={lead} lang={lang} />}
      {cards.length > 0 && (
        <div className="grid grid-cols-1 gap-x-8 gap-y-1 min-[700px]:grid-cols-2 min-[700px]:gap-y-10 min-[960px]:grid-cols-3">
          {cards.map((item, i) => (
            <StoryCard key={item.id} item={item} lang={lang} priority={i < 3} />
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <section className="-mx-3 px-3 [content-visibility:auto] [contain-intrinsic-size:auto_1600px]">
          <h3 className={`${LIST_LABEL} pb-1.5`}>{listLabel}</h3>
          <div className="grid grid-cols-1 gap-x-14 min-[900px]:grid-cols-2">
            {rest.map((item, i) => (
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
    </div>
  );
}

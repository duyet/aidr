import { useState } from "react";
import type { BriefStory } from "../../lib/brief";
import { usePrefs } from "../../lib/prefs";
import type { PlacedStory } from "../../lib/taste";
import type { FeedResponse, Lang } from "../../lib/types";
import { DetailStory } from "./DetailStory";

/** The brief as a card: story one across the top, the rest in columns that
 *  open on their own, so one open story never moves its neighbour. */
export function DetailCard({
  stories,
  cards = {},
  lang,
  onOpened,
  onRead,
}: {
  stories: PlacedStory<BriefStory>[];
  cards?: FeedResponse["briefCards"];
  lang: Lang;
  /** A story was opened in place. */
  onOpened: (story: BriefStory) => void;
  onRead: (story: BriefStory) => void;
}) {
  const { prefs } = usePrefs();
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set());

  const toggle = (story: BriefStory) => {
    const { id } = story;
    if (!id) return;
    const next = new Set(openIds);
    if (!next.delete(id)) {
      next.add(id);
      onOpened(story);
    }
    setOpenIds(next);
  };

  const list = (from: number, to: number) => (
    <ol key={from} start={from + 1} className="min-w-0 list-none pl-0">
      {stories.slice(from, to).map((placed, i) => {
        const { story } = placed;
        return (
          <DetailStory
            key={story.id ?? story.title.text}
            placed={placed}
            rank={from + i + 1}
            card={story.id ? cards[story.id] : undefined}
            lead={from === 0}
            lang={lang}
            open={story.id !== null && openIds.has(story.id)}
            onToggle={() => toggle(story)}
            onRead={() => onRead(story)}
          />
        );
      })}
    </ol>
  );

  const perColumn = Math.ceil((stories.length - 1) / prefs.tldrCols);
  const columns = Array.from(
    { length: prefs.tldrCols },
    (_, i) => 1 + i * perColumn
  ).filter((from) => from < stories.length);

  return (
    <>
      {list(0, 1)}
      <div className="tldr-grid items-start">
        {columns.map((from) => list(from, from + perColumn))}
      </div>
    </>
  );
}

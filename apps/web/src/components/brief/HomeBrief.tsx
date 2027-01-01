import { type ReactNode, useRef, useState } from "react";
import { pageType } from "../../lib/analytics/landing";
import { recordRead } from "../../lib/analytics/reads";
import { track } from "../../lib/analytics/track";
import type { BriefStory } from "../../lib/brief";
import { dayArchivePath } from "../../lib/day-archive";
import { dayStoryCount } from "../../lib/homepage-feed";
import { usePrefs } from "../../lib/prefs";
import { type PlacedStory, tasteItem } from "../../lib/taste";
import { noteSignal, TasteReasons } from "../../lib/taste-store";
import type { FeedResponse, Lang } from "../../lib/types";
import { Bi } from "../Bi";
import { DayCardView } from "../DayCardPreview";
import { StoryDialog, usePreloadStoryDialog } from "../story-dialog/lazy";
import { TldrMoreButton, useTldrCount } from "../TldrControls";
import { TldrFooter } from "../TldrSection";
import { BriefRows } from "./BriefRows";
import { DetailCard } from "./DetailCard";

/** The brief as the page: a card of stories that open in place, or the reader's
 *  list or grid. */
export function HomeBrief({
  feed,
  stories,
  total,
  lang,
  footerHint,
}: {
  feed: FeedResponse;
  /** The stories shown now, out of `total` in the brief. */
  stories: PlacedStory<BriefStory>[];
  total: number;
  lang: Lang;
  footerHint?: ReactNode;
}) {
  const { prefs, setPrefs } = usePrefs();
  const count = useTldrCount(total, prefs.tldrCount);
  const [reading, setReading] = useState<BriefStory | null>(null);
  const taught = useRef(new Set<string>());
  usePreloadStoryDialog();

  /** One signal of each kind per story per visit. */
  const teach = ({ item }: BriefStory, signal: "open" | "read") => {
    if (!item || taught.current.has(`${signal}:${item.id}`)) return;
    taught.current.add(`${signal}:${item.id}`);
    noteSignal(tasteItem(item), signal);
  };
  const read = (story: BriefStory) => {
    setReading(story);
    teach(story, "open");
  };
  // Opening in place counts as a view, as it does for the rows under the brief.
  const opened = (story: BriefStory) => {
    teach(story, "read");
    if (!story.id) return;
    track("story_view", {
      item_id: story.id,
      via: "row",
      page_type: pageType(window.location.pathname),
    });
    recordRead(story.id, "open", "act");
  };

  return (
    <TasteReasons.Provider
      value={
        new Map(
          stories.flatMap(({ story, reason }) =>
            story.id ? [[story.id, reason] as const] : []
          )
        )
      }
    >
      <section aria-label="AI;DR" className="feed-swap">
        {prefs.tldrView === "image" && feed.tldr ? (
          <>
            <a href={dayArchivePath(feed.tldr.date, lang)} className="block">
              <DayCardView date={feed.tldr.date} lang={lang} open />
            </a>
            <button
              type="button"
              onClick={() => setPrefs({ tldrView: "rows2" })}
              className="btn-link mt-3"
            >
              <Bi inline vi="Xem dạng danh sách" en="Show as a list" />
            </button>
          </>
        ) : (
          <>
            {prefs.feedView === "mix" ? (
              // A story brings its own space above, so the page's gap gives way.
              <div className="-mt-3.5">
                <DetailCard
                  stories={stories}
                  cards={feed.briefCards}
                  lang={lang}
                  onOpened={opened}
                  onRead={read}
                />
              </div>
            ) : (
              <BriefRows stories={stories} lang={lang} onRead={read} />
            )}
            <TldrMoreButton {...count} />
          </>
        )}
        <TldrFooter
          totalStories={dayStoryCount(feed)}
          updatedAt={feed.updatedAt}
          lastFetchedAt={feed.lastFetchedAt}
        >
          {footerHint}
        </TldrFooter>
      </section>
      {reading?.id && (
        <StoryDialog
          idPrefix={reading.id}
          relatedIds={reading.relatedIds}
          lang={lang}
          onClose={() => setReading(null)}
        />
      )}
    </TasteReasons.Provider>
  );
}

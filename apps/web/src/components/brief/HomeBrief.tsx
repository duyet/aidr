import { type ReactNode, useEffect } from "react";
import { abSeen } from "../../lib/ab";
import type { BriefStory } from "../../lib/brief";
import { dayArchivePath } from "../../lib/day-archive";
import { dayStoryCount } from "../../lib/homepage-feed";
import { usePrefs } from "../../lib/prefs";
import type { FeedResponse, Lang } from "../../lib/types";
import { Bi } from "../Bi";
import { DayCardView } from "../DayCardPreview";
import { LeadImage, LeadStory } from "../grid/GridLead";
import { CardMeta } from "../grid/StoryCard";
import { TldrMoreButton, useTldrCount } from "../TldrControls";
import { TldrFooter } from "../TldrSection";
import { BriefRows } from "./BriefRows";

/** The brief as the page: story one big, the rest as numbered rows. */
export function HomeBrief({
  feed,
  stories,
  total,
  lang,
  footerHint,
}: {
  feed: FeedResponse;
  /** The stories shown now, out of `total` in the brief. */
  stories: BriefStory[];
  total: number;
  lang: Lang;
  footerHint?: ReactNode;
}) {
  const { prefs, setPrefs } = usePrefs();
  const count = useTldrCount(total, prefs.tldrCount);
  const [lead, ...rows] = stories;
  const category = lead.item?.category ?? null;
  // Without a sentence to show, both versions look the same.
  const testsSentence =
    prefs.tldrView === "rows2" && rows.some((story) => story.text);
  useEffect(() => {
    if (testsSentence && matchMedia("(max-width: 699px)").matches) {
      return abSeen("sentence");
    }
  }, [testsSentence]);

  return (
    <section aria-label="AI;DR">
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
          <LeadStory
            href={lead.path}
            title={lead.title}
            second={lead.second}
            summary={lead.text ? { lang, text: lead.text } : undefined}
            picture={
              lead.image && <LeadImage src={lead.image} category={category} />
            }
            tags={lead.tags}
            category={category}
            meta={lead.item && <CardMeta item={lead.item} lang={lang} />}
            lang={lang}
          />
          <div className="mt-2">
            <BriefRows stories={rows} first={2} lang={lang} />
          </div>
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
  );
}

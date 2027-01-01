import { type MouseEvent, useState } from "react";
import type { BriefStory } from "../../lib/brief";
import { usePrefs } from "../../lib/prefs";
import type { Lang } from "../../lib/types";
import { CardImage } from "../grid/CardImage";
import { CardMeta } from "../grid/StoryCard";
import { KeywordText } from "../KeywordText";
import { StoryThumb } from "../StoryThumb";
import { StoryDialog, usePreloadStoryDialog } from "../story-dialog/lazy";

/** The brief as numbered rows: headline, sentence, source, picture. The grid
 *  view shows the same stories as cards. */
export function BriefRows({
  stories,
  first = 1,
  lang,
}: {
  stories: BriefStory[];
  first?: number;
  lang: Lang;
}) {
  const { prefs } = usePrefs();
  const [open, setOpen] = useState<BriefStory | null>(null);
  usePreloadStoryDialog();
  // "3 rows" is the roomier text view: a longer sentence, and one on phones too.
  const sentence =
    prefs.tldrView === "rows3"
      ? "line-clamp-3"
      : "ab-sentence line-clamp-2 min-[700px]:line-clamp-1 max-[699px]:hidden";

  const cards = prefs.feedView === "grid";

  return (
    <>
      <div className={cards ? "feed-cards" : undefined}>
        <ol
          start={first}
          className={`${cards ? "feed-card-grid" : "tldr-grid"} list-none pl-0`}
        >
          {stories.map((story, i) => {
            const { title, second, item } = story;
            const category = item?.category ?? null;
            const text = (
              <>
                <KeywordText
                  text={title.text}
                  tags={story.tags}
                  ink
                  category={category}
                />
                {story.relatedIds.length > 0 && (
                  <span className="ml-1.5 text-[12.5px] font-medium text-muted-foreground">
                    +{story.relatedIds.length}
                  </span>
                )}
              </>
            );
            const heading = story.path ? (
              <a
                href={story.path}
                lang={title.lang}
                onClick={(e) => {
                  if (!plainClick(e)) return;
                  e.preventDefault();
                  setOpen(story);
                }}
                className="after:absolute after:inset-0 after:z-[1] after:rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring group-hover:text-accent"
              >
                {text}
              </a>
            ) : (
              text
            );
            if (cards) {
              return (
                <li
                  key={story.id ?? title.text}
                  data-keynav={story.path ? "" : undefined}
                  className="story-card group relative flex min-w-0 gap-4 rounded-[14px] py-3"
                >
                  <div className="story-card-body flex min-w-0 flex-1 flex-col gap-2">
                    <div className="story-card-meta order-last">
                      {item && <CardMeta item={item} lang={lang} />}
                    </div>
                    <h3 className="story-card-title line-clamp-3 break-words text-[15.5px] font-semibold leading-[1.35] tracking-[-0.01em] text-foreground">
                      {heading}
                    </h3>
                    {second && (
                      <p lang={second.lang} className="bi-second line-clamp-2">
                        {second.text}
                      </p>
                    )}
                    {story.text && (
                      <p
                        lang={lang}
                        className="story-card-summary line-clamp-2 text-[13.5px] leading-[1.5] text-body"
                      >
                        {story.text}
                      </p>
                    )}
                  </div>
                  <CardImage
                    src={story.image}
                    category={category}
                    priority={i < 3}
                    className="story-card-image h-[78px] w-[104px] shrink-0 rounded-md"
                  />
                </li>
              );
            }
            return (
              <li
                key={story.id ?? title.text}
                data-keynav={story.path ? "" : undefined}
                className="group relative flex min-w-0 gap-3 rounded-[14px] py-2"
              >
                <span
                  aria-hidden="true"
                  className="w-5 shrink-0 text-[13px] font-medium leading-[20px] tabular-nums text-accent"
                >
                  {first + i}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <h3 className="break-words text-[15px] font-semibold leading-[1.35] tracking-[-0.01em] text-foreground">
                    {heading}
                  </h3>
                  {second && (
                    <p lang={second.lang} className="bi-second line-clamp-2">
                      {second.text}
                    </p>
                  )}
                  {story.text && (
                    <p
                      lang={lang}
                      className={`${sentence} text-[13px] leading-[1.5] text-body`}
                    >
                      {story.text}
                    </p>
                  )}
                  {item && <CardMeta item={item} lang={lang} />}
                </div>
                {story.image && (
                  <span className="row-thumb relative z-[2] shrink-0 leading-[22px]">
                    <StoryThumb
                      src={story.image}
                      thumbItemId={story.imageItemId}
                      itemId={story.id ?? undefined}
                      lang={lang}
                      priority={i < 6}
                    />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      {open?.id && (
        <StoryDialog
          idPrefix={open.id}
          relatedIds={open.relatedIds}
          lang={lang}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function plainClick(e: MouseEvent): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

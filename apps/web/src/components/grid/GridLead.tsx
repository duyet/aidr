import { usePrefs } from "../../lib/prefs";
import { storyPath } from "../../lib/slug";
import type { FeedItem, Lang } from "../../lib/types";
import { Bi } from "../Bi";
import { KeywordText } from "../KeywordText";
import { storySummaries, storyTitles } from "../row-text";
import { CardImage } from "./CardImage";
import { CardMeta } from "./StoryCard";

/** The day's top story: a wide picture beside the headline and summary, and
 * the picture above the text on a phone. */
export function GridLead({ item, lang }: { item: FeedItem; lang: Lang }) {
  const { prefs } = usePrefs();
  const [title, secondTitle] = storyTitles(item, lang, prefs);
  const [summary] = storySummaries(item, lang, prefs);
  return (
    <article
      aria-label={lang === "vi" ? "Tin hàng đầu" : "Top story"}
      data-keynav=""
      className="group relative grid items-center gap-4 rounded-2xl min-[700px]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] min-[700px]:gap-10"
    >
      <CardImage
        src={item.image_url}
        itemId={item.id}
        lang={lang}
        priority
        className="aspect-[16/10] w-full rounded-[10px]"
      />
      <div className="flex min-w-0 flex-col gap-3 min-[700px]:gap-3.5">
        <p className="flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full bg-signal"
          />
          <Bi vi="AI;DR · tin đầu" en="AI;DR · top story" inline />
        </p>
        <h3 className="line-clamp-4 break-words text-balance text-[22px] font-semibold leading-[1.2] tracking-[-0.02em] text-foreground min-[700px]:text-[28px] min-[700px]:leading-[1.15] min-[1000px]:text-[32px]">
          <a
            href={storyPath(item, lang)}
            lang={
              title.fallbackFromEnglish
                ? "en"
                : prefs.bilingual
                  ? title.lang
                  : undefined
            }
            className="after:absolute after:inset-0 after:z-[1] after:rounded-2xl group-hover:underline group-hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <KeywordText
              text={title.text}
              tags={item.tags}
              ink
              category={item.category}
            />
          </a>
        </h3>
        {secondTitle && (
          <p lang={secondTitle.lang} className="bi-second line-clamp-2">
            {secondTitle.text}
          </p>
        )}
        {summary && (
          <p
            lang={summary.lang}
            className="line-clamp-3 text-[15.5px] leading-[1.6] text-body"
          >
            {summary.text}
          </p>
        )}
        <CardMeta item={item} lang={lang} />
      </div>
    </article>
  );
}

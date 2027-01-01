import { timeAgo } from "../../lib/lang";
import { usePrefs } from "../../lib/prefs";
import { hnDiscussionUrl, publisherHost } from "../../lib/publisher-host";
import { storyPath } from "../../lib/slug";
import type { BriefItem, FeedItem, Lang } from "../../lib/types";
import { CategoryLabel } from "../CategoryLabel";
import { KeywordText } from "../KeywordText";
import { storySummaries, storyTitles } from "../row-text";
import { ViewCount } from "../ViewCount";
import { CardImage } from "./CardImage";

export function CardMeta({
  item,
  lang,
}: {
  item: BriefItem & { views?: number };
  lang: Lang;
}) {
  const host = item.url ? publisherHost(item.url) : null;
  const hn = hnDiscussionUrl(item.hn_url);
  const time =
    item.published_at && Number.isFinite(item.published_at)
      ? timeAgo(item.published_at, Date.now(), lang)
      : "";
  return (
    <p className="flex items-center gap-x-1.5 whitespace-nowrap text-[12.5px] text-muted-foreground">
      {item.category ? (
        <CategoryLabel
          name={item.category}
          lang={lang}
          quiet
          className="shrink-0"
        />
      ) : null}
      {host && (
        <>
          {item.category && <span aria-hidden="true">·</span>}
          {/* The host gives way first; the time only when nothing is left of it. */}
          <span className="min-w-0 truncate" style={{ flexShrink: 1e6 }}>
            {host}
          </span>
        </>
      )}
      {hn && (
        <>
          <span aria-hidden="true">·</span>
          <a
            href={hn}
            target="_blank"
            rel="noopener noreferrer"
            className="relative z-[2] shrink-0 after:absolute after:-inset-x-2 after:-inset-y-3.5 hover:text-accent hover:underline"
          >
            HN
          </a>
        </>
      )}
      {time && (
        <>
          <span aria-hidden="true">·</span>
          <span className="shrink-0" suppressHydrationWarning>
            {time}
          </span>
        </>
      )}
      <ViewCount
        n={item.views}
        lang={lang}
        tight
        shrink
        separator={Boolean(item.category || host || hn || time)}
      />
    </p>
  );
}

export function StoryCard({
  item,
  lang,
  priority = false,
}: {
  item: FeedItem;
  lang: Lang;
  priority?: boolean;
}) {
  const { prefs } = usePrefs();
  const [title, secondTitle] = storyTitles(item, lang, prefs);
  const [summary] = storySummaries(item, lang, prefs);
  return (
    <article
      data-keynav=""
      className="story-card group relative flex min-w-0 gap-4 rounded-[14px] py-3"
    >
      <div className="story-card-body flex min-w-0 flex-1 flex-col gap-2">
        <div className="story-card-meta order-last">
          <CardMeta item={item} lang={lang} />
        </div>
        <h3 className="story-card-title line-clamp-3 break-words text-[15.5px] font-semibold leading-[1.35] tracking-[-0.01em] text-foreground">
          <a
            href={storyPath(item, lang)}
            lang={
              title.fallbackFromEnglish
                ? "en"
                : prefs.bilingual
                  ? title.lang
                  : undefined
            }
            className="after:absolute after:inset-0 after:z-[1] after:rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
            className="story-card-summary line-clamp-2 text-[13.5px] leading-[1.5] text-body"
          >
            {summary.text}
          </p>
        )}
      </div>
      <CardImage
        src={item.image_url}
        category={item.category}
        priority={priority}
        className="story-card-image h-[78px] w-[104px] shrink-0 rounded-md"
      />
    </article>
  );
}

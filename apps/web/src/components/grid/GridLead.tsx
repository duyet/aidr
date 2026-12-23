import type { ReactNode } from "react";
import { usePrefs } from "../../lib/prefs";
import { storyPath } from "../../lib/slug";
import type { FeedItem, Lang } from "../../lib/types";
import { KeywordText } from "../KeywordText";
import { type RowText, storySummaries, storyTitles } from "../row-text";
import { CardImage } from "./CardImage";
import { CardMeta } from "./StoryCard";

/** The one big story of the page: picture, headline, a sentence, its source. */
export function LeadStory({
  href,
  title,
  second,
  summary,
  picture,
  tags,
  category,
  meta,
  lang,
}: {
  href: string | null;
  title: RowText;
  second?: RowText;
  summary?: RowText;
  picture: ReactNode;
  tags: string[];
  category: string | null;
  meta: ReactNode;
  lang: Lang;
}) {
  const text = (
    <KeywordText text={title.text} tags={tags} ink category={category} />
  );
  const textLang = title.fallbackFromEnglish ? "en" : title.lang;
  return (
    <article
      aria-label={lang === "vi" ? "Tin hàng đầu" : "Top story"}
      data-keynav={href ? "" : undefined}
      className={`group relative grid items-center gap-3 rounded-2xl min-[700px]:gap-6 ${
        picture ? "min-[700px]:grid-cols-[300px_minmax(0,1fr)]" : ""
      }`}
    >
      {picture}
      <div className="flex min-w-0 flex-col gap-1.5">
        <h3 className="break-words text-[20px] font-bold leading-[1.2] tracking-[-0.02em] text-foreground min-[700px]:text-[24px]">
          {href ? (
            <a
              href={href}
              lang={textLang}
              className="after:absolute after:inset-0 after:z-[1] after:rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {text}
            </a>
          ) : (
            text
          )}
        </h3>
        {second && (
          <p lang={second.lang} className="bi-second line-clamp-2">
            {second.text}
          </p>
        )}
        {summary && (
          <p
            lang={summary.lang}
            className="line-clamp-2 text-[14px] leading-[1.5] text-body"
          >
            {summary.text}
          </p>
        )}
        {meta}
      </div>
    </article>
  );
}

export function LeadImage({
  src,
  category,
}: {
  src: string | null;
  category: string | null;
}) {
  return (
    <CardImage
      src={src}
      category={category}
      priority
      className="aspect-video w-full rounded-[10px] max-[699px]:aspect-[5/2]"
    />
  );
}

export function GridLead({ item, lang }: { item: FeedItem; lang: Lang }) {
  const { prefs } = usePrefs();
  const [title, second] = storyTitles(item, lang, prefs);
  const [summary] = storySummaries(item, lang, prefs);
  return (
    <LeadStory
      href={storyPath(item, lang)}
      title={title}
      second={second}
      summary={summary}
      picture={<LeadImage src={item.image_url} category={item.category} />}
      tags={item.tags}
      category={item.category}
      meta={<CardMeta item={item} lang={lang} />}
      lang={lang}
    />
  );
}

import { languages, type RowText, storyTitles } from "../components/row-text";
import type { Prefs } from "./prefs";
import { storyPath } from "./slug";
import type {
  BriefCard,
  BriefItem,
  Lang,
  StoryCardText,
  TldrBullet,
} from "./types";

/** One story of the brief: its own headline first, the brief's sentence under it. */
export interface BriefStory {
  id: string | null;
  relatedIds: string[];
  path: string | null;
  title: RowText;
  second?: RowText;
  /** The brief's sentence, or null when it already is the headline. */
  text: string | null;
  item: BriefItem | null;
  image: string | null;
  imageItemId?: string;
  tags: string[];
}

export function briefStories(
  bullets: readonly TldrBullet[],
  otherBullets: readonly TldrBullet[],
  items: ReadonlyMap<string, BriefItem>,
  lang: Lang,
  view: Pick<Prefs, "bilingual" | "bilingualFirst">
): BriefStory[] {
  const otherLang: Lang = lang === "vi" ? "en" : "vi";
  const otherText = new Map(
    otherBullets.flatMap((b) =>
      b.item_ids?.[0] ? [[b.item_ids[0], b.text] as const] : []
    )
  );
  return bullets.map((bullet) => {
    const [id = null, ...relatedIds] = bullet.item_ids ?? [];
    const item = (id && items.get(id)) || null;
    const titles = item?.title
      ? storyTitles(
          {
            title: item.title,
            title_vi: item.title_vi ?? null,
            source_lang: item.source_lang ?? "en",
          },
          lang,
          view
        )
      : [];
    const [title, second] = titles;
    // The brief is written in the reader's language, so its sentence beats a
    // headline that only exists in English.
    const own = title && !title.fallbackFromEnglish;
    const other = id && view.bilingual ? otherText.get(id) : undefined;
    return {
      id,
      relatedIds,
      path: id ? storyPath({ id }, lang) : null,
      title: own ? title : { lang, text: bullet.text },
      second: own
        ? second
        : other
          ? { lang: otherLang, text: other }
          : undefined,
      text: own && bullet.text !== title.text ? bullet.text : null,
      item,
      image: bullet.image_url ?? item?.image_url ?? null,
      imageItemId: bullet.image_item_id ?? id ?? undefined,
      tags: (bullet.item_ids ?? []).flatMap((i) => items.get(i)?.tags ?? []),
    };
  });
}

/** The words the home card prints for one story. */
export interface CardFace {
  headline: RowText;
  second?: RowText;
  summary: RowText | null;
  more: string | null;
  facts: StoryCardText["facts"];
}

/** A story with no card in the leading language keeps its title and the brief's
 *  sentence. It never borrows the other language's card. */
export function cardFace(
  story: BriefStory,
  card: BriefCard | undefined,
  lang: Lang,
  view: Pick<Prefs, "bilingual" | "bilingualFirst">
): CardFace {
  const [lead, other] = languages(lang, view);
  const own = card?.text[lead];
  if (!own) {
    return {
      headline: story.title,
      second: story.second,
      summary: story.text ? { lang, text: story.text } : null,
      more: null,
      facts: [],
    };
  }
  const otherCard = other && card?.text[other];
  return {
    headline: { lang: lead, text: own.headline },
    second: otherCard
      ? { lang: other, text: otherCard.headline }
      : [story.title, story.second].find((title) => title?.lang === other),
    summary: { lang: lead, text: own.summary },
    more: own.more,
    facts: own.facts,
  };
}

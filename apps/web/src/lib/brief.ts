import { type RowText, storyTitles } from "../components/row-text";
import type { Prefs } from "./prefs";
import { storyPath } from "./slug";
import type { BriefItem, Lang, TldrBullet } from "./types";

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

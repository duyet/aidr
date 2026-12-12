import { localizedTitle } from "../lib/display-title";
import type { Prefs } from "../lib/prefs";
import type { FeedItem, Lang } from "../lib/types";

export interface RowText {
  lang: Lang;
  text: string;
  fallbackFromEnglish?: boolean;
}

type View = Pick<Prefs, "bilingual" | "bilingualFirst">;

function languages(lang: Lang, view: View): Lang[] {
  if (!view.bilingual) return [lang];
  return view.bilingualFirst === "vi" ? ["vi", "en"] : ["en", "vi"];
}

export function storyTitles(
  item: Pick<FeedItem, "title" | "title_vi" | "source_lang">,
  lang: Lang,
  view: View
): RowText[] {
  if (!view.bilingual) {
    const { text, fallbackFromEnglish } = localizedTitle(item, lang);
    return [{ lang, text, fallbackFromEnglish }];
  }
  const vi = localizedTitle(item, "vi");
  const en = localizedTitle(item, "en").text;
  const own: Record<Lang, string | null> = {
    vi: vi.fallbackFromEnglish ? null : vi.text,
    en: !vi.fallbackFromEnglish && en === vi.text ? null : en,
  };
  return languages(lang, view).flatMap((l) =>
    own[l] ? [{ lang: l, text: own[l] }] : []
  );
}

export function storySummaries(
  item: Pick<FeedItem, "summary" | "summary_vi">,
  lang: Lang,
  view: View
): RowText[] {
  const own: Record<Lang, string | null> = {
    vi: item.summary_vi?.trim() || null,
    en: item.summary?.trim() || null,
  };
  return languages(lang, view).flatMap((l) =>
    own[l] ? [{ lang: l, text: own[l] }] : []
  );
}

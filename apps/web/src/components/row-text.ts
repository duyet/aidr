import { localizedTitle } from "../lib/display-title";
import type { Prefs } from "../lib/prefs";
import type { SummaryLength } from "../lib/summary-length";
import type { FeedItem, Lang } from "../lib/types";
import { chosenSummary } from "./story/story-text";

export interface RowText {
  lang: Lang;
  text: string;
  fallbackFromEnglish?: boolean;
}

type View = Pick<Prefs, "bilingual" | "bilingualFirst"> & {
  summaryLength?: SummaryLength;
};

export function languages(lang: Lang, view: View): Lang[] {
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

type RowSummaryFields = Parameters<typeof chosenSummary>[0];

export function storySummaries(
  item: RowSummaryFields,
  lang: Lang,
  view: View
): RowText[] {
  const wanted = view.summaryLength === "very_short" ? "very_short" : "short";
  const own: Record<Lang, string | null> = {
    vi: chosenSummary(item, "vi", wanted).text?.trim() || null,
    en: chosenSummary(item, "en", wanted).text?.trim() || null,
  };
  return languages(lang, view).flatMap((l) =>
    own[l] ? [{ lang: l, text: own[l] }] : []
  );
}

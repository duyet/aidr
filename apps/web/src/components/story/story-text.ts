import { localizedTitle } from "../../lib/display-title";
import { stripTitleMarker } from "../../lib/plain-text";
import {
  pickSummary,
  type SummaryLength,
  type SummaryVersions,
} from "../../lib/summary-length";
import type { FeedItem, Lang } from "../../lib/types";

export interface StoryTextPart {
  lang: Lang;
  text: string;
  second: boolean;
  length?: SummaryLength;
}

export interface BilingualView {
  bilingual: boolean;
  first: Lang;
  length?: SummaryLength;
}

type SummaryFields = Pick<FeedItem, "summary" | "summary_vi"> &
  Partial<
    Pick<
      FeedItem,
      | "summary_very_short"
      | "summary_very_short_vi"
      | "summary_medium"
      | "summary_medium_vi"
    >
  >;

export function chosenSummary(
  item: SummaryFields,
  lang: Lang,
  wanted: SummaryLength = "short"
): { text: string | null; length: SummaryLength } {
  const versions: SummaryVersions =
    lang === "vi"
      ? {
          very_short: item.summary_very_short_vi ?? null,
          short: item.summary_vi,
          medium: item.summary_medium_vi ?? null,
        }
      : {
          very_short: item.summary_very_short ?? null,
          short: item.summary,
          medium: item.summary_medium ?? null,
        };
  const picked = pickSummary(versions, wanted);
  return picked ?? { text: null, length: "short" };
}

const present = (text: string | null | undefined): text is string =>
  Boolean(text?.trim());

function columns(text: Record<Lang, string | null | undefined>, first: Lang) {
  const order: Lang[] = first === "vi" ? ["vi", "en"] : ["en", "vi"];
  const shown = order.filter((lang) => present(text[lang]));
  return shown.map<StoryTextPart>((lang, i) => ({
    lang,
    text: text[lang] as string,
    second: i > 0,
  }));
}

export function summaryField(
  part: StoryTextPart,
  bilingual: boolean
): "summary" | undefined {
  if (part.length && part.length !== "short") return undefined;
  return bilingual && part.lang !== "vi" ? undefined : "summary";
}

export function titleParts(
  item: Pick<FeedItem, "title" | "title_vi" | "source_lang">,
  lang: Lang,
  view: BilingualView
): StoryTextPart[] {
  if (view.bilingual) {
    return columns(
      {
        vi: stripTitleMarker(item.title_vi ?? ""),
        en: stripTitleMarker(item.title),
      },
      view.first
    );
  }
  const { text, fallbackFromEnglish } = localizedTitle(item, lang);
  return [{ lang: fallbackFromEnglish ? "en" : lang, text, second: false }];
}

export function summaryParts(
  item: SummaryFields,
  lang: Lang,
  view: BilingualView
): StoryTextPart[] {
  const picked = {
    vi: chosenSummary(item, "vi", view.length),
    en: chosenSummary(item, "en", view.length),
  };
  const part = (l: Lang, i: number): StoryTextPart => ({
    lang: l,
    text: picked[l].text as string,
    second: i > 0,
    ...(picked[l].length === "short" ? {} : { length: picked[l].length }),
  });
  if (view.bilingual) {
    const order: Lang[] = view.first === "vi" ? ["vi", "en"] : ["en", "vi"];
    return order.filter((l) => present(picked[l].text)).map(part);
  }
  if (lang === "vi" && present(picked.vi.text)) return [part("vi", 0)];
  return present(picked.en.text) ? [part("en", 0)] : [];
}

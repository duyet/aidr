import { stripTitleMarker } from "./plain-text";
import type { FeedItem, Lang } from "./types";

type TitleSource = Pick<FeedItem, "title" | "title_vi" | "source_lang">;

/** Vietnamese diacritics (plus đ). English titles never contain these. */
const VI_DIACRITIC_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

export function looksVietnamese(text: string): boolean {
  return VI_DIACRITIC_RE.test(text);
}

/**
 * Title to show for a given UI locale. Vietnamese UI never pretends an
 * English headline is Vietnamese: missing `title_vi` falls back to the
 * original English title and sets `fallbackFromEnglish` so the caller can
 * mark it (`lang="en"`, an EN badge). Never invents a translation.
 *
 * If the painted title is already Vietnamese (a stored `title_vi`, or a
 * Vietnamese `source_lang` whose `title` is the source title), the EN badge
 * stays hidden.
 */
export function localizedTitle(
  item: TitleSource,
  lang: Lang
): { text: string; fallbackFromEnglish: boolean } {
  const picked = pickTitle(item, lang);
  return { ...picked, text: stripTitleMarker(picked.text) };
}

function pickTitle(
  item: TitleSource,
  lang: Lang
): { text: string; fallbackFromEnglish: boolean } {
  if (lang !== "vi") {
    return { text: item.title, fallbackFromEnglish: false };
  }
  const vi = item.title_vi?.trim() ?? "";
  if (vi) return { text: vi, fallbackFromEnglish: false };
  return { text: item.title, fallbackFromEnglish: item.source_lang !== "vi" };
}

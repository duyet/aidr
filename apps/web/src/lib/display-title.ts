import { stripTitleMarker } from "./plain-text";
import type { FeedItem, Lang } from "./types";

type TitleSource = Pick<FeedItem, "title" | "title_vi" | "source_lang">;

const VI_DIACRITIC_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

export function looksVietnamese(text: string): boolean {
  return VI_DIACRITIC_RE.test(text);
}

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

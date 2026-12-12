import { localizedTitle, looksVietnamese } from "./display-title";
import type { FeedItem, Lang } from "./types";

export function dayCardTileCount(available: number): number {
  return Math.max(0, Math.min(6, available));
}

const HEADLINE_CARD_HOSTS = new Set(["huggingnews.com", "marketbrief.now"]);

export function hasDayOgCopy(
  item: Pick<FeedItem, "title" | "title_vi" | "source_lang">,
  lang: Lang
): boolean {
  if (lang === "en") return item.source_lang !== "vi";
  const vi = localizedTitle(item, lang);
  return !vi.fallbackFromEnglish && looksVietnamese(vi.text);
}

export function isDayCardPhotoUrl(
  url: string | null | undefined
): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    if (HEADLINE_CARD_HOSTS.has(host) && u.pathname.startsWith("/og/")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function pickDayCardItems<T extends { image_url?: string | null }>(
  ranked: readonly T[]
): T[] {
  const photos: T[] = [];
  const rest: T[] = [];
  for (const item of ranked) {
    if (isDayCardPhotoUrl(item.image_url)) photos.push(item);
    else rest.push(item);
  }
  const ordered = [...photos, ...rest];
  return ordered.slice(0, dayCardTileCount(ranked.length));
}

export const DAY_CARD_CANDIDATES = 18;

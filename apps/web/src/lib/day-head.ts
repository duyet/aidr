/**
 * What a day page says in search results: a title that starts with the words
 * people search for ("AI news November 28, 2026") and names the day's top
 * story, and a description that names the top stories before the count.
 */
import { hasDayOgCopy } from "./day-card-pick";
import { localizedTitle } from "./display-title";
import { clipAtWord, META_DESCRIPTION_MAX } from "./seo";
import type { FeedItem, Lang, TldrBullet } from "./types";

const DAY_HEADLINES = 3;
/** Longest headline the title takes whole; a story card's own is never over it in English. */
const TITLE_HEADLINE_MAX = 70;

type HeadlineItem = Pick<FeedItem, "id" | "title" | "title_vi" | "source_lang">;

/** Short headlines of story cards, by story id. */
export type CardHeadlines = ReadonlyMap<string, Partial<Record<Lang, string>>>;

/**
 * The day's top headlines in one language: the brief's stories in its order,
 * then the ranked ones. A story with no headline in `lang` is skipped, never
 * named in the other language.
 */
export function dayTopHeadlines(
  bullets: readonly TldrBullet[],
  ranked: readonly HeadlineItem[],
  cards: CardHeadlines,
  lang: Lang
): string[] {
  const byId = new Map(ranked.map((item) => [item.id, item]));
  const ids = new Set([
    ...bullets.flatMap((bullet) => bullet.item_ids?.[0] ?? []),
    ...byId.keys(),
  ]);
  const out: string[] = [];
  for (const id of ids) {
    const item = byId.get(id);
    const headline =
      cards.get(id)?.[lang] ??
      (item && hasDayOgCopy(item, lang) ? localizedTitle(item, lang).text : "");
    const text = headline.replace(/\s+/g, " ").trim();
    if (text) out.push(text);
    if (out.length === DAY_HEADLINES) break;
  }
  return out;
}

/** The date as people type it: `November 28, 2026` or `28/11/2026`. */
function searchedDate(date: string, lang: Lang): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(
    lang === "vi" ? "vi-VN" : "en-US",
    {
      day: "numeric",
      month: lang === "vi" ? "numeric" : "long",
      year: "numeric",
      timeZone: "UTC",
    }
  );
}

export function dayHeadTitle(
  date: string,
  headlines: readonly string[],
  lang: Lang
): string {
  const day =
    lang === "vi"
      ? `Tin AI ngày ${searchedDate(date, lang)}`
      : `AI news ${searchedDate(date, lang)}`;
  const top = headlines[0];
  return top
    ? `${day}: ${clipAtWord(top, TITLE_HEADLINE_MAX)} | AI;DR`
    : `${day} | AI;DR`;
}

/** A day can hold a brief and no ranked story. */
function dayTotal(day: string, count: number, lang: Lang): string {
  if (lang === "vi")
    return count
      ? `${count} tin AI được xếp hạng ngày ${day}.`
      : `Bản tin AI ngày ${day}.`;
  if (!count) return `The AI digest for ${day}.`;
  return `${count} ranked AI ${count === 1 ? "story" : "stories"} from ${day}.`;
}

export function dayHeadDescription(
  date: string,
  headlines: readonly string[],
  count: number,
  lang: Lang
): string {
  const day = searchedDate(date, lang);
  const total = dayTotal(day, count, lang);
  const room = META_DESCRIPTION_MAX - total.length - 2;
  let named = headlines[0] ? clipAtWord(headlines[0], room) : "";
  for (const headline of headlines.slice(1)) {
    const next = `${named}; ${headline}`;
    if (next.length > room) break;
    named = next;
  }
  if (!named) return total;
  return `${named}${/[.!?…]$/.test(named) ? "" : "."} ${total}`;
}

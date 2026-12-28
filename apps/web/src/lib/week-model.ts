import { stripTitleMarker } from "./plain-text";
import type { FeedItem, Lang } from "./types";

export interface WeekStory {
  rank: number;
  item: FeedItem;
  text_en: string | null;
  text_vi: string | null;
}

export interface WeekEdition {
  week: string;
  issue: number;
  start_date: string;
  end_date: string;
  intro_en: string | null;
  intro_vi: string | null;
  stories: WeekStory[];
  prevWeek: string | null;
  nextWeek: string | null;
  /** Set on a stored edition only; an open week is not published yet. */
  created_at?: number;
  updated_at: number;
  provisional?: boolean;
}

/** One of the newest issue's leading stories, as the Weeks page lists it. */
export interface WeekLeadStory {
  rank: number;
  title: string;
  title_vi: string | null;
  text_en: string | null;
  text_vi: string | null;
}

export interface WeekSummary {
  week: string;
  issue: number;
  start_date: string;
  end_date: string;
  intro_en: string | null;
  intro_vi: string | null;
  stories: number;
  image_url: string | null;
  lead_id: string | null;
  lead_tags: string[];
  /** The lead story's own titles, for the past-issue rows. */
  lead_title?: string | null;
  lead_title_vi?: string | null;
  /** Leading stories, set on the newest issue only. */
  top?: WeekLeadStory[];
}

export interface OpenWeekSummary {
  week: string;
  issue: number;
  start_date: string;
  end_date: string;
  image_url: string | null;
  lead_id: string | null;
  lead_tags: string[];
  stories: number;
}

export function parseJsonArray(raw: unknown): unknown[] {
  if (typeof raw !== "string") return [];
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function parseStoryLines(raw: unknown): Map<string, string> {
  const out = new Map<string, string>();
  for (const entry of parseJsonArray(raw)) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as { item_id?: unknown; text?: unknown };
    if (typeof e.item_id === "string" && typeof e.text === "string") {
      const text = e.text.trim();
      if (text) out.set(e.item_id, text);
    }
  }
  return out;
}

export function weekStoryText(story: WeekStory, lang: Lang): string | null {
  return lang === "vi" ? story.text_vi : story.text_en;
}

export function weekStoriesFor(edition: WeekEdition, lang: Lang): WeekStory[] {
  return edition.stories.filter((s) => weekStoryText(s, lang) !== null);
}

/**
 * The headline a lead story gets in `lang`: its title in that language, else
 * the issue's line in that language. Never the other language's text.
 */
export function leadStoryHeadline(
  story: WeekLeadStory,
  lang: Lang
): string | null {
  const raw = lang === "vi" ? story.title_vi : story.title;
  const title = raw ? stripTitleMarker(raw).trim() : "";
  if (title) return title;
  return (lang === "vi" ? story.text_vi : story.text_en) || null;
}

export function weekIntro(edition: WeekEdition, lang: Lang): string | null {
  return lang === "vi" ? edition.intro_vi : edition.intro_en;
}

export function isWeekEmptyIn(edition: WeekEdition, lang: Lang): boolean {
  return weekStoriesFor(edition, lang).length === 0;
}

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
  updated_at: number;
  provisional?: boolean;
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

export function weekIntro(edition: WeekEdition, lang: Lang): string | null {
  return lang === "vi" ? edition.intro_vi : edition.intro_en;
}

export function isWeekEmptyIn(edition: WeekEdition, lang: Lang): boolean {
  return weekStoriesFor(edition, lang).length === 0;
}

import { AUDIENCE_TIMEZONE, localCalendarDate } from "../../worker/time.js";
import {
  composeWeeklyLines,
  loadRangeCandidates,
  rankWeeklyCandidates,
  WEEKLY_MAX_STORIES,
} from "../../worker/weekly.js";
import { readSession } from "./db";
import { getItemsByIds } from "./feed-queries";
import { isOpenWeek, lastClosedWeek, weekBounds, weekIssue } from "./week";
import type { WeekEdition, WeekStory } from "./week-model";
import { getWeekEdition } from "./week-queries";

export const OPEN_WEEK_MAX_STORIES = WEEKLY_MAX_STORIES;

export interface OpenWeekEdition extends WeekEdition {
  provisional: true;
}

export interface WeekEditionLoad {
  edition: WeekEdition;
  stored: boolean;
}

export async function loadWeekEdition(
  db: D1Database,
  week: string,
  nowMs: number
): Promise<WeekEditionLoad | null> {
  const stored = await getWeekEdition(readSession(db), week);
  if (stored) return { edition: stored, stored: true };
  const open = await buildOpenWeekEdition(db, week, nowMs);
  return open ? { edition: open, stored: false } : null;
}

export async function buildOpenWeekEdition(
  db: D1Database,
  week: string,
  nowMs: number
): Promise<OpenWeekEdition | null> {
  if (!isOpenWeek(week, nowMs)) return null;
  const bounds = weekBounds(week);
  const issue = weekIssue(week);
  if (!bounds || issue === null) return null;
  const today = localCalendarDate(nowMs, AUDIENCE_TIMEZONE);
  const window = { start: bounds.start, end: today };
  const candidates = await loadRangeCandidates({ DB: db }, window);
  const picked = rankWeeklyCandidates(candidates, OPEN_WEEK_MAX_STORIES);
  const lines = composeWeeklyLines(picked, null);
  if (!lines) return null;
  const items = await getItemsByIds(db, lines.item_ids);
  if (items.length === 0) return null;
  const byId = new Map(items.map((item) => [item.id, item]));
  const stories: WeekStory[] = lines.item_ids.flatMap((id, index) => {
    const item = byId.get(id);
    if (!item) return [];
    const textEn = lines.stories_en.find((l) => l.item_id === id)?.text ?? null;
    const textVi = lines.stories_vi.find((l) => l.item_id === id)?.text ?? null;
    return [{ rank: index + 1, item, text_en: textEn, text_vi: textVi }];
  });
  return {
    week,
    issue,
    start_date: bounds.start,
    end_date: bounds.end,
    intro_en: null,
    intro_vi: null,
    stories,
    prevWeek: lastClosedWeek(nowMs),
    nextWeek: null,
    updated_at: nowMs,
    provisional: true,
  };
}

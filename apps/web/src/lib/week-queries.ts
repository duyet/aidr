import type { DbReader } from "./db";
import { getItemsByIds } from "./feed-queries";
import { publisherHost } from "./publisher-host";
import type { FeedItem } from "./types";
import {
  parseJsonArray,
  parseStoryLines,
  type WeekEdition,
  type WeekLeadStory,
  type WeekSummary,
} from "./week-model";

export const WEEKS_INDEX_LIMIT = 104;

/**
 * Candidates read for the newest issue's top three: a story with no line in
 * the reader's language is skipped, so read a few more than three.
 */
const TOP_CANDIDATES = 6;

interface WeekRow {
  week: string;
  issue: number;
  start_date: string;
  end_date: string;
  item_ids: string;
  intro_en: string | null;
  intro_vi: string | null;
  stories_en: string;
  stories_vi: string;
  created_at: number;
  updated_at: number;
}

const WEEK_ROW_SQL = `SELECT week, issue, start_date, end_date, item_ids,
  intro_en, intro_vi, stories_en, stories_vi, created_at, updated_at
  FROM weekly_snapshots WHERE week = ? LIMIT 1`;

export async function getWeekEdition(
  db: DbReader,
  week: string
): Promise<WeekEdition | null> {
  const [rowRes, prevRes, nextRes] = await db.batch([
    db.prepare(WEEK_ROW_SQL).bind(week),
    db
      .prepare(
        "SELECT week FROM weekly_snapshots WHERE week < ? ORDER BY week DESC LIMIT 1"
      )
      .bind(week),
    db
      .prepare(
        "SELECT week FROM weekly_snapshots WHERE week > ? ORDER BY week ASC LIMIT 1"
      )
      .bind(week),
  ]);
  const row = (rowRes.results ?? [])[0] as WeekRow | undefined;
  if (!row) return null;
  const prevWeek =
    ((prevRes.results ?? [])[0] as { week?: string } | undefined)?.week ?? null;
  const nextWeek =
    ((nextRes.results ?? [])[0] as { week?: string } | undefined)?.week ?? null;
  const ids = parseJsonArray(row.item_ids).filter(
    (id): id is string => typeof id === "string"
  );
  const en = parseStoryLines(row.stories_en);
  const vi = parseStoryLines(row.stories_vi);
  const items = await getItemsByIds(db, ids);
  return {
    week: row.week,
    issue: row.issue,
    start_date: row.start_date,
    end_date: row.end_date,
    intro_en: row.intro_en?.trim() || null,
    intro_vi: row.intro_vi?.trim() || null,
    stories: items.map((item, index) => ({
      rank: index + 1,
      item,
      text_en: en.get(item.id) ?? null,
      text_vi: vi.get(item.id) ?? null,
    })),
    prevWeek,
    nextWeek,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function listWeekEditions(db: DbReader): Promise<WeekSummary[]> {
  const { results } = await db
    .prepare(
      `SELECT week, issue, start_date, end_date, intro_en, intro_vi,
         item_ids, json_array_length(item_ids) AS stories
       FROM weekly_snapshots ORDER BY week DESC LIMIT ${WEEKS_INDEX_LIMIT}`
    )
    .all<WeekSummary & { item_ids: string }>();
  const rows = results ?? [];
  const idsOf = (row: { item_ids: string }) =>
    parseJsonArray(row.item_ids).filter(
      (id): id is string => typeof id === "string"
    );
  const newest = rows[0];
  const topIds = newest ? idsOf(newest).slice(0, TOP_CANDIDATES) : [];
  const leads = await getItemsByIds(db, [
    ...new Set([...rows.flatMap((r) => idsOf(r).slice(0, 1)), ...topIds]),
  ]);
  const byId = new Map(leads.map((item) => [item.id, item]));
  const top = newest ? await topStories(db, newest.week, topIds, byId) : [];
  return rows.map((r, index) => {
    const leadId = idsOf(r)[0];
    const lead = leadId ? byId.get(leadId) : undefined;
    return {
      week: r.week,
      issue: r.issue,
      start_date: r.start_date,
      end_date: r.end_date,
      intro_en: r.intro_en?.trim() || null,
      intro_vi: r.intro_vi?.trim() || null,
      stories: Number(r.stories) || 0,
      image_url: lead?.image_url ?? null,
      lead_id: lead?.id ?? null,
      lead_tags: lead?.tags ?? [],
      lead_title: lead?.title ?? null,
      lead_title_vi: lead?.title_vi ?? null,
      ...(index === 0 ? { top } : {}),
    };
  });
}

async function topStories(
  db: DbReader,
  week: string,
  ids: string[],
  byId: Map<string, FeedItem>
): Promise<WeekLeadStory[]> {
  const row = await db
    .prepare(
      "SELECT stories_en, stories_vi FROM weekly_snapshots WHERE week = ?"
    )
    .bind(week)
    .first<{ stories_en: string; stories_vi: string }>();
  const en = parseStoryLines(row?.stories_en);
  const vi = parseStoryLines(row?.stories_vi);
  return ids.flatMap((id, index) => {
    const item = byId.get(id);
    if (!item) return [];
    return [
      {
        rank: index + 1,
        title: item.title,
        title_vi: item.title_vi,
        text_en: en.get(id) ?? null,
        text_vi: vi.get(id) ?? null,
      },
    ];
  });
}

export async function weekEditionExists(
  db: DbReader,
  week: string
): Promise<boolean> {
  try {
    const row = await db
      .prepare("SELECT 1 AS yes FROM weekly_snapshots WHERE week = ? LIMIT 1")
      .bind(week)
      .first();
    return row !== null;
  } catch (error) {
    console.error("week edition probe failed", error);
    return false;
  }
}

export interface WeekApiResponse {
  week: string;
  issue: number;
  start_date: string;
  end_date: string;
  intro_en: string;
  intro_vi: string;
  stories: {
    rank: number;
    item_id: string;
    text_en: string | null;
    text_vi: string | null;
    title: string;
    title_vi: string | null;
    category: string | null;
    source: string | null;
    url: string;
    path: string;
    image_url: string | null;
    media_images: string[];
    days: number | null;
    votes: number;
  }[];
  created_at: number;
  provisional?: boolean;
}

export function weekApiBody(
  edition: WeekEdition,
  storyPathOf: (item: FeedItem) => string
): WeekApiResponse {
  return {
    week: edition.week,
    issue: edition.issue,
    start_date: edition.start_date,
    end_date: edition.end_date,
    intro_en: edition.intro_en ?? "",
    intro_vi: edition.intro_vi ?? "",
    stories: edition.stories.map((s) => ({
      rank: s.rank,
      item_id: s.item.id,
      text_en: s.text_en,
      text_vi: s.text_vi,
      title: s.item.title,
      title_vi: s.item.title_vi,
      category: s.item.category,
      source: publisherHost(s.item.url),
      url: s.item.url,
      path: storyPathOf(s.item),
      image_url: s.item.image_url,
      media_images: (s.item.media_manifest?.assets ?? [])
        .filter((a) => a.type === "image" && typeof a.url === "string")
        .map((a) => a.url)
        .slice(0, 4),
      days: null,
      votes: s.item.vote_net ?? 0,
    })),
    created_at: edition.updated_at,
    ...(edition.provisional ? { provisional: true } : {}),
  };
}

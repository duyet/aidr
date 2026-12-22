import { createServerFn } from "@tanstack/react-start";
import { readSession } from "./db";
import { stripItemDetail } from "./feed-fn";
import { renderedStoryCardUrls } from "./og-cards";
import type { Lang } from "./types";
import { currentOpenWeek } from "./week";
import type { OpenWeekSummary, WeekEdition, WeekSummary } from "./week-model";
import {
  buildOpenWeekEdition,
  loadWeekEdition,
  type WeekEditionLoad,
} from "./week-open";
import { listWeekEditions } from "./week-queries";

async function db(): Promise<D1Database | undefined> {
  const { env } = await import("cloudflare:workers");
  return (env as { DB?: D1Database }).DB;
}

function collapseEdition(
  edition: WeekEdition,
  urls?: Partial<Record<Lang, string>>
): WeekEdition {
  return {
    ...edition,
    stories: edition.stories.map((s, i) => ({
      ...s,
      item: stripItemDetail(
        i === 0 && urls && Object.keys(urls).length > 0
          ? { ...s.item, og_card_urls: urls }
          : s.item
      ),
    })),
  };
}

async function withLeadCards(
  session: ReturnType<typeof readSession>,
  edition: WeekEdition
): Promise<WeekEdition> {
  const lead = edition.stories[0];
  let urls: Partial<Record<Lang, string>> | undefined;
  try {
    urls = lead ? await renderedStoryCardUrls(session, lead.item) : undefined;
  } catch (error) {
    console.error("week lead og card lookup failed", error);
  }
  return collapseEdition(edition, urls);
}

export const fetchWeekEdition = createServerFn({ method: "GET" })
  .validator((input: { week: string }) => input)
  .handler(async ({ data }): Promise<WeekEdition | null> => {
    const binding = await db();
    if (!binding) return null;
    const nowMs = Date.now();
    let load: WeekEditionLoad | null;
    try {
      load = await loadWeekEdition(binding, data.week, nowMs);
    } catch (error) {
      console.error("week page failed", error);
      throw new Error("week_unavailable");
    }
    if (!load) return null;
    return load.stored
      ? await withLeadCards(readSession(binding), load.edition)
      : collapseEdition(load.edition);
  });

export const fetchWeekIndex = createServerFn({ method: "GET" }).handler(
  async (): Promise<WeekSummary[]> => {
    const binding = await db();
    if (!binding) return [];
    try {
      return await listWeekEditions(readSession(binding));
    } catch (error) {
      console.error("weeks index failed", error);
      throw new Error("weeks_unavailable");
    }
  }
);

export const fetchCurrentOpenWeek = createServerFn({ method: "GET" }).handler(
  async (): Promise<OpenWeekSummary | null> => {
    const binding = await db();
    if (!binding) return null;
    const nowMs = Date.now();
    const week = currentOpenWeek(nowMs);
    if (!week) return null;
    try {
      const edition = await buildOpenWeekEdition(binding, week, nowMs);
      if (!edition) return null;
      const lead = edition.stories[0]?.item;
      return {
        week: edition.week,
        issue: edition.issue,
        start_date: edition.start_date,
        end_date: edition.end_date,
        image_url: lead?.image_url ?? null,
        lead_id: lead?.id ?? null,
        lead_tags: lead?.tags ?? [],
        stories: edition.stories.length,
      };
    } catch (error) {
      console.error("current open week failed", error);
      throw new Error("open_week_unavailable");
    }
  }
);

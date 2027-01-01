import { withLang } from "./locale-url";
import type {
  BriefItem,
  DayGroup,
  FeedItem,
  FeedResponse,
  Lang,
} from "./types";

function cutTldrItems(
  tldr: FeedResponse["tldr"],
  days: DayGroup[],
  pool: BriefItem[]
): BriefItem[] {
  const shown = new Set(days.flatMap((d) => d.items.map((item) => item.id)));
  const linked = new Set(
    [...(tldr?.bullets_en ?? []), ...(tldr?.bullets_vi ?? [])]
      .flatMap((bullet) => bullet.item_ids ?? [])
      .filter((id) => !shown.has(id))
  );
  const out = new Map<string, BriefItem>();
  for (const item of pool) {
    if (linked.has(item.id) && !out.has(item.id)) {
      out.set(item.id, {
        id: item.id,
        category: item.category,
        tags: item.tags,
        image_url: item.image_url,
        title: item.title,
        title_vi: item.title_vi,
        source_lang: item.source_lang,
        source_id: item.source_id,
        url: item.url,
        hn_url: item.hn_url,
        published_at: item.published_at,
        ...(item.views ? { views: item.views } : {}),
      });
    }
  }
  return [...out.values()];
}

/** The newest day's story count, the same number Calendar shows for it. */
export function dayStoryCount(feed: FeedResponse): number {
  const day = feed.days[0];
  return (
    day?.published ?? day?.totalItems ?? day?.items.length ?? feed.totalStories
  );
}

export const DAY_STORY_LIMIT = 30;

export const GRID_CARD_COUNT = 6;

export function shapeHomepageFeed(
  feed: FeedResponse,
  limit = Number.POSITIVE_INFINITY
): FeedResponse {
  const first = feed.days[0];
  if (!first) return feed;

  const items = first.items.slice(0, limit);
  const day: DayGroup = {
    ...first,
    items,
    ...(first.items.length > items.length
      ? { totalItems: first.items.length }
      : {}),
  };

  const tldrItems = cutTldrItems(
    feed.tldr,
    [day],
    feed.days.flatMap((d) => d.items)
  );
  return {
    ...feed,
    days: [day],
    hasMore: feed.hasMore || feed.days.length > 1,
    ...(tldrItems.length > 0 ? { tldrItems } : {}),
  };
}

export function gridDetailIds(feed: FeedResponse): string[] {
  return (feed.days[0]?.items ?? [])
    .slice(0, 1 + GRID_CARD_COUNT)
    .map((item) => item.id);
}

export function withGridSummaries(
  feed: FeedResponse,
  detailed: readonly FeedItem[]
): FeedResponse {
  const first = feed.days[0];
  if (!first || detailed.length === 0) return feed;
  const byId = new Map(detailed.map((item) => [item.id, item]));
  const items = first.items.map((item): FeedItem => {
    const full = byId.get(item.id);
    // A collapsed row with its summaries filled in keeps its lazyDetail flag
    // (sources are still to fetch), so it is neither shape.
    return full
      ? ({
          ...item,
          summary: full.summary,
          summary_vi: full.summary_vi,
        } as FeedItem)
      : item;
  });
  return { ...feed, days: [{ ...first, items }, ...feed.days.slice(1)] };
}

export function mergeRefreshedFeed(
  prev: FeedResponse,
  next: FeedResponse
): FeedResponse {
  const oldest = prev.days[prev.days.length - 1]?.date;
  const fresh = next.days.filter((d) => !oldest || d.date >= oldest);
  const freshDates = new Set(fresh.map((d) => d.date));
  const kept = prev.days.filter((d) => !freshDates.has(d.date));
  const days = [...fresh, ...kept].sort((a, b) => b.date.localeCompare(a.date));
  const tldrItems = cutTldrItems(next.tldr, days, [
    ...next.days.flatMap((d) => d.items),
    ...(prev.tldrItems ?? []),
  ]);
  return {
    ...next,
    days,
    hasMore: prev.hasMore || next.hasMore || fresh.length < next.days.length,
    tldrItems: tldrItems.length > 0 ? tldrItems : undefined,
  };
}

export function dayFeedParams(date: string): Record<string, string> {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return { days: "1", before: next };
}

export function homepageFeedUrl(
  params: Record<string, string>,
  lang: Lang
): string {
  const search = new URLSearchParams({ ...params, order: "reads" });
  return withLang(`/api/feed?${search}`, lang);
}

export function wantsReadOrder(search: URLSearchParams): boolean {
  return search.get("order") === "reads";
}

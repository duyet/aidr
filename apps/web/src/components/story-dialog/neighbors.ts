import type { FeedResponse } from "../../lib/types";

export function neighborId(
  feed: Pick<FeedResponse, "days"> | null,
  id: string,
  step: 1 | -1
): string | null {
  const day = feed?.days.find((d) => d.items.some((item) => item.id === id));
  if (!day) return null;
  const at = day.items.findIndex((item) => item.id === id);
  return day.items[at + step]?.id ?? null;
}

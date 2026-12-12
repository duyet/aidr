import type { FetchedItem } from "./types.js";

const SALE_WORD =
  /\b(?:save|savings|deals?|off|discounts?|early[- ]?bird|early booking|last chance|final chance|lock in|pay more|prices? (?:rise|go up)|secure your)\b/i;
const PASS_WORD = /\b(?:passes|pass|tickets?)\b/i;
const EXHIBIT = /\bexhibit(?:ing)? at\b/i;
const COUNTDOWN =
  /^\d+\s+(?:days?|hours?)\s+to\s+(?:techcrunch\s+)?(?:disrupt|founder summit|sessions|startup battlefield)\b/i;

function techCrunchPath(url: string): string | null {
  try {
    const { hostname, pathname } = new URL(url);
    return hostname === "techcrunch.com" || hostname.endsWith(".techcrunch.com")
      ? pathname
      : null;
  } catch {
    return null;
  }
}

export function isEventPromo(
  item: Pick<FetchedItem, "title" | "url">
): boolean {
  const path = techCrunchPath(item.url);
  if (path === null) return false;
  if (path.startsWith("/events/")) return true;
  const { title } = item;
  return (
    (PASS_WORD.test(title) && SALE_WORD.test(title)) ||
    EXHIBIT.test(title) ||
    COUNTDOWN.test(title)
  );
}

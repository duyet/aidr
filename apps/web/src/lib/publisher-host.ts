export function publisherHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host || null;
  } catch {
    return null;
  }
}

/** The Hacker News comment page, or null when the value is some other URL. */
export function hnDiscussionUrl(
  value: string | null | undefined
): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const id = url.searchParams.get("id");
    if (
      url.protocol !== "https:" ||
      url.hostname !== "news.ycombinator.com" ||
      url.pathname !== "/item" ||
      !id ||
      !/^\d+$/.test(id)
    ) {
      return null;
    }
    return `https://news.ycombinator.com/item?id=${id}`;
  } catch {
    return null;
  }
}

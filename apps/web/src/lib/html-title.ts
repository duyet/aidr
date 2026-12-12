const NOT_FOUND_ROUTE_ID = "/$";

export function firstHtmlTitle(html: string): string | null {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return match ? match[1].replace(/\s+/g, " ").trim() : null;
}

export function countHtmlTitles(html: string): number {
  return (html.match(/<title\b/gi) ?? []).length;
}

export function splatOwnsDocumentTitle(
  matches: Array<{ routeId?: string; id?: string }>
): boolean {
  return matches.some(
    (m) => m.routeId === NOT_FOUND_ROUTE_ID || m.id === NOT_FOUND_ROUTE_ID
  );
}

export function firstTitleFromHeadMetas(
  heads: Array<Array<{ title?: string }>>
): string | undefined {
  for (const meta of heads) {
    for (const tag of meta) {
      if (typeof tag.title === "string" && tag.title) return tag.title;
    }
  }
  return undefined;
}

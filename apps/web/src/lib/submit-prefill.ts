/** The `?url=` a link into the submit form pre-fills: http(s) only, else none. */
export function submitPrefillUrl(value: unknown): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return undefined;
  const text = raw.trim();
  if (!text || text.length > 2048) return undefined;
  try {
    const { protocol } = new URL(text);
    return protocol === "http:" || protocol === "https:" ? text : undefined;
  } catch {
    return undefined;
  }
}

export function validateSubmitSearch(search: Record<string, unknown>): {
  url?: string;
} {
  const url = submitPrefillUrl(search.url);
  return url ? { url } : {};
}

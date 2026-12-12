import { withLang } from "./locale-url";
import type { FeedItem, Lang } from "./types";

export function storyPath(item: Pick<FeedItem, "id">, lang?: Lang): string {
  const path = `/${item.id.slice(0, 8)}`;
  return lang ? withLang(path, lang) : path;
}

export function idPrefixFromSlug(slug: string): string | null {
  if (/^[0-9a-f]{8,64}$/.test(slug)) return slug;
  const m = slug.match(/-([0-9a-f]{8,64})$/);
  return m ? m[1] : null;
}

export function requestedStoryPath(slug: string): string {
  return `/${slug}`;
}

export function storyCanonicalRedirect(
  slug: string,
  item: Pick<FeedItem, "id">,
  lang: Lang = "vi",
  search = "",
  hash = ""
): string | null {
  const canonical = storyPath(item);
  if (requestedStoryPath(slug) === canonical) return null;
  return withLang(`${canonical}${search}${hash}`, lang);
}

const RESERVED_TOP = new Set([
  "api",
  "sign-in",
  "sign-up",
  "account",
  "assets",
  "cdn-cgi",
  "date",
  "week",
  "_serverFn",
]);

export function legacyStoryRedirectPath(pathname: string): string | null {
  const parts = pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts.length === 2) {
    const [cat, slug] = parts;
    if (RESERVED_TOP.has(cat)) return null;
    const prefix = idPrefixFromSlug(slug);
    if (!prefix) return null;
    return `/${prefix.slice(0, 8)}`;
  }
  if (parts.length === 1) {
    const prefix = idPrefixFromSlug(parts[0]);
    if (!prefix) return null;
    const canonical = `/${prefix.slice(0, 8)}`;
    return `/${parts[0]}` === canonical ? null : canonical;
  }
  return null;
}

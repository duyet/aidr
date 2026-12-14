import { EDGE_CACHE_VERSION } from "./edge-cache-window";
import { isLanguageNeutralSsrPath, isPrivateSsrPath } from "./locale-routing";
import { STORY_RENDER_VERSION } from "./story-render";

export const ARCHIVE_SSR_PATH =
  /^\/(?:date\/\d{4}-\d{2}-\d{2}|week\/\d{4}-W\d{2})$/;
export const STORY_SSR_PATH = /^\/(?:[^/]*-)?[0-9a-f]{8,64}$/;
/**
 * The `__v` of an HTML cache key. A story page's key also holds the version of
 * the code that renders it, so a copy rendered by older story page code is never
 * served, including the settled copies that outlive a deploy for 7 days.
 */
export function edgeCacheVersion(pathname: string): string {
  return STORY_SSR_PATH.test(pathname) && STORY_RENDER_VERSION
    ? `${EDGE_CACHE_VERSION}.${STORY_RENDER_VERSION}`
    : EDGE_CACHE_VERSION;
}
/** A model's page (`modelPath`): `/models/<source>/<org>/<name>`. */
export const MODEL_SSR_PATH =
  /^\/models\/[a-z0-9]+\/[a-z0-9][a-z0-9._+-]*\/[a-z0-9][a-z0-9._+-]*$/;

const LOCALE_PARAMS: ReadonlySet<string> = new Set(["lang", "locale"]);

export const HOME_FACET_PARAMS: ReadonlySet<string> = new Set([
  "tag",
  "category",
]);

export const HOME_FACET_FRESH_S = 1800;

export function isFacetedHomeKey(url: URL): boolean {
  if (url.pathname !== "/") return false;
  return [...HOME_FACET_PARAMS].some((name) => url.searchParams.has(name));
}

export function edgeSearchParams(pathname: string): ReadonlySet<string> | null {
  if (
    STORY_SSR_PATH.test(pathname) ||
    ARCHIVE_SSR_PATH.test(pathname) ||
    MODEL_SSR_PATH.test(pathname)
  ) {
    return LOCALE_PARAMS;
  }
  const neutral =
    pathname.replace(/\/+$/, "") !== "/data" &&
    isLanguageNeutralSsrPath(pathname) &&
    !isPrivateSsrPath(pathname);
  return neutral ? LOCALE_PARAMS : null;
}

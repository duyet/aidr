import { isLanguageNeutralSsrPath, isPrivateSsrPath } from "./locale-routing";

/**
 * Day and week archives pick their locale like a story page but stamp their
 * own Cache-Control in the route, so `locale-routing` does not list them as
 * localized. They cache the same way: keyed by `?lang=`, or by the resolved
 * language when bare.
 */
export const ARCHIVE_SSR_PATH =
  /^\/(?:date\/\d{4}-\d{2}-\d{2}|week\/\d{4}-W\d{2})$/;
export const STORY_SSR_PATH = /^\/(?:[^/]*-)?[0-9a-f]{8,64}$/;

const LOCALE_PARAMS: ReadonlySet<string> = new Set(["lang", "locale"]);

/**
 * Homepage filters. The loader ignores them and the page applies them after
 * hydration (`routes/index.tsx`), so the server render is the same for every
 * value: the cache keeps the name with an empty value. The name stays so the
 * render is still a faceted, `noindex, follow` page.
 */
export const HOME_FACET_PARAMS: ReadonlySet<string> = new Set([
  "tag",
  "category",
]);

/**
 * Fresh window of a faceted homepage copy. Crawlers follow every story's tag
 * links, so these renders were half of the homepage's; the page merges a fresh
 * feed every 2 minutes once it runs.
 */
export const HOME_FACET_FRESH_S = 1800;

/** A homepage cache key that carries a blanked facet. */
export function isFacetedHomeKey(url: URL): boolean {
  if (url.pathname !== "/") return false;
  return [...HOME_FACET_PARAMS].some((name) => url.searchParams.has(name));
}

/**
 * The search params a cached page's render depends on, or null when it reads
 * its own (every param except tracking ones). Routes that declare
 * `validateSearch` must return null; `edge-cache-routes.test.ts` checks the
 * route files.
 */
export function edgeSearchParams(pathname: string): ReadonlySet<string> | null {
  if (STORY_SSR_PATH.test(pathname) || ARCHIVE_SSR_PATH.test(pathname)) {
    return LOCALE_PARAMS;
  }
  // /data reads its own filters.
  const neutral =
    pathname.replace(/\/+$/, "") !== "/data" &&
    isLanguageNeutralSsrPath(pathname) &&
    !isPrivateSsrPath(pathname);
  return neutral ? LOCALE_PARAMS : null;
}

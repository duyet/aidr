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

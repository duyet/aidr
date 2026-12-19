import { ARCHIVE_SSR_PATH, MODEL_SSR_PATH } from "./edge-cache-routes";
import { resolveLocale } from "./lang";
import { isLocalizedSsrPath, isPrivateSsrPath } from "./locale-routing";
import {
  hasCanonicalLocaleQuery,
  hasLocaleQuery,
  sameOriginRedirectUrl,
  withLang,
} from "./locale-url";
import { NOINDEX_NOFOLLOW_ROBOTS } from "./route-indexability";
import { isServerFnRequest } from "./server-fn-request";
import { legacyStoryRedirectPath } from "./slug";

const REDIRECT_STATUS = 307;

function pinsLanguage(pathname: string): boolean {
  return (
    isLocalizedSsrPath(pathname) ||
    ARCHIVE_SSR_PATH.test(pathname) ||
    MODEL_SSR_PATH.test(pathname)
  );
}

/**
 * A bare localized URL varies by cookie and Accept-Language, so the CDN will
 * not store it. Sending the reader to `?lang=` makes the document one shared
 * cache entry. The redirect itself is never stored: a cached one ignores the
 * language cookie, also after the reader switches language.
 */
export function edgeLangRedirect(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (isServerFnRequest(request)) return null;
  const url = new URL(request.url);
  if (!pinsLanguage(url.pathname)) return null;
  if (legacyStoryRedirectPath(url.pathname)) return null;
  if (isPrivateSsrPath(url.pathname, url.search)) return null;
  if (hasCanonicalLocaleQuery(url.search) || hasLocaleQuery(url.search)) {
    return null;
  }
  const resolution = resolveLocale({
    search: url.search,
    cookie: request.headers.get("cookie"),
    acceptLanguage: request.headers.get("accept-language"),
  });
  if (!resolution.ok || resolution.explicit) return null;
  const location = sameOriginRedirectUrl(
    withLang(`${url.pathname}${url.search}${url.hash}`, resolution.lang),
    request.url
  );
  if (!location) return null;
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    Location: location.toString(),
    "Content-Language": resolution.lang,
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": NOINDEX_NOFOLLOW_ROBOTS,
  });
  return new Response(null, { status: REDIRECT_STATUS, headers });
}

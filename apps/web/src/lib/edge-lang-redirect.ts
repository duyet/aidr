import { ARCHIVE_SSR_PATH, MODEL_SSR_PATH } from "./edge-cache-routes";
import { resolveLocale } from "./lang";
import {
  isLocaleAwareApiPath,
  isLocalizedSsrPath,
  isPrivateSsrPath,
} from "./locale-routing";
import {
  hasCanonicalLocaleQuery,
  hasLocaleQuery,
  sameOriginRedirectUrl,
  withLang,
} from "./locale-url";
import { NOINDEX_NOFOLLOW_ROBOTS } from "./route-indexability";
import { isServerFnRequest } from "./server-fn-request";
import { RSS_ALIAS_PATH, RSS_FEED_PATH } from "./site";
import { legacyStoryRedirectPath } from "./slug";

const REDIRECT_STATUS = 307;
const PUBLIC_REDIRECT =
  "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";
const PRIVATE_REDIRECT = "private, max-age=604800";

function pinsLanguage(pathname: string): boolean {
  return (
    isLocalizedSsrPath(pathname) ||
    ARCHIVE_SSR_PATH.test(pathname) ||
    MODEL_SSR_PATH.test(pathname) ||
    isLocaleAwareApiPath(pathname) ||
    pathname === RSS_FEED_PATH ||
    pathname === RSS_ALIAS_PATH
  );
}

/**
 * A bare localized URL varies by cookie and Accept-Language, so the CDN will
 * not store it. Sending the reader to `?lang=` makes the document one shared
 * cache entry. The redirect itself is shared when the language came from
 * Accept-Language, and kept in the browser when it came from the language cookie.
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
    Location: location.toString(),
    "Content-Language": resolution.lang,
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": NOINDEX_NOFOLLOW_ROBOTS,
  });
  if (resolution.source === "cookie") {
    headers.set("Cache-Control", PRIVATE_REDIRECT);
  } else {
    headers.set("Cache-Control", PUBLIC_REDIRECT);
    headers.set("Vary", "Accept-Language");
  }
  return new Response(null, { status: REDIRECT_STATUS, headers });
}

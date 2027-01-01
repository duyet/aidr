import { isEditionDocumentPath } from "./edge-policy";
import { escapeHtml } from "./escape-html";
import {
  fallbackLang,
  type LocaleResolution,
  langCookieHeader,
  resolveLocale,
} from "./lang";
import {
  isLanguageNeutralSsrPath,
  isLocalizedSsrPath,
  isPrivateSsrPath,
} from "./locale-routing";
import {
  canonicalLocaleRedirect,
  hasCanonicalLocaleQuery,
  hasLocaleQuery,
  neutralLocaleRedirect,
  sameOriginRedirectUrl,
} from "./locale-url";
import { NOINDEX_NOFOLLOW_ROBOTS } from "./route-indexability";
import { isServerFnRequest } from "./server-fn-request";
import type { Lang } from "./types";

export const SSR_LOCALIZED_CACHE_CONTROL =
  "public, max-age=60, s-maxage=21600, stale-while-revalidate=3600";
/**
 * Explicit-lang pages that are not purged. One shared hour and no
 * stale-while-revalidate: that extra hour would keep the old body after
 * s-maxage. Edition documents and any response that already carries
 * Cache-Tag stay on SSR_LOCALIZED_CACHE_CONTROL.
 */
export const SSR_LOCALIZED_HOUR_CACHE_CONTROL =
  "public, max-age=60, s-maxage=3600";
export const SSR_NEUTRAL_CACHE_CONTROL =
  "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400";
export const LOCALE_PRIVATE_CACHE_CONTROL = "private, no-store";
export const LOCALE_VARY = "Cookie, Accept-Language";
const LOCALE_REDIRECT_STATUS = 307;
export const PERMANENT_LOCALE_REDIRECT_STATUS = 308;

/**
 * A redirect on a public page carries no robots header: Search Console reads
 * one as "excluded by noindex" for the source URL, the homepage included, and
 * the target has its own policy. Private and API redirects stay noindex.
 */
function setRedirectRobots(headers: Headers, url: URL): void {
  const api = url.pathname === "/api" || url.pathname.startsWith("/api/");
  if (api || isPrivateSsrPath(url.pathname, url.search)) {
    headers.set("X-Robots-Tag", NOINDEX_NOFOLLOW_ROBOTS);
  } else {
    headers.delete("X-Robots-Tag");
  }
}

function appendVary(headers: Headers, value: string): void {
  const current = headers.get("Vary");
  if (!current) {
    headers.set("Vary", value);
    return;
  }
  const present = new Set(
    current
      .split(",")
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean)
  );
  for (const part of value.split(",")) present.add(part.trim().toLowerCase());
  headers.set("Vary", [...present].join(", "));
}

function removeVary(headers: Headers, value: string): void {
  const current = headers.get("Vary");
  if (!current) return;
  const drop = new Set(
    value.split(",").map((part) => part.trim().toLowerCase())
  );
  const kept = current
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && !drop.has(part.toLowerCase()));
  if (kept.length) headers.set("Vary", kept.join(", "));
  else headers.delete("Vary");
}

function fallbackForRequest(request: Request): Lang {
  return fallbackLang({
    cookie: request.headers.get("cookie"),
    acceptLanguage: request.headers.get("accept-language"),
  });
}

export function resolveRequestLocale(request: Request): LocaleResolution {
  return resolveLocale({
    search: new URL(request.url).search,
    cookie: request.headers.get("cookie"),
    acceptLanguage: request.headers.get("accept-language"),
  });
}

function localeRedirect(
  request: Request,
  target: URL | string,
  lang: Lang,
  status: number,
  format: "html" | "json" = "html"
): Response {
  const location = sameOriginRedirectUrl(target, request.url);
  if (!location) {
    return localeErrorResponse(
      request,
      {
        ok: false,
        code: "invalid_locale",
        message: "Locale must be exactly vi or en.",
      },
      format
    );
  }
  const headers = new Headers({
    "Cache-Control": LOCALE_PRIVATE_CACHE_CONTROL,
    "Content-Language": lang,
    Location: location.toString(),
    Vary: LOCALE_VARY,
    "Referrer-Policy": "no-referrer",
  });
  setRedirectRobots(headers, new URL(request.url));
  return new Response(null, { status, headers });
}

export function temporaryLocaleRedirect(
  request: Request,
  target: URL | string,
  lang: Lang,
  format: "html" | "json" = "html"
): Response {
  return localeRedirect(request, target, lang, LOCALE_REDIRECT_STATUS, format);
}

export function permanentLocaleRedirect(
  request: Request,
  target: URL | string,
  lang: Lang
): Response {
  return localeRedirect(
    request,
    target,
    lang,
    PERMANENT_LOCALE_REDIRECT_STATUS
  );
}

export const API_CONTENT_LANGUAGE = "en, vi";

export function apiErrorResponse(
  status: number,
  payload: {
    error: string;
    message: string;
    message_vi?: string;
    /** What to call instead, for an agent reading the raw response. */
    next?: string;
    see?: string[];
  }
): Response {
  return Response.json(payload, {
    status,
    headers: {
      "Cache-Control": LOCALE_PRIVATE_CACHE_CONTROL,
      "Content-Language": API_CONTENT_LANGUAGE,
      Vary: LOCALE_VARY,
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": NOINDEX_NOFOLLOW_ROBOTS,
    },
  });
}

export function localeErrorResponse(
  _request: Request,
  error: Extract<LocaleResolution, { ok: false }>,
  format: "html" | "json"
): Response {
  if (format === "json") {
    return apiErrorResponse(400, {
      error: error.code,
      message: error.message,
      message_vi: "Tham số locale không hợp lệ hoặc bị lặp/xung đột.",
    });
  }
  const headers = new Headers({
    "Cache-Control": LOCALE_PRIVATE_CACHE_CONTROL,
    "Content-Language": API_CONTENT_LANGUAGE,
    "Content-Type": "text/html; charset=utf-8",
    Vary: LOCALE_VARY,
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": NOINDEX_NOFOLLOW_ROBOTS,
  });
  const body = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Invalid locale</title><body><h1>Yêu cầu locale không hợp lệ / Invalid locale request</h1><p>${escapeHtml(error.message)}</p></body></html>`;
  return new Response(body, { status: 400, headers });
}

type ApiLocaleResolution =
  | { ok: true; locale: Extract<LocaleResolution, { ok: true }> }
  | { ok: false; response: Response };

export function resolveApiRequestLocale(request: Request): ApiLocaleResolution {
  const normalized = normalizeLocaleRequest(request, { format: "json" });
  if (normalized) return { ok: false, response: normalized };
  const locale = resolveRequestLocale(request);
  return locale.ok
    ? { ok: true, locale }
    : { ok: false, response: localeErrorResponse(request, locale, "json") };
}

export function normalizeLocaleRequest(
  request: Request,
  options: {
    format: "html" | "json";
    neutralPath?: boolean;
    redirectPath?: string;
    allowRedirect?: boolean;
  } = {
    format: "json",
  }
): Response | null {
  const resolution = resolveRequestLocale(request);
  if (!resolution.ok) {
    return localeErrorResponse(request, resolution, options.format);
  }
  if (options.allowRedirect === false) return null;

  const url = new URL(request.url);
  if (options.neutralPath && hasLocaleQuery(url.search)) {
    const href = neutralLocaleRedirect(url.pathname, url.search, url.hash);
    if (href) {
      const response = temporaryLocaleRedirect(
        request,
        href,
        "en",
        options.format
      );
      if (response.status === LOCALE_REDIRECT_STATUS && resolution.explicit) {
        response.headers.append(
          "Set-Cookie",
          langCookieHeader(resolution.lang)
        );
      }
      return response;
    }
  }
  if (resolution.legacy) {
    const href = canonicalLocaleRedirect(
      options.redirectPath ?? url.pathname,
      url.search,
      url.hash,
      resolution.lang
    );
    if (href) {
      return temporaryLocaleRedirect(
        request,
        href,
        resolution.lang,
        options.format
      );
    }
  }
  return null;
}

export function resolveServerFnLocaleRequest(
  request: Request
): Response | null {
  const resolution = resolveRequestLocale(request);
  if (!resolution.ok) {
    return apiErrorResponse(400, {
      error: resolution.code,
      message: resolution.message,
      message_vi: "Tham số locale không hợp lệ hoặc bị lặp/xung đột.",
    });
  }
  return null;
}

function setSafePublicPolicy(headers: Headers, publicControl: string): void {
  const existing = headers.get("Cache-Control")?.toLowerCase() ?? "";
  if (!existing.includes("private") && !existing.includes("no-store")) {
    headers.set("Cache-Control", publicControl);
  }
}

/** Six hours only where a purge actually drops the copy. */
function localizedPublicCache(pathname: string, headers: Headers): string {
  if (isEditionDocumentPath(pathname) || headers.has("Cache-Tag")) {
    return SSR_LOCALIZED_CACHE_CONTROL;
  }
  return SSR_LOCALIZED_HOUR_CACHE_CONTROL;
}

export function withSsrLocaleResponse(
  request: Request,
  response: Response
): Response {
  const url = new URL(request.url);
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return response;
  }
  if (isServerFnRequest(request)) {
    return response;
  }
  const resolution = resolveRequestLocale(request);
  const lang = resolution.ok ? resolution.lang : fallbackForRequest(request);
  const privateRoute = isPrivateSsrPath(url.pathname, url.search);
  const neutral = isLanguageNeutralSsrPath(url.pathname);
  const localized = isLocalizedSsrPath(url.pathname);
  const contentLanguage = neutral ? "en" : lang;
  const headers = new Headers(response.headers);

  if (response.status >= 300 && response.status < 400) {
    headers.set("Cache-Control", LOCALE_PRIVATE_CACHE_CONTROL);
    headers.set("Content-Language", contentLanguage);
    headers.set("Referrer-Policy", "no-referrer");
    setRedirectRobots(headers, url);
    appendVary(headers, LOCALE_VARY);
  } else if (response.status >= 400) {
    headers.set("Cache-Control", LOCALE_PRIVATE_CACHE_CONTROL);
    headers.set("Content-Language", contentLanguage);
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Robots-Tag", NOINDEX_NOFOLLOW_ROBOTS);
    appendVary(headers, LOCALE_VARY);
  } else if (privateRoute) {
    headers.set("Cache-Control", LOCALE_PRIVATE_CACHE_CONTROL);
    headers.set("Content-Language", contentLanguage);
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Robots-Tag", NOINDEX_NOFOLLOW_ROBOTS);
    appendVary(headers, LOCALE_VARY);
  } else if (neutral) {
    headers.set("Content-Language", "en");
    setSafePublicPolicy(headers, SSR_NEUTRAL_CACHE_CONTROL);
    appendVary(headers, LOCALE_VARY);
  } else if (localized) {
    headers.set("Content-Language", lang);
    if (hasCanonicalLocaleQuery(url.search)) {
      setSafePublicPolicy(headers, localizedPublicCache(url.pathname, headers));
      removeVary(headers, LOCALE_VARY);
    } else {
      headers.set("Cache-Control", LOCALE_PRIVATE_CACHE_CONTROL);
      appendVary(headers, LOCALE_VARY);
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export { appendVary };

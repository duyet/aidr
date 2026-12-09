import { SAFE_PARAMS, sanitizeUrl } from "./analytics/url-privacy";
import { withLang } from "./locale-url";
import { submitPrefillUrl } from "./submit-prefill";
import type { Lang } from "./types";

const PROBE_ORIGIN = "https://return.invalid";
const AUTH_PATHS = ["/sign-in", "/sign-up"];
/** Campaign tags describe how one visitor arrived. The page that renders this
 *  link is cached and shared, so keeping them would hand the first visitor's
 *  tags to every later reader's sign-in. */
const RETURN_PARAMS = SAFE_PARAMS.filter(
  (name) => name !== "ref" && !name.startsWith("utm_")
);

/**
 * `url` is not in SAFE_PARAMS (it can hold anything a reader pasted), so the
 * generic filter drops it. The one place it is a value our own links set is
 * the submit form's pre-fill, so a reader sent to sign in from
 * `/contribute/new?url=` returns with the link still filled in. Only a link
 * `submitPrefillUrl` accepts (http or https, bounded) is carried.
 */
function withSubmitPrefill(url: URL, back: string): string {
  if (url.pathname !== "/contribute/new") return back;
  const prefill = submitPrefillUrl(url.searchParams.get("url"));
  if (!prefill) return back;
  const out = new URL(back, PROBE_ORIGIN);
  out.searchParams.set("url", prefill);
  return `${out.pathname}${out.search}`;
}

/**
 * `returnTo` as a path on this site, or null. Resolving against a probe
 * origin rejects anything a browser would send elsewhere: `//host`,
 * `/\host`, `https://host`, `javascript:`. Auth routes are rejected too, so
 * sign-in never returns to itself. The path goes to Clerk, so only
 * SAFE_PARAMS that are not campaign tags survive (a mailed subscriber token
 * must not) and the hash is
 * dropped, which the server never sees and so could not render.
 */
export function sameOriginReturnPath(returnTo: string): string | null {
  let url: URL;
  try {
    url = new URL(returnTo, PROBE_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PROBE_ORIGIN) return null;
  const path = url.pathname;
  if (AUTH_PATHS.some((p) => path === p || path.startsWith(`${p}/`))) {
    return null;
  }
  const back = sanitizeUrl(url.href, RETURN_PARAMS).slice(PROBE_ORIGIN.length);
  // Dot segments collapse during parsing, so `/..//host` comes out as
  // `//host`. Check the path a browser will read, not the one written.
  if (back.startsWith("//") || back.startsWith("/\\")) return null;
  return withSubmitPrefill(url, back);
}

/**
 * /sign-in carrying Clerk's `redirect_url`. Clerk ranks it above the
 * provider's `signInFallbackRedirectUrl` (the homepage), so the reader lands
 * back on `returnTo` after signing in.
 */
export function signInHref(lang: Lang, returnTo: string): string {
  return authHref("/sign-in", lang, returnTo);
}

/** `signInHref` for the sign-up page. */
export function signUpHref(lang: Lang, returnTo: string): string {
  return authHref("/sign-up", lang, returnTo);
}

function authHref(path: string, lang: Lang, returnTo: string): string {
  const href = withLang(path, lang);
  const back = sameOriginReturnPath(returnTo);
  if (!back) return href;
  const url = new URL(href, PROBE_ORIGIN);
  url.searchParams.set("redirect_url", back);
  return `${url.pathname}${url.search}`;
}

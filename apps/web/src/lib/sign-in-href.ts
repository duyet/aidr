import { SAFE_PARAMS, sanitizeUrl } from "./analytics/url-privacy";
import { withLang } from "./locale-url";
import { submitPrefillUrl } from "./submit-prefill";
import type { Lang } from "./types";

const PROBE_ORIGIN = "https://return.invalid";
const AUTH_PATHS = ["/sign-in", "/sign-up"];
const RETURN_PARAMS = SAFE_PARAMS.filter(
  (name) => name !== "ref" && !name.startsWith("utm_")
);

function withSubmitPrefill(url: URL, back: string): string {
  if (url.pathname !== "/contribute/new") return back;
  const prefill = submitPrefillUrl(url.searchParams.get("url"));
  if (!prefill) return back;
  const out = new URL(back, PROBE_ORIGIN);
  out.searchParams.set("url", prefill);
  return `${out.pathname}${out.search}`;
}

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
  if (back.startsWith("//") || back.startsWith("/\\")) return null;
  return withSubmitPrefill(url, back);
}

export function signInHref(lang: Lang, returnTo: string): string {
  return authHref("/sign-in", lang, returnTo);
}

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

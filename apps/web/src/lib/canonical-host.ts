import { SITE_URL } from "./site";

const SITE_HOST = new URL(SITE_URL).hostname;
const WWW_HOST = `www.${SITE_HOST}`;

/** One address per page: `www.` and other ports move to the bare host. */
export function canonicalHostRedirect(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  const canonical = url.hostname === SITE_HOST && url.port === "";
  if (canonical || (url.hostname !== SITE_HOST && url.hostname !== WWW_HOST)) {
    return null;
  }
  url.protocol = "https:";
  url.hostname = SITE_HOST;
  url.port = "";
  return new Response(null, {
    status: 301,
    headers: { "Cache-Control": "no-store", Location: url.toString() },
  });
}

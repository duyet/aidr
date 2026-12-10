import { SITE_URL } from "./site";

const SITE_HOST = new URL(SITE_URL).hostname;

/**
 * Cloudflare also serves the site on its other HTTPS ports. Each port is its
 * own cache key, and relative links keep a crawler on it, so those pages were
 * rendered a second time. GET and HEAD move to the canonical origin. The 301
 * is `no-store`: a stored copy keyed without the port would loop the
 * canonical URL.
 */
export function alternatePortRedirect(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  if (url.hostname !== SITE_HOST || url.port === "") return null;
  url.protocol = "https:";
  url.port = "";
  return new Response(null, {
    status: 301,
    headers: { "Cache-Control": "no-store", Location: url.toString() },
  });
}

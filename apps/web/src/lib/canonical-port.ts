import { SITE_URL } from "./site";

const SITE_HOST = new URL(SITE_URL).hostname;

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

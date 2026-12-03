const ALLOWED_ORIGINS = new Set([
  "https://blog.duyet.net",
  "https://duyet.net",
  "https://www.duyet.net",
  "https://aidr.today",
  // Legacy hostname; subscribe widgets on old bookmarks still preflight here.
  "https://news.duyet.net",
]);

const PREVIEW_HOSTS = new Set([
  "duyet-blog.pages.dev",
  "duyet-home.pages.dev",
  "duyet-news.pages.dev",
  "aidr.pages.dev",
]);

function isLocalHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1";
}

function requestIsLocal(requestUrl: string | undefined): boolean {
  if (!requestUrl) return false;
  try {
    return isLocalHost(new URL(requestUrl).hostname);
  } catch {
    return false;
  }
}

export const SUBSCRIBE_PATH = "/api/subscribe";

/** Local dev origins are allowed only when the request itself reached a local
 * host, so a production Worker never trusts a page on someone's localhost. */
export function isAllowedOrigin(
  origin: string | null,
  requestUrl?: string
): origin is string {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const host = url.hostname;
    if (isLocalHost(host)) return requestIsLocal(requestUrl);
    if (
      url.protocol === "https:" &&
      (host === "aidr.today" ||
        host.endsWith(".aidr.today") ||
        host === "duyet.net" ||
        host.endsWith(".duyet.net"))
    ) {
      return true;
    }
    return url.protocol === "https:" && PREVIEW_HOSTS.has(host);
  } catch {
    return false;
  }
}

export function isSubscribePath(request: Request): boolean {
  try {
    return new URL(request.url).pathname === SUBSCRIBE_PATH;
  } catch {
    return false;
  }
}

export function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin");
  const requested = request.headers.get("Access-Control-Request-Headers");
  const headers: Record<string, string> = {
    Vary: "Origin",
    "Cache-Control": "no-store",
  };
  if (isAllowedOrigin(origin, request.url)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, DELETE, OPTIONS";
    headers["Access-Control-Allow-Headers"] =
      requested && requested.length > 0 ? requested : "Content-Type, Accept";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

export function withCors(request: Request, response: Response): Response {
  const next = new Response(response.body, response);
  for (const [key, value] of Object.entries(corsHeaders(request))) {
    next.headers.set(key, value);
  }
  return next;
}

export function preflight(request: Request): Response {
  return withCors(request, new Response(null, { status: 204 }));
}

/**
 * TanStack Start + Pages `not_found_handling = "single-page-application"`
 * serves index.html for OPTIONS, so the file-route OPTIONS handler never
 * runs. Intercept `/api/subscribe` in the Worker fetch entry instead.
 */
export async function handleSubscribeCors(
  request: Request,
  next: () => Response | Promise<Response>
): Promise<Response> {
  if (!isSubscribePath(request)) return await next();
  if (request.method === "OPTIONS") return preflight(request);
  return withCors(request, await next());
}

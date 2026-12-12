/**
 * Workers Cache API in front of SSR. A Worker response is not stored by the
 * CDN on its own, so without this every distinct query string re-renders the
 * page. The key drops tracking params so extension/newsletter/social clicks
 * share one entry with the clean URL.
 *
 * Only public, locale-keyed HTML is stored: never `private`/`no-store`, never
 * a response with `Set-Cookie`, never a non-200, never a request carrying
 * auth. Locale policy itself stays in `locale-response.ts`.
 *
 * A render that may be stored gets the URL its key names, without the dropped
 * params. Robots and JSON-LD read the query, so rendering the raw URL stored a
 * `noindex` copy for the clean one.
 *
 * An entry is fresh for the `s-maxage` its render declared, then served STALE
 * for up to `EDGE_CACHE_STALE_S` while one background render per key per
 * isolate replaces it. The stored copy carries the long `s-maxage` so the
 * Cache API keeps it through the stale window; the client always receives
 * the render's own Cache-Control and Vary.
 *
 * The homepage, story and archive pages have a second tier in R2
 * (`global-html-cache.ts`): a colo with no usable copy serves another colo's
 * stored render instead of rendering.
 */

import {
  ARCHIVE_SSR_PATH,
  edgeSearchParams,
  HOME_FACET_FRESH_S,
  HOME_FACET_PARAMS,
  isFacetedHomeKey,
  STORY_SSR_PATH,
} from "./edge-cache-routes";
import {
  CONTENT_VERSION_PARAM,
  EDGE_CACHE_FRESH_MAX_S,
  EDGE_CACHE_SETTLED_FRESH_S,
  EDGE_CACHE_STALE_S,
  EDGE_CACHE_VERSION,
  EDGE_FRESH_HINT_HEADER,
  EDITION_TTL_S,
  STORY_SETTLED_FRESH_S,
} from "./edge-cache-window";
import {
  type GlobalHtmlCache,
  isGloballyCachedKey,
  isGlobalWriteAllowed,
} from "./global-html-cache";
import { resolveLocale } from "./lang";
import {
  isLanguageNeutralSsrPath,
  isLocalizedSsrPath,
  isPrivateSsrPath,
} from "./locale-routing";
import { hasCanonicalLocaleQuery } from "./locale-url";
import {
  markStage,
  markStageIfWaited,
  withoutRequestTiming,
} from "./request-timing";

export { EDGE_CACHE_FRESH_MAX_S, EDGE_CACHE_STALE_S };

export const EDGE_CACHE_HEADER = "x-aidr-cache";
function isLocaleKeyedSsrPath(pathname: string): boolean {
  return isLocalizedSsrPath(pathname) || ARCHIVE_SSR_PATH.test(pathname);
}

/** A story id with no row: briefly stored so a crawler walking ids costs one lookup per minute. */
const NOT_FOUND_FRESH_S = 60;
/** A legacy story URL's canonical 307 never changes for a given id. */
const CANONICAL_REDIRECT_FRESH_S = 3600;

type WaitUntil = { waitUntil?: (p: Promise<unknown>) => void } | undefined;

const TRACKING_PARAMS = new Set(["ref", "fbclid", "gclid"]);

function isTrackingParam(name: string): boolean {
  const key = name.toLowerCase();
  return (
    TRACKING_PARAMS.has(key) || key.startsWith("utm_") || key.startsWith("mc_")
  );
}

/**
 * Origin + path + the params the route reads, sorted. Pages that read only
 * the locale keep nothing else, so `?x=N` cannot mint a new key. Everywhere
 * else tracking params are dropped. The homepage's facets keep their name
 * with an empty value (`HOME_FACET_PARAMS`), so every tag shares one key.
 * Hash never reaches a Worker.
 */
export function normalizedCacheUrl(rawUrl: string): URL {
  const url = new URL(rawUrl);
  const reads = edgeSearchParams(url.pathname);
  const kept = [...url.searchParams.entries()]
    .filter(([name]) => (reads ? reads.has(name) : !isTrackingParam(name)))
    .sort(([a, av], [b, bv]) =>
      a === b ? av.localeCompare(bv) : a.localeCompare(b)
    );
  url.search = "";
  const home = url.pathname === "/";
  for (const [name, value] of kept) {
    if (home && HOME_FACET_PARAMS.has(name)) {
      if (!url.searchParams.has(name)) url.searchParams.append(name, "");
      continue;
    }
    url.searchParams.append(name, value);
  }
  url.hash = "";
  return url;
}

function cleanRequest(request: Request): Request {
  return new Request(normalizedCacheUrl(request.url), request);
}

/** Clerk session / dev-browser cookies and bearer tokens mean a signed-in view. */
export function hasAuthSignal(request: Request): boolean {
  if (request.headers.get("authorization")) return true;
  const cookie = request.headers.get("cookie");
  if (!cookie) return false;
  for (const part of cookie.split(";")) {
    const eq = part.indexOf("=");
    const name = (eq === -1 ? part : part.slice(0, eq)).trim();
    const value = eq === -1 ? "" : part.slice(eq + 1).trim();
    if (name.startsWith("__session") || name.startsWith("__clerk")) return true;
    // Clerk sets `__client_uat=0` for signed-out visitors.
    if (name.startsWith("__client_uat") && value !== "0" && value !== "") {
      return true;
    }
  }
  return false;
}

/**
 * Cache key for a request, or null when it must bypass the cache. Localized
 * pages are keyed by their explicit `?lang=`; language-neutral pages render
 * navigation in the requester's resolved locale, so that locale joins the key.
 * An edition page's key also carries its `contentVersion`, so a copy stops
 * matching the moment the content changes.
 */
export function edgeCacheKey(
  request: Request,
  contentVersion: number | null = null
): Request | null {
  if (request.method !== "GET") return null;
  const accept = request.headers.get("accept") || "*/*";
  if (!/(^|,)\s*(\*\/\*|text\/html)/.test(accept)) return null;
  if (hasAuthSignal(request)) return null;
  const url = normalizedCacheUrl(request.url);
  if (isPrivateSsrPath(url.pathname, url.search)) return null;
  if (isLanguageNeutralSsrPath(url.pathname)) {
    const locale = resolveLocale({
      search: url.search,
      cookie: request.headers.get("cookie"),
      acceptLanguage: request.headers.get("accept-language"),
    });
    if (!locale.ok) return null;
    url.searchParams.set("__l", locale.lang);
  } else if (
    !(isLocaleKeyedSsrPath(url.pathname) && hasCanonicalLocaleQuery(url.search))
  ) {
    return null;
  }
  url.searchParams.set("__v", EDGE_CACHE_VERSION);
  setContentVersion(url, contentVersion);
  return new Request(url.toString(), { method: "GET" });
}

function setContentVersion(url: URL, contentVersion: number | null): void {
  if (contentVersion !== null) {
    url.searchParams.set(CONTENT_VERSION_PARAM, String(contentVersion));
  }
}

/** Seconds a shared cache may keep the response, or 0 when it must not. */
export function sharedMaxAge(response: Response): number {
  if (response.status !== 200) return 0;
  if (response.headers.has("set-cookie")) return 0;
  const vary = response.headers.get("vary") ?? "";
  if (vary.split(",").some((v) => v.trim() === "*")) return 0;
  const control = (response.headers.get("cache-control") ?? "").toLowerCase();
  if (/\b(private|no-store|no-cache)\b/.test(control)) return 0;
  const match = /\bs-maxage=(\d+)/.exec(control);
  return match ? Number(match[1]) : 0;
}

function edgeCache(): Cache | null {
  const c = (globalThis as { caches?: { default?: Cache } }).caches;
  return c?.default ?? null;
}

type CacheState = "HIT" | "STALE" | "R2" | "MISS";

/** Fresh seconds a settled render of `key` may claim: longer for a story. */
function settledFresh(key: Request): number {
  return STORY_SSR_PATH.test(new URL(key.url).pathname)
    ? STORY_SETTLED_FRESH_S
    : EDGE_CACHE_SETTLED_FRESH_S;
}

/** Fresh seconds for a response that declared `declared`, settled hint included. */
function withSettledHint(
  key: Request,
  settled: boolean,
  declared: number
): number {
  return declared > 0 && settled
    ? Math.max(declared, settledFresh(key))
    : declared;
}

/** A render with the route's internal hint already read and removed. */
interface Rendered {
  response: Response;
  settled: boolean;
}

/** The only reader of `EDGE_FRESH_HINT_HEADER`: nothing below it can leak the hint. */
async function takeSettled(render: () => Promise<Response>): Promise<Rendered> {
  const response = await render();
  if (!response.headers.has(EDGE_FRESH_HINT_HEADER)) {
    return { response, settled: false };
  }
  const out = new Response(response.body, response);
  out.headers.delete(EDGE_FRESH_HINT_HEADER);
  return { response: out, settled: true };
}

function stamp(response: Response, state: CacheState): Response {
  // Cached and freshly built responses may have immutable headers.
  const out = new Response(response.body, response);
  out.headers.set(EDGE_CACHE_HEADER, state);
  // Readable by the page (same origin) so web-vitals can split by cache.
  out.headers.append("server-timing", `aidr-cache;desc=${state}`);
  return out;
}

const CLIENT_CC = "x-aidr-client-cc";
const CLIENT_VARY = "x-aidr-client-vary";
const STORED_AT = "x-aidr-stored-at";
const FRESH = "x-aidr-fresh";
const STALE_FOR = "x-aidr-stale-for";

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

/** Client headers move to `x-aidr-*` so the Cache API keeps the copy through the stale window. */
function toStored(response: Response, fresh: number): Response {
  const stored = new Response(response.clone().body, response);
  stored.headers.set(
    CLIENT_CC,
    response.headers.get("cache-control") ?? "private, no-store"
  );
  const vary = response.headers.get("vary");
  if (vary) stored.headers.set(CLIENT_VARY, vary);
  // The key already carries the locale, and the Cache API would otherwise
  // refuse to match on a different Cookie.
  stored.headers.delete("vary");
  stored.headers.set(STORED_AT, String(nowSeconds()));
  stored.headers.set(FRESH, String(fresh));
  // A 404 or redirect is never served stale: the story may exist a minute later.
  const staleFor = response.status === 200 ? EDGE_CACHE_STALE_S : 0;
  stored.headers.set(STALE_FOR, String(staleFor));
  stored.headers.set("cache-control", `s-maxage=${fresh + staleFor}`);
  return stored;
}

function toClient(hit: Response, state: CacheState): Response {
  const out = stamp(hit, state);
  out.headers.set(
    "cache-control",
    out.headers.get(CLIENT_CC) ?? "private, no-store"
  );
  const vary = out.headers.get(CLIENT_VARY);
  if (vary) out.headers.set("vary", vary);
  for (const h of [CLIENT_CC, CLIENT_VARY, STORED_AT, FRESH, STALE_FOR]) {
    out.headers.delete(h);
  }
  return out;
}

function entryAge(hit: Response): number {
  return nowSeconds() - Number(hit.headers.get(STORED_AT) ?? 0);
}

function entryState(hit: Response): "HIT" | "STALE" | "EXPIRED" {
  const age = entryAge(hit);
  const fresh = Number(hit.headers.get(FRESH) ?? 0);
  if (age <= fresh) return "HIT";
  const staleFor = Number(hit.headers.get(STALE_FOR) ?? EDGE_CACHE_STALE_S);
  if (age <= fresh + staleFor) return "STALE";
  return "EXPIRED";
}

/** A render outside the cache ends the `ssr` stage, omitted when it waited on nothing. */
async function renderStaged(
  render: () => Promise<Response>
): Promise<Response> {
  const { response } = await takeSettled(render);
  markStageIfWaited("ssr");
  return response;
}

const revalidating = new Set<string>();

function logServed(
  key: Request,
  state: CacheState,
  age: number | null,
  global: boolean
): void {
  const url = new URL(key.url);
  const lang = url.searchParams.get("lang") ?? url.searchParams.get("__l");
  console.log({
    event: "html-cache",
    state,
    path: url.pathname,
    lang,
    age,
    global,
  });
}

/**
 * Match policy shared by both entry points. `declaredFresh` returns the
 * seconds a render counts as fresh, or 0 when it must not be stored. A
 * `globalCache` serves keys `isGloballyCachedKey` admits from R2 when this
 * colo holds no usable copy.
 */
async function serveThroughCache(
  cache: Cache,
  key: Request,
  ctx: WaitUntil,
  render: () => Promise<Rendered>,
  declaredFresh: (rendered: Rendered) => number,
  globalCache: GlobalHtmlCache | null
): Promise<Response> {
  const shared = globalCache && isGloballyCachedKey(key) ? globalCache : null;
  const facetFloor = isFacetedHomeKey(new URL(key.url))
    ? HOME_FACET_FRESH_S
    : 0;
  // A key that names its content version cannot outlive a content change,
  // so it stays fresh for the edition lifetime, not the page's short one.
  const versionFloor = new URL(key.url).searchParams.has(CONTENT_VERSION_PARAM)
    ? EDITION_TTL_S
    : 0;
  const freshFor = (rendered: Rendered) => {
    const declared = declaredFresh(rendered);
    return Math.min(
      declared > 0 ? Math.max(declared, facetFloor, versionFloor) : 0,
      rendered.settled ? settledFresh(key) : EDGE_CACHE_FRESH_MAX_S
    );
  };
  const served = (entry: Response, state: CacheState) => {
    logServed(key, state, entryAge(entry), shared !== null);
    return toClient(entry, state);
  };
  const settle = async (work: Promise<unknown>) => {
    const safe = work.catch(() => undefined);
    if (ctx?.waitUntil) ctx.waitUntil(safe);
    else await safe;
  };
  // A render happens only when neither this colo nor R2 holds a fresh copy,
  // so every render of a 200 refreshes R2: writes per key stay at about one
  // per fresh window, and other colos read it fresh instead of rendering.
  // A colo keeps a shared key at most `EDGE_CACHE_FRESH_MAX_S` before it asks
  // R2 again, so a purged copy (`purgeStoryHtml`) leaves every colo within
  // that hour while the R2 copy stays fresh for its full window.
  const store = (rendered: Rendered, fresh: number) => {
    const local = toStored(
      rendered.response,
      shared ? Math.min(fresh, EDGE_CACHE_FRESH_MAX_S) : fresh
    );
    const forGlobal =
      shared &&
      rendered.response.status === 200 &&
      isGlobalWriteAllowed(key, rendered.settled)
        ? toStored(rendered.response, fresh)
        : null;
    return Promise.all([
      cache.put(key, local).catch(() => undefined),
      forGlobal && shared?.put(key, forGlobal, fresh, rendered.settled),
    ]);
  };
  /** An R2 copy as this colo keeps it: same render time, at most an hour more. */
  const localCopy = (copy: Response): Response => {
    const out = new Response(copy.clone().body, copy);
    const fresh = Number(copy.headers.get(FRESH) ?? 0);
    out.headers.set(
      FRESH,
      String(Math.min(fresh, entryAge(copy) + EDGE_CACHE_FRESH_MAX_S))
    );
    return out;
  };
  // `copy` undefined: R2 not read yet. Null: read, nothing usable.
  const revalidate = (copy?: Response | null) => {
    if (!ctx?.waitUntil || revalidating.has(key.url)) return;
    revalidating.add(key.url);
    // The work outlives this response, so its marks must not land in this
    // request's Server-Timing.
    ctx.waitUntil(
      withoutRequestTiming(async () => {
        try {
          const known =
            copy !== undefined ? copy : shared ? await shared.get(key) : null;
          // Another colo already refreshed it; keep its stored-at so the
          // copy expires on the render's clock, not this colo's.
          if (known && entryState(known) === "HIT") {
            return await cache.put(key, localCopy(known));
          }
          const rendered = await render();
          const fresh = freshFor(rendered);
          if (fresh > 0) await store(rendered, fresh);
        } catch {
          // The stale entry stays; the next stale hit retries.
        } finally {
          revalidating.delete(key.url);
        }
      })
    );
  };

  const hit = await cache.match(key).catch(() => undefined);
  const local = hit ? entryState(hit) : "EXPIRED";
  if (hit && local === "HIT") {
    markStage("cache");
    return served(hit, "HIT");
  }
  if (hit && local === "STALE") {
    markStage("cache");
    // Without waitUntil nothing can outlive the response, so serve as a hit.
    if (!ctx?.waitUntil) return served(hit, "HIT");
    revalidate();
    return served(hit, "STALE");
  }

  const copy = shared ? await shared.get(key) : null;
  markStage("cache");
  const remote = copy ? entryState(copy) : "EXPIRED";
  if (copy && remote !== "EXPIRED") {
    await settle(cache.put(key, localCopy(copy)));
    if (remote === "STALE") revalidate(copy);
    return served(copy, "R2");
  }

  const rendered = await render();
  markStageIfWaited("ssr");
  logServed(key, "MISS", null, shared !== null);
  const fresh = freshFor(rendered);
  if (fresh <= 0) return rendered.response;
  await settle(store(rendered, fresh));
  return stamp(rendered.response, "MISS");
}

/**
 * Serve `render()` through the edge cache when the request qualifies. `render`
 * gets the request to render and must return the final, policy-stamped
 * response (`withSsrLocaleResponse`).
 */
export async function cachedSsrResponse(
  request: Request,
  ctx: WaitUntil,
  render: (request: Request) => Promise<Response>,
  globalCache: GlobalHtmlCache | null = null,
  contentVersion: number | null = null
): Promise<Response> {
  const cache = edgeCache();
  const key = cache ? edgeCacheKey(request, contentVersion) : null;
  if (!(cache && key)) return renderStaged(() => render(request));
  return serveThroughCache(
    cache,
    key,
    ctx,
    () => takeSettled(() => render(cleanRequest(request))),
    ({ response, settled }) =>
      briefFresh(key, response) ??
      withSettledHint(key, settled, sharedMaxAge(response)),
    globalCache
  );
}

/**
 * Fresh seconds for a story 404 or canonical 307, whose own headers are
 * `private, no-store` and stay so for the client. Null for anything else.
 */
function briefFresh(key: Request, response: Response): number | null {
  const { pathname } = new URL(key.url);
  const isStory = STORY_SSR_PATH.test(pathname);
  if (!(isStory || ARCHIVE_SSR_PATH.test(pathname))) return null;
  if (response.headers.has("set-cookie")) return 0;
  if (response.status === 404) return NOT_FOUND_FRESH_S;
  if (isStory && response.status === 307 && response.headers.has("location")) {
    return CANONICAL_REDIRECT_FRESH_S;
  }
  return null;
}

/**
 * Resolved language for a GET HTML request to a localized page that carries
 * no canonical `?lang=` (bare `/`), or null when it must not be cached.
 */
export function bareLocalizedCacheLang(request: Request): string | null {
  if (request.method !== "GET") return null;
  const accept = request.headers.get("accept") || "*/*";
  if (!/(^|,)\s*(\*\/\*|text\/html)/.test(accept)) return null;
  if (hasAuthSignal(request)) return null;
  const url = normalizedCacheUrl(request.url);
  if (!isLocaleKeyedSsrPath(url.pathname)) return null;
  if (hasCanonicalLocaleQuery(url.search)) return null;
  if (isPrivateSsrPath(url.pathname, url.search)) return null;
  const locale = resolveLocale({
    search: url.search,
    cookie: request.headers.get("cookie"),
    acceptLanguage: request.headers.get("accept-language"),
  });
  return locale.ok ? locale.lang : null;
}

/**
 * Worker-cache a response whose language comes from Cookie/Accept-Language
 * (bare `/feed.xml`). The resolved `lang` joins the key, so readers never
 * share another locale's copy; the client still receives the original
 * private/varied headers, so no downstream cache can mix languages either.
 * The entry stays fresh for `sharedControl`'s `s-maxage`.
 */
export async function cachedLocaleResponse(
  request: Request,
  ctx: WaitUntil,
  lang: string,
  sharedControl: string,
  render: (request: Request) => Promise<Response>,
  globalCache: GlobalHtmlCache | null = null,
  contentVersion: number | null = null
): Promise<Response> {
  const cache = edgeCache();
  if (!cache || request.method !== "GET" || hasAuthSignal(request)) {
    return renderStaged(() => render(request));
  }
  const url = normalizedCacheUrl(request.url);
  url.searchParams.set("__l", lang);
  url.searchParams.set("__v", EDGE_CACHE_VERSION);
  setContentVersion(url, contentVersion);
  const key = new Request(url.toString(), { method: "GET" });
  const fresh = Number(/\bs-maxage=(\d+)/.exec(sharedControl)?.[1] ?? 0);
  return serveThroughCache(
    cache,
    key,
    ctx,
    () => takeSettled(() => render(cleanRequest(request))),
    ({ response, settled }) =>
      response.status !== 200 || response.headers.has("set-cookie")
        ? 0
        : withSettledHint(key, settled, fresh),
    globalCache
  );
}

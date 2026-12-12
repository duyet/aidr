import handler from "@tanstack/react-start/server-entry";
import { appShortLinkResponse } from "../worker/app-short-link";
import { AASA_PATH, aasaResponse } from "../worker/apple-app-site-association";
import { chromeShortLinkResponse } from "../worker/chrome-short-link";
import { handleClerkProxy, isClerkProxyPath } from "../worker/clerk-proxy";
import { handleAidrZipRequest } from "../worker/extension-zip";
import { ensureIngestAlarm, tickIngest } from "../worker/ingest-schedule";
import { NewsIngestScheduler } from "../worker/ingest-scheduler";
import { handlePublicAsset } from "../worker/public-assets";
import { handlePublicCors } from "../worker/public-cors";
import { consumePushBatch } from "../worker/push/consume";
import type { PushMessage } from "../worker/push/jobs";
import { handleSubscribeCors } from "../worker/subscribe/cors";
import type { Env } from "../worker/types";
import { NewsIngestWorkflow } from "../worker/workflow";
import {
  handleAgentDiscovery,
  withHomepageHeaders,
} from "./lib/agent-discovery";
import { alternatePortRedirect } from "./lib/canonical-port";
import {
  CHANGELOG_FEED_CACHE_CONTROL,
  CHANGELOG_FEED_PATH,
} from "./lib/changelog/feed-path";
import {
  type ContentState,
  readContentState,
  recentContentState,
} from "./lib/content-version";
import {
  handleDayMarkdownRequest,
  isDayMarkdownPath,
} from "./lib/day-markdown";
import { readSession } from "./lib/db";
import {
  bareLocalizedCacheLang,
  cachedLocaleResponse,
  cachedSsrResponse,
} from "./lib/edge-cache";
import {
  isEditionDocumentPath,
  isEditionPath,
  withEditionEdgePolicy,
} from "./lib/edge-policy";
import { globalHtmlCache } from "./lib/global-html-cache";
import {
  handleHomeMarkdownRequest,
  isHomeMarkdownPath,
} from "./lib/home-markdown";
import { llmsFullTxtResponse, llmsTxtResponse } from "./lib/llms-txt";
import {
  apiErrorResponse,
  LOCALE_PRIVATE_CACHE_CONTROL,
  LOCALE_VARY,
  localeErrorResponse,
  normalizeLocaleRequest,
  permanentLocaleRedirect,
  resolveApiRequestLocale,
  resolveRequestLocale,
  resolveServerFnLocaleRequest,
  SSR_LOCALIZED_CACHE_CONTROL,
  temporaryLocaleRedirect,
  withSsrLocaleResponse,
} from "./lib/locale-response";
import {
  isLanguageNeutralSsrPath,
  isLocaleAwareApiPath,
  isPrivateSsrPath,
} from "./lib/locale-routing";
import { hasCanonicalLocaleQuery, withLang } from "./lib/locale-url";
import {
  markdownAlternateLink,
  negotiableMarkdownPath,
  prefersMarkdown,
  storyMarkdownAliasPath,
  withAcceptVary,
} from "./lib/markdown-negotiation";
import { MODEL_RELEASES_RSS_PATH } from "./lib/model-releases";
import { handleModelsXmlRequest } from "./lib/model-releases-rss";
import {
  loadNewsSitemapEntries,
  safeNewsSitemapResponse,
} from "./lib/news-sitemap";
import { applyNotFoundHttpStatus } from "./lib/not-found-status";
import { withRequestTiming, withServerTiming } from "./lib/request-timing";
import {
  withPrivateSetCookie,
  withRouteIndexabilityHeaders,
} from "./lib/route-indexability";
import { handleFeedXmlRequest, RSS_CACHE_CONTROL } from "./lib/rss";
import { withSecurityHeaders } from "./lib/security-headers";
import { classifyServerFnPath } from "./lib/server-fn-registry";
import { isServerFnBasePath, isServerFnPath } from "./lib/server-fn-request";
import {
  APP_SHORT_PATH,
  CHROME_SHORT_PATH,
  NEWS_SITEMAP_PATH,
  RSS_ALIAS_PATH,
  RSS_FEED_PATH,
  RSS_PRETTY_PATH,
} from "./lib/site";
import {
  buildSitemapIndexXml,
  buildSitemapXml,
  isCrawlerUserAgent,
  isRobotsBlockedCrawler,
  isRobotsDisallowedPath,
  loadDaySitemapUrls,
  loadSitemapMonthCounts,
  loadSitemapShardUrls,
  loadWeekSitemapUrls,
  parseSitemapShardPath,
  robotsResponse,
  SITEMAP_DAYS_CHILD_PATH,
  SITEMAP_STATIC_CHILD_PATH,
  SITEMAP_WEEKS_CHILD_PATH,
  safeSitemapIndexResponse,
  safeSitemapResponse,
  sitemapIndexEntries,
  sitemapResponse,
  staticSitemapUrls,
} from "./lib/sitemap";
import { legacyStoryRedirectPath } from "./lib/slug";
import { withSsrHead } from "./lib/ssr-head";
import { fetchStaticStory, parseStaticStoryPath } from "./lib/static-pages";
import {
  handleStoryMarkdownRequest,
  isStoryMarkdownPath,
} from "./lib/story-markdown";
import { recordRequestUsage } from "./lib/usage";
import {
  handleWeekMarkdownRequest,
  isWeekMarkdownPath,
} from "./lib/week-markdown";

async function resolveEnv(env?: Env): Promise<Env | undefined> {
  if (env?.DB) return env;
  try {
    const workers = await import("cloudflare:workers");
    return workers.env as Env;
  } catch {
    return env;
  }
}

async function resolveDb(env?: Env): Promise<D1Database | undefined> {
  return (await resolveEnv(env))?.DB;
}

/** Retired page paths and where they moved. Each is a locale-safe 301
 *  (307 when the request carries an explicit locale, see below), mirrored
 *  in-app by the matching route's `beforeLoad` for client navigations. */
const STRINGIFIED_NULL_PATHS = new Set(["/null", "/undefined"]);

const LEGACY_PAGE_REDIRECTS: Record<string, string | undefined> = {
  "/extension": "/subscribe",
};

function atPath(request: Request, pathname: string): Request {
  const url = new URL(request.url);
  url.pathname = pathname;
  return new Request(url.toString(), request);
}

async function serveMarkdown(
  request: Request,
  path: string,
  env: Env
): Promise<Response | null> {
  if (isStoryMarkdownPath(path)) {
    return handleStoryMarkdownRequest(request, env?.DB);
  }
  if (isDayMarkdownPath(path)) {
    return handleDayMarkdownRequest(request, await resolveDb(env));
  }
  if (isWeekMarkdownPath(path)) {
    return handleWeekMarkdownRequest(request, await resolveDb(env));
  }
  if (isHomeMarkdownPath(path)) {
    return handleHomeMarkdownRequest(request, await resolveDb(env));
  }
  return null;
}

/**
 * The content state an edition route needs, or null when the response stays
 * private to its reader and goes through no cache. A response a shared cache
 * may store reads the row itself; a bare page, which only the Worker cache
 * holds, reuses a recent read.
 */
function editionState(
  request: Request,
  env: Env
): Promise<ContentState | null> | null {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (!isEditionPath(url.pathname)) return null;
  const shared =
    hasCanonicalLocaleQuery(url.search) ||
    url.pathname === "/api/feed/freshness";
  if (!(shared || isEditionDocumentPath(url.pathname))) return null;
  return resolveDb(env).then((db) =>
    shared ? readContentState(db) : recentContentState(db)
  );
}

function isHtmlRequest(request: Request): boolean {
  return /(^|,)\s*(\*\/\*|text\/html)/.test(
    request.headers.get("Accept") || "*/*"
  );
}

const worker = {
  async fetch(
    request: Request,
    env: Env,
    ctx?: ExecutionContext,
    edition: Promise<ContentState | null> | null = null
  ) {
    const moved = alternatePortRedirect(request);
    if (moved) return moved;
    // Headless clients stringify a missing image URL into `/null`; no page
    // lives there, so answer before the asset lookup and the SPA render.
    if (STRINGIFIED_NULL_PATHS.has(new URL(request.url).pathname)) {
      return new Response("Not found\n", {
        status: 404,
        headers: { "Cache-Control": "no-store", "Content-Type": "text/plain" },
      });
    }
    const publicFile = await handlePublicAsset(request, env);
    if (publicFile) return publicFile;
    const path = new URL(request.url).pathname;
    // Markdown twins are generated from sanitized D1 rows only; they never
    // fetch external Markdown. They run ahead of the SPA catch-all, and a
    // negotiated one also ahead of both caches (see markdown-negotiation).
    const direct = await serveMarkdown(request, path, env);
    if (direct) return direct;
    const storyAlias = storyMarkdownAliasPath(path);
    if (storyAlias) {
      return handleStoryMarkdownRequest(atPath(request, storyAlias), env?.DB);
    }
    const markdownTwin = negotiableMarkdownPath(path);
    if (markdownTwin && prefersMarkdown(request.headers.get("Accept"))) {
      const negotiated = await serveMarkdown(
        atPath(request, markdownTwin),
        markdownTwin,
        env
      );
      if (negotiated) return withAcceptVary(negotiated);
    }
    if (path === "/favicon.ico") {
      // public/favicon.ico is a real multi-size ICO and handlePublicAsset
      // already served it above, so this only runs when the assets binding is
      // unavailable. Keep the root-convention request on an image rather than
      // 404ing into the SPA shell (console noise, and crawlers read HTML as a
      // broken icon).
      const dest = new URL(request.url);
      dest.pathname = "/favicon.svg";
      return Response.redirect(dest.toString(), 301);
    }
    if (isClerkProxyPath(path)) {
      return withRouteIndexabilityHeaders(
        request,
        handleClerkProxy(request, env)
      );
    }
    if (path === APP_SHORT_PATH) {
      return appShortLinkResponse();
    }
    if (path === CHROME_SHORT_PATH) {
      return chromeShortLinkResponse(request);
    }
    if (path === "/aidr.zip") {
      return handleAidrZipRequest(request);
    }
    if (
      path === "/api/public" ||
      path === "/api/admin/ingest" ||
      path === "/api/system" ||
      path.startsWith("/api/system/")
    ) {
      ctx?.waitUntil?.(ensureIngestAlarm(env));
    }
    if (path === "/robots.txt") {
      return robotsResponse();
    }
    if (
      path === AASA_PATH &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      return aasaResponse(request.method);
    }
    if (path === "/llms.txt") {
      return llmsTxtResponse();
    }
    if (path === "/llms-full.txt") {
      return llmsFullTxtResponse(await resolveDb(env));
    }
    const discovery = await handleAgentDiscovery(request);
    if (discovery) return discovery;

    // Discovery surfaces are Worker-owned and run before the SPA catch-all.
    // `/sitemap.xml` is a <sitemapindex> now: one static child, one child per
    // UTC month of publication, the day and week archive children, and the news sitemap. Every child keeps the
    // fail-closed contract — 200 valid XML, static-only on a D1 error.
    if (path === "/sitemap.xml") {
      try {
        return await safeSitemapIndexResponse(async () => {
          const db = await resolveDb(env);
          return db ? loadSitemapMonthCounts(readSession(db)) : [];
        });
      } catch (error) {
        console.error("sitemap.xml failed; serving static index", error);
        return sitemapResponse(
          buildSitemapIndexXml(sitemapIndexEntries([], Date.now()))
        );
      }
    }
    if (path === SITEMAP_STATIC_CHILD_PATH) {
      return sitemapResponse(buildSitemapXml(staticSitemapUrls()));
    }
    if (path === SITEMAP_DAYS_CHILD_PATH) {
      return safeSitemapResponse(async () => {
        const db = await resolveDb(env);
        return db ? loadDaySitemapUrls(readSession(db)) : [];
      });
    }
    if (path === SITEMAP_WEEKS_CHILD_PATH) {
      return safeSitemapResponse(async () => {
        const db = await resolveDb(env);
        return db ? loadWeekSitemapUrls(readSession(db)) : [];
      });
    }
    const shard = parseSitemapShardPath(path);
    if (shard) {
      return safeSitemapResponse(async () => {
        const db = await resolveDb(env);
        return db ? loadSitemapShardUrls(readSession(db), shard) : [];
      });
    }
    if (path === NEWS_SITEMAP_PATH) {
      return safeNewsSitemapResponse(async () => {
        const db = await resolveDb(env);
        return db ? loadNewsSitemapEntries(db) : [];
      });
    }
    // RSS 2.0. One locale gate (identical to /api/feed), one loader, bounded.
    // `/rss.xml` serves the identical document for readers that hardcode it;
    // `<atom:link rel="self">` always advertises `/feed.xml` as canonical.
    if (path === RSS_FEED_PATH || path === RSS_ALIAS_PATH) {
      const feedLocale = resolveApiRequestLocale(request);
      if (!feedLocale.ok) return feedLocale.response;
      return cachedLocaleResponse(
        request,
        ctx,
        feedLocale.locale.lang,
        RSS_CACHE_CONTROL,
        async () => handleFeedXmlRequest(request, await resolveDb(env)),
        null,
        (await edition)?.version ?? null
      );
    }
    // The Model releases feed, same gate and cache rules as /feed.xml.
    if (path === MODEL_RELEASES_RSS_PATH) {
      const feedLocale = resolveApiRequestLocale(request);
      if (!feedLocale.ok) return feedLocale.response;
      return cachedLocaleResponse(
        request,
        ctx,
        feedLocale.locale.lang,
        RSS_CACHE_CONTROL,
        async () => handleModelsXmlRequest(request, await resolveDb(env))
      );
    }
    // Atom feed of /changelog. Built from the bundled entries, no database.
    if (path === CHANGELOG_FEED_PATH) {
      const feedLocale = resolveApiRequestLocale(request);
      if (!feedLocale.ok) return feedLocale.response;
      return cachedLocaleResponse(
        request,
        ctx,
        feedLocale.locale.lang,
        CHANGELOG_FEED_CACHE_CONTROL,
        async () => {
          const { changelogFeedResponse } = await import(
            "./lib/changelog/feed"
          );
          return changelogFeedResponse();
        }
      );
    }
    // The query rides along unchanged, so the target depends on the URL alone
    // and the 301 is safe to cache for every reader.
    if (path === RSS_PRETTY_PATH) {
      const dest = new URL(request.url);
      dest.pathname = RSS_FEED_PATH;
      return Response.redirect(dest.toString(), 301);
    }
    // `/feed.json` is a thin alias of the existing JSON feed: same route
    // handler, same bounds, same document. It adds no new JSON format, so it
    // resolves here — before the document locale gate, which would answer a
    // malformed `lang` with an HTML error page instead of the API's JSON 400.
    if (path === "/feed.json") {
      const aliasLocale = resolveApiRequestLocale(request);
      if (!aliasLocale.ok) return aliasLocale.response;
      const target = new URL(request.url);
      target.pathname = "/api/feed";
      return handler.fetch(new Request(target.toString(), request));
    }

    // Locale aliases and malformed values are rejected before the SPA (or
    // route middleware) can turn them into a cacheable response. Public API
    // surfaces get the same gate at the Worker boundary; their handlers repeat
    // it for direct calls/tests. CORS preflight remains a language-neutral
    // transport exchange and is answered before locale selection.
    const isApi = path === "/api" || path.startsWith("/api/");
    const htmlRequest = isHtmlRequest(request);
    // Server functions are RPC. A submit call must reach its handler on any
    // request, so this path only gets a JSON locale rejection — never the
    // document gate's 307 or HTML error page. A path that names no real
    // function is answered here too: Start would throw an unhandled error
    // whose message echoes the requested id.
    if (isServerFnPath(path) || isServerFnBasePath(path)) {
      const verdict = await classifyServerFnPath(path);
      if (verdict === "malformed" || verdict === "unknown") {
        return apiErrorResponse(404, {
          error: "server_function_not_found",
          message: "Unknown server function.",
          message_vi: "Không tìm thấy hàm máy chủ.",
        });
      }
      const invalid = resolveServerFnLocaleRequest(request);
      if (invalid) return invalid;
    } else if (
      !isApi ||
      (isLocaleAwareApiPath(path) && request.method !== "OPTIONS")
    ) {
      const url = new URL(request.url);
      const normalized = normalizeLocaleRequest(request, {
        format:
          (isApi && path !== "/api/subscribe/preview") || !htmlRequest
            ? "json"
            : "html",
        neutralPath:
          isLanguageNeutralSsrPath(path) && !isPrivateSsrPath(path, url.search),
        redirectPath: LEGACY_PAGE_REDIRECTS[path],
        allowRedirect: isApi || htmlRequest,
      });
      if (normalized) {
        return isApi ? handlePublicCors(request, () => normalized) : normalized;
      }
    }

    // `/en/{id}` and `/vi/{id}` are static files; one that reaches the
    // Worker has none yet. The path names the language, so it goes to the
    // rendered page in that language, never through the legacy `/{cat}/{slug}`
    // 308 below, which would pick the cookie's language.
    const staticPath = parseStaticStoryPath(path);
    if (staticPath) {
      const dest = new URL(request.url);
      dest.pathname = `/${staticPath.id}`;
      return temporaryLocaleRedirect(
        request,
        withLang(dest.toString(), staticPath.lang),
        staticPath.lang
      );
    }

    const legacyDest = LEGACY_PAGE_REDIRECTS[path];
    if (legacyDest && htmlRequest) {
      const dest = new URL(request.url);
      dest.pathname = legacyDest;
      const resolution = resolveRequestLocale(request);
      if (!resolution.ok) {
        return localeErrorResponse(request, resolution, "html");
      }
      if (resolution.explicit || resolution.source !== "default") {
        return temporaryLocaleRedirect(
          request,
          withLang(dest.toString(), resolution.lang),
          resolution.lang
        );
      }
      return new Response(null, {
        status: 301,
        headers: {
          "Cache-Control": LOCALE_PRIVATE_CACHE_CONTROL,
          Location: dest.toString(),
          Vary: LOCALE_VARY,
        },
      });
    }

    const storyDest = legacyStoryRedirectPath(path);
    if (storyDest && htmlRequest) {
      const dest = new URL(request.url);
      dest.pathname = storyDest;
      const resolution = resolveRequestLocale(request);
      if (!resolution.ok) {
        return localeErrorResponse(request, resolution, "html");
      }
      // 308, not 307: the category prefix is a permanent permutation of the
      // documented `/{8-hex}` canonical, so crawlers must consolidate onto it
      // instead of re-checking the old address (issue #223). The target is
      // still written in one hop, so no chain: `legacyStoryRedirectPath`
      // returns the `/{8-hex}` form, and the locale gate above has already
      // normalized `locale=` to `lang=`.
      return permanentLocaleRedirect(
        request,
        withLang(dest.toString(), resolution.lang),
        resolution.lang
      );
    }

    // Crawlers that robots.txt bans site-wide and that fetch pages anyway get
    // a cheap 403 before any cache lookup or render (issue #1140).
    // Crawlers that fetch a robots.txt-disallowed path anyway (AI crawlers
    // on /sign-in, each with its own redirect_url) get the same 403 instead
    // of a render. Story, day and home pages are never disallowed.
    const userAgent = request.headers.get("user-agent");
    if (
      !isApi &&
      (isRobotsBlockedCrawler(userAgent) ||
        (isRobotsDisallowedPath(path) && isCrawlerUserAgent(userAgent)))
    ) {
      return new Response("Disallowed by robots.txt\n", {
        status: 403,
        headers: { "Cache-Control": "no-store", "Content-Type": "text/plain" },
      });
    }

    const renderSsr = async (target: Request) =>
      withSsrLocaleResponse(
        target,
        await withRouteIndexabilityHeaders(
          target,
          handlePublicCors(target, () =>
            handleSubscribeCors(target, async () =>
              withHomepageHeaders(
                target,
                withSsrHead(
                  target,
                  applyNotFoundHttpStatus(await handler.fetch(target)),
                  env.ASSETS
                )
              )
            )
          )
        )
      );
    // Localized pages without `?lang=` (bare `/`, `/{8-hex}`) pick the
    // language from Cookie/Accept-Language, so they stay private to clients;
    // the Worker cache still keys them by the resolved language.
    const bareLocale = bareLocalizedCacheLang(request);
    const globalCache = globalHtmlCache(env);
    // A settled story with a captured file is served from it, not rendered.
    const staticStory = await fetchStaticStory(request, env);
    const contentVersion = staticStory
      ? null
      : ((await edition)?.version ?? null);
    const html = staticStory
      ? withSsrLocaleResponse(
          request,
          await withRouteIndexabilityHeaders(request, staticStory)
        )
      : bareLocale
        ? await cachedLocaleResponse(
            request,
            ctx,
            bareLocale,
            SSR_LOCALIZED_CACHE_CONTROL,
            renderSsr,
            globalCache,
            contentVersion
          )
        : await cachedSsrResponse(
            request,
            ctx,
            renderSsr,
            globalCache,
            contentVersion
          );
    // After both caches: an inner-cache hit is stored without Vary.
    if (!markdownTwin) return html;
    return withAcceptVary(
      html,
      html.status === 200
        ? markdownAlternateLink(markdownTwin, new URL(request.url).search)
        : undefined
    );
  },
  async scheduled(_controller: ScheduledController, env: Env) {
    await tickIngest(env);
  },
  async queue(batch: MessageBatch<PushMessage>, env: Env) {
    await consumePushBatch(batch, env);
  },
};

export default {
  ...worker,
  fetch(request: Request, env: Env, ctx?: ExecutionContext) {
    return withRequestTiming(async () => {
      const edition = editionState(request, env);
      const served = withPrivateSetCookie(
        await worker.fetch(request, env, ctx, edition)
      );
      const response = edition
        ? withEditionEdgePolicy(served, await edition)
        : served;
      try {
        recordRequestUsage(env, request, response);
      } catch {
        // Telemetry must never fail a request.
      }
      return withServerTiming(withSecurityHeaders(response));
    });
  },
};

export { NewsIngestScheduler, NewsIngestWorkflow };

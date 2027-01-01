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
import { StoryAgent } from "../worker/story-agent/object";
import { handleSubscribeCors } from "../worker/subscribe/cors";
import type { Env } from "../worker/types";
import { NewsIngestWorkflow } from "../worker/workflow";
import {
  agentGuessRedirect,
  handleAgentDiscovery,
  withHomepageHeaders,
} from "./lib/agent-discovery";
import { alternatePortRedirect } from "./lib/canonical-port";
import {
  loadModelSitemapUrls,
  loadPaperSitemapUrls,
} from "./lib/catalog-sitemap";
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
import { STORY_SSR_PATH } from "./lib/edge-cache-routes";
import { edgeLangRedirect } from "./lib/edge-lang-redirect";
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
  SSR_LOCALIZED_HOUR_CACHE_CONTROL,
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
import { apiRouteNotFoundPayload } from "./lib/not-found-suggestions";
import {
  pageMarkdownResponse,
  type RenderHtml,
  renderedPageMarkdownResponse,
  renderedTwinHtmlPath,
} from "./lib/page-markdown";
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
  SITE_OG_IMAGE_HEIGHT,
  SITE_OG_IMAGE_URL,
  SITE_OG_IMAGE_WIDTH,
  SITE_URL,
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
  SITEMAP_MODELS_CHILD_PATH,
  SITEMAP_PAPERS_CHILD_PATH,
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
import { withStoryRender } from "./lib/story-render";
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

const STRINGIFIED_NULL_PATHS = new Set(["/null", "/undefined"]);

const LEGACY_PAGE_REDIRECTS: Record<string, string | undefined> = {
  "/extension": "/subscribe",
  "/chrome": "/subscribe",
  "/docs": "/mcp",
  "/docs/quickstart": "/mcp",
  "/quickstart": "/mcp",
};

/** Extra query on a legacy redirect. `/chrome` is the short share link for the Chrome tab. */
const LEGACY_PAGE_SEARCH: Record<string, Record<string, string> | undefined> = {
  "/chrome": { tab: "chrome" },
};

const LINK_PREVIEW_UA =
  /facebookexternalhit|Twitterbot|TelegramBot|Slackbot|LinkedInBot|Discordbot|WhatsApp|Iframely|embedly|Pinterest|vkShare|kakaotalk|Applebot/i;

function isLinkPreview(request: Request): boolean {
  return LINK_PREVIEW_UA.test(request.headers.get("user-agent") ?? "");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Open Graph for the short share URL. A 301 has no tags, so preview bots get this page. */
function chromeSharePreview(request: Request): Response {
  const lang =
    new URL(request.url).searchParams.get("lang") === "vi" ? "vi" : "en";
  const title = lang === "vi" ? "AI;DR cho Chrome" : "AI;DR for Chrome";
  const description =
    lang === "vi"
      ? "Bản tin AI đã xếp hạng, ngay trên tab mới của Chrome."
      : "The ranked AI digest, on your Chrome new tab.";
  const page = `${SITE_URL}/chrome`;
  const image = SITE_OG_IMAGE_URL;
  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="AI;DR">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${page}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="${SITE_OG_IMAGE_WIDTH}">
<meta property="og:image:height" content="${SITE_OG_IMAGE_HEIGHT}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${image}">
<link rel="canonical" href="${page}">
</head>
<body><p><a href="${SITE_URL}/subscribe?tab=chrome">${escapeHtml(title)}</a></p></body>
</html>`;
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

function withLegacySearch(href: string, path: string): string {
  const extra = LEGACY_PAGE_SEARCH[path];
  if (!extra) return href;
  const url = new URL(href, "https://aidr.today");
  for (const [key, value] of Object.entries(extra)) {
    url.searchParams.set(key, value);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

function atPath(request: Request, pathname: string): Request {
  const url = new URL(request.url);
  url.pathname = pathname;
  return new Request(url.toString(), request);
}

async function serveMarkdown(
  request: Request,
  path: string,
  env: Env,
  render?: RenderHtml
): Promise<Response | null> {
  if (render && renderedTwinHtmlPath(path)) {
    return renderedPageMarkdownResponse(request, render);
  }
  if (path === "/about.md" && request.method === "GET") {
    return pageMarkdownResponse(path);
  }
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

/** An /api/* path that no route serves gets JSON with the next step, never the HTML 404 page. */
async function apiNotFoundAsJson(
  request: Request,
  response: Response
): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (
    response.status !== 404 ||
    !(path === "/api" || path.startsWith("/api/"))
  ) {
    return response;
  }
  if (!(response.headers.get("Content-Type") ?? "").includes("text/html")) {
    return response;
  }
  return handlePublicCors(request, () =>
    apiErrorResponse(404, apiRouteNotFoundPayload(path))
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
    if (STRINGIFIED_NULL_PATHS.has(new URL(request.url).pathname)) {
      return new Response("Not found\n", {
        status: 404,
        headers: { "Cache-Control": "no-store", "Content-Type": "text/plain" },
      });
    }
    const guessed = agentGuessRedirect(request);
    if (guessed) return guessed;
    const publicFile = await handlePublicAsset(request, env);
    if (publicFile) return publicFile;
    const path = new URL(request.url).pathname;
    const renderHtml: RenderHtml = (htmlUrl) => {
      const headers = new Headers(request.headers);
      headers.set("Accept", "text/html");
      const htmlRequest = new Request(htmlUrl, { headers });
      return worker.fetch(
        htmlRequest,
        env,
        ctx,
        editionState(htmlRequest, env)
      );
    };
    const direct = await serveMarkdown(request, path, env, renderHtml);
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
        env,
        renderHtml
      );
      if (negotiated) return withAcceptVary(negotiated);
    }
    if (path === "/favicon.ico") {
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
    if (path === SITEMAP_PAPERS_CHILD_PATH) {
      return safeSitemapResponse(async () => {
        const db = await resolveDb(env);
        return db ? loadPaperSitemapUrls(readSession(db)) : [];
      });
    }
    if (path === SITEMAP_MODELS_CHILD_PATH) {
      return safeSitemapResponse(async () => {
        const db = await resolveDb(env);
        return db ? loadModelSitemapUrls(readSession(db)) : [];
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
    if (path === RSS_PRETTY_PATH) {
      const dest = new URL(request.url);
      dest.pathname = RSS_FEED_PATH;
      return Response.redirect(dest.toString(), 301);
    }
    if (path === "/feed.json") {
      const aliasLocale = resolveApiRequestLocale(request);
      if (!aliasLocale.ok) return aliasLocale.response;
      const target = new URL(request.url);
      target.pathname = "/api/feed";
      return handler.fetch(new Request(target.toString(), request));
    }

    const isApi = path === "/api" || path.startsWith("/api/");
    const htmlRequest = isHtmlRequest(request);
    if (path === "/chrome" && isLinkPreview(request)) {
      return chromeSharePreview(request);
    }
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
        const location = normalized.headers.get("Location");
        const redirected = location
          ? new Response(normalized.body, {
              status: normalized.status,
              headers: (() => {
                const headers = new Headers(normalized.headers);
                headers.set(
                  "Location",
                  new URL(withLegacySearch(location, path), url).toString()
                );
                return headers;
              })(),
            })
          : normalized;
        return isApi ? handlePublicCors(request, () => redirected) : redirected;
      }
    }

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
      const extra = LEGACY_PAGE_SEARCH[path];
      if (extra) {
        for (const [key, value] of Object.entries(extra)) {
          dest.searchParams.set(key, value);
        }
      }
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
      return permanentLocaleRedirect(
        request,
        withLang(dest.toString(), resolution.lang),
        resolution.lang
      );
    }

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

    const langRedirect = edgeLangRedirect(request);
    if (langRedirect) return langRedirect;

    const renderSsr = async (target: Request) => {
      const response = withSsrLocaleResponse(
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
      return STORY_SSR_PATH.test(new URL(target.url).pathname)
        ? withStoryRender(response)
        : response;
    };
    const bareLocale = bareLocalizedCacheLang(request);
    const globalCache = globalHtmlCache(env);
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
            isEditionDocumentPath(path)
              ? SSR_LOCALIZED_CACHE_CONTROL
              : SSR_LOCALIZED_HOUR_CACHE_CONTROL,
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
        await apiNotFoundAsJson(
          request,
          await worker.fetch(request, env, ctx, edition)
        )
      );
      const response = edition
        ? withEditionEdgePolicy(served, await edition)
        : served;
      try {
        recordRequestUsage(env, request, response);
      } catch {}
      return withServerTiming(withSecurityHeaders(response));
    });
  },
};

export { NewsIngestScheduler, NewsIngestWorkflow, StoryAgent };

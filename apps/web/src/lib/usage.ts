import type { Env } from "../../worker/types";
import { negotiableMarkdownPath } from "./markdown-negotiation";
import { SITE_URL } from "./site";

export type UsageSurface = "rss" | "api" | "mcp" | "llms" | "markdown";

export type ClientBucket =
  | "mcp-client"
  | "feed-reader"
  | "browser"
  | "bot"
  | "other"
  | "ios-app"
  | "ios-dev"
  | "chrome-extension"
  | "web";

export interface UsageEvent {
  surface: UsageSurface;
  route: string;
  tool?: string;
  status: number;
  client: ClientBucket;
  appVersion?: string;
  seen?: SeenMark | "";
}

export const CLIENT_HEADER = "X-AIDR-Client";
export const SEEN_HEADER = "X-AIDR-Seen";

export type SeenMark = "d" | "dm" | "n";
const SEEN_MARKS: ReadonlySet<string> = new Set(["d", "dm", "n"]);

export function parseSeenHeader(value: string | null): SeenMark | "" {
  return value !== null && SEEN_MARKS.has(value) ? (value as SeenMark) : "";
}

const APP_BUCKETS = {
  ios: "ios-app",
  extension: "chrome-extension",
} as const satisfies Record<string, ClientBucket>;

const APP_VERSION_RE =
  /^\d{1,5}(?:\.\d{1,5}){1,3}(?:-[0-9A-Za-z]{1,12})?(?:\+\d{1,6})?$/;

export interface ClientIdentity {
  client: ClientBucket;
  appVersion: string;
}

export function isDevBuild(appVersion: string): boolean {
  return /\+1$/.test(appVersion) || /-verify$/.test(appVersion);
}

export function parseClientHeader(value: string | null): ClientIdentity | null {
  const slash = value?.indexOf("/") ?? -1;
  if (!value || slash < 0) return null;
  const app = value.slice(0, slash);
  const appVersion = value.slice(slash + 1);
  if (!Object.hasOwn(APP_BUCKETS, app) || !APP_VERSION_RE.test(appVersion)) {
    return null;
  }
  const client = APP_BUCKETS[app as keyof typeof APP_BUCKETS];
  if (client === "ios-app" && isDevBuild(appVersion)) {
    return { client: "ios-dev", appVersion };
  }
  return { client, appVersion };
}

const MCP_CLIENT_RE =
  /\b(mcp|claude|cursor|windsurf|cline|continue|codex|openai|chatgpt|gemini|copilot|vscode|zed|goose)\b/i;
const FEED_READER_RE =
  /feedly|inoreader|newsblur|feedbin|miniflux|netnewswire|reeder|feedparser|tiny ?tiny ?rss|freshrss|rss|atom|syndication|flipboard|feedreader|thunderbird/i;
const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|preview|fetcher/i;
const BROWSER_RE = /^(mozilla|opera)\//i;

export function clientBucket(userAgent: string | null): ClientBucket {
  const ua = userAgent ?? "";
  if (MCP_CLIENT_RE.test(ua)) return "mcp-client";
  if (FEED_READER_RE.test(ua)) return "feed-reader";
  if (BOT_RE.test(ua)) return "bot";
  if (BROWSER_RE.test(ua)) return "browser";
  return "other";
}

export function classifyClient(headers: Headers): ClientIdentity {
  const app = parseClientHeader(headers.get(CLIENT_HEADER));
  if (app) return app;
  if (headers.get("Origin")?.startsWith("chrome-extension://")) {
    return { client: "chrome-extension", appVersion: "" };
  }
  if (
    headers.get("Sec-Fetch-Site") === "same-origin" ||
    headers.get("Origin") === SITE_URL
  ) {
    return { client: "web", appVersion: "" };
  }
  return { client: clientBucket(headers.get("User-Agent")), appVersion: "" };
}

const FEED_PATHS = new Set(["/feed.xml", "/rss.xml", "/feed.json"]);
const LLMS_PATHS = new Set(["/llms.txt", "/llms-full.txt"]);
const API_ROUTES = new Set([
  "/api/public",
  "/api/feed",
  "/api/feed.freshness",
  "/api/story/:id",
  "/api/week/:week",
  "/api/thumb/:id",
  "/api/calendar",
]);
/** Screens the iPhone app can open before the feed. A release build sends its
 *  once-a-day mark on whichever call goes first, so these count that person
 *  without recording the later requests. */
const IOS_OPEN_ROUTES = new Set([
  "/api/models",
  "/api/models/pareto",
  "/api/papers",
  "/api/me/prefs",
  "/api/report",
  "/api/contribute",
  "/api/tag-logos",
]);
const MARKDOWN_ROUTES = new Set([
  "/api/story/:id.md",
  "/:id.md",
  "/date/:date.md",
  "/week/:week.md",
  "/index.md",
  "/index.html.md",
]);

export function templateRoute(pathname: string): string {
  return pathname
    .replace(/\/[0-9a-f]{8,64}(?=\.md$|\/|$)/gi, "/:id")
    .replace(/\/\d{4}-\d{2}-\d{2}(?=\.md$|\/|$)/g, "/:date")
    .replace(/\/\d{4}-W\d{2}(?=\.md$|\/|$)/g, "/:week");
}

export function classifyRequest(
  pathname: string
): Pick<UsageEvent, "surface" | "route"> | null {
  if (FEED_PATHS.has(pathname)) return { surface: "rss", route: pathname };
  if (LLMS_PATHS.has(pathname)) return { surface: "llms", route: pathname };
  const route = templateRoute(pathname);
  if (MARKDOWN_ROUTES.has(route)) return { surface: "markdown", route };
  if (API_ROUTES.has(route)) return { surface: "api", route };
  return null;
}

function iosOpenRoute(pathname: string): string | null {
  if (pathname.startsWith("/api/paper-thumb/")) return "/api/paper-thumb/:id";
  const route = templateRoute(pathname);
  return IOS_OPEN_ROUTES.has(route) ? route : null;
}

export function recordUsage(
  env: Pick<Env, "USAGE"> | undefined,
  event: UsageEvent
): void {
  try {
    env?.USAGE?.writeDataPoint({
      blobs: [
        event.surface,
        event.route,
        event.tool ?? "",
        event.client,
        event.appVersion ?? "",
        event.seen ?? "",
      ],
      doubles: [1, event.status],
      indexes: [event.surface],
    });
  } catch {}
}

export function recordRequestUsage(
  env: Pick<Env, "USAGE"> | undefined,
  request: Request,
  response: Response
): void {
  if (!env?.USAGE) return;
  const pathname = new URL(request.url).pathname;
  const identity = classifyClient(request.headers);
  const seen =
    identity.client === "ios-app"
      ? parseSeenHeader(request.headers.get(SEEN_HEADER))
      : "";
  const negotiated = response.headers
    .get("Content-Type")
    ?.startsWith("text/markdown");
  const opened =
    seen !== "" && (response.ok || response.status === 304)
      ? iosOpenRoute(pathname)
      : null;
  const hit =
    classifyRequest(pathname) ??
    (negotiated && negotiableMarkdownPath(pathname)
      ? { surface: "markdown" as const, route: templateRoute(pathname) }
      : opened
        ? { surface: "api" as const, route: opened }
        : null);
  if (!hit) return;
  recordUsage(env, {
    ...hit,
    status: response.status,
    ...identity,
    seen,
  });
}

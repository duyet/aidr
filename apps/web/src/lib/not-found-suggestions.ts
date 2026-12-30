import { SITE_URL } from "./site";
import type { Lang } from "./types";

export interface PageSuggestion {
  path: string;
  en: string;
  vi: string;
}

/** Real public pages and agent entry points, in the order a reader needs them. */
export const KNOWN_PAGES: readonly PageSuggestion[] = [
  {
    path: "/",
    en: "Today's ranked AI news",
    vi: "Tin AI hôm nay, đã xếp hạng",
  },
  {
    path: "/llms.txt",
    en: "Guide for AI agents",
    vi: "Hướng dẫn cho AI agent",
  },
  {
    path: "/mcp",
    en: "MCP setup, no API key",
    vi: "Cài MCP, không cần API key",
  },
  {
    path: "/openapi.json",
    en: "HTTP API contract (OpenAPI)",
    vi: "Mô tả HTTP API (OpenAPI)",
  },
  {
    path: "/api/public",
    en: "Ranked stories as JSON",
    vi: "Các tin đã xếp hạng dạng JSON",
  },
  { path: "/weeks", en: "Weekly editions", vi: "Bản tin theo tuần" },
  { path: "/calendar", en: "Every past day", vi: "Các ngày đã qua" },
  { path: "/models", en: "AI model rankings", vi: "Xếp hạng mô hình AI" },
  { path: "/papers", en: "Papers of the day", vi: "Bài báo trong ngày" },
  {
    path: "/about",
    en: "What AI;DR is (free to read)",
    vi: "Giới thiệu AI;DR, miễn phí",
  },
  {
    path: "/subscribe",
    en: "Email, Telegram, RSS",
    vi: "Email, Telegram, RSS",
  },
  { path: "/feed.xml", en: "RSS feed", vi: "Nguồn RSS" },
  {
    path: "/contribute",
    en: "Send a story or a fix",
    vi: "Gửi tin hoặc sửa lỗi",
  },
  { path: "/release", en: "Release notes", vi: "Ghi chú phát hành" },
  { path: "/changelog", en: "Changelog", vi: "Nhật ký thay đổi" },
  { path: "/ios", en: "iPhone app", vi: "Ứng dụng iPhone" },
  { path: "/privacy", en: "Privacy", vi: "Quyền riêng tư" },
  { path: "/terms", en: "Terms", vi: "Điều khoản" },
];

interface Guess {
  words: readonly string[];
  paths: readonly string[];
  en: string;
  vi: string;
}

/** URLs agents guess from other products, mapped to what they were after. */
const GUESSES: readonly Guess[] = [
  {
    words: ["pricing", "price", "prices", "plans", "plan", "billing", "free"],
    paths: ["/about", "/subscribe", "/llms.txt"],
    en: "AI;DR has no paid plans. Reading is free, with no account and no API key.",
    vi: "AI;DR không có gói trả phí. Đọc tin miễn phí, không cần tài khoản hay API key.",
  },
  {
    words: [
      "docs",
      "doc",
      "documentation",
      "api",
      "quickstart",
      "developers",
      "developer",
      "reference",
      "getting-started",
      "sdk",
      "agents",
    ],
    paths: ["/llms.txt", "/mcp", "/openapi.json", "/api/public"],
    en: "The agent and API docs are /llms.txt, the MCP page /mcp and the OpenAPI contract /openapi.json.",
    vi: "Tài liệu cho agent và API là /llms.txt, trang MCP /mcp và mô tả OpenAPI /openapi.json.",
  },
  {
    words: ["archive", "archives", "history", "days", "day", "date"],
    paths: ["/calendar", "/weeks"],
    en: "Past editions are listed by day on /calendar and by week on /weeks.",
    vi: "Bản tin cũ được liệt kê theo ngày ở /calendar và theo tuần ở /weeks.",
  },
  {
    words: ["rss", "atom", "feed", "feeds", "newsletter", "email"],
    paths: ["/feed.xml", "/subscribe"],
    en: "The RSS feed is /feed.xml; email and Telegram are on /subscribe.",
    vi: "Nguồn RSS ở /feed.xml; email và Telegram ở /subscribe.",
  },
];

function words(path: string): string[] {
  return path
    .toLowerCase()
    .replace(/\.(md|html?|json|txt)$/, "")
    .split(/[^a-z0-9-]+/)
    .filter(Boolean);
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = row[j] ?? 0;
      row[j] = Math.min(
        next + 1,
        (row[j - 1] ?? 0) + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      prev = next;
    }
  }
  return row[b.length] ?? 0;
}

function closeness(requested: string[], page: PageSuggestion): number {
  const target = words(page.path);
  if (target.length === 0) return requested.length === 0 ? 0 : 3;
  let best = Number.POSITIVE_INFINITY;
  for (const want of requested) {
    for (const have of target) {
      if (have.startsWith(want) || want.startsWith(have))
        best = Math.min(best, 0);
      best = Math.min(best, editDistance(want, have));
    }
  }
  return best;
}

export interface NotFoundHelp {
  /** One sentence on what the reader probably wanted, when it is clear. */
  likely: string | null;
  /** The one page a typo clearly meant, for a "Did you mean" link. */
  meant: PageSuggestion | null;
  /** Up to `limit` real pages, closest first. */
  pages: PageSuggestion[];
}

/** A word this close to a page's own word counts as a typo of it. */
const TYPO_DISTANCE = 2;

/** Shown when nothing is close: what it is, how to get it, the agent guide. */
const FALLBACK_PATHS = ["/about", "/subscribe", "/llms.txt"];

function pagesAt(paths: readonly string[]): PageSuggestion[] {
  return paths.flatMap((want) =>
    KNOWN_PAGES.filter((page) => page.path === want)
  );
}

/**
 * The likely target and the closest real pages for a path that does not
 * exist. The home page is left out: the 404 page already links it.
 */
export function notFoundHelp(
  path: string,
  lang: Lang,
  limit = 6
): NotFoundHelp {
  const requested = words(path);
  const guess = GUESSES.find((g) =>
    requested.some((word) => g.words.includes(word))
  );
  const first = pagesAt(guess?.paths ?? []);
  const scored = KNOWN_PAGES.filter(
    (page) => page.path !== "/" && !first.includes(page)
  )
    .map((page, index) => ({ page, index, score: closeness(requested, page) }))
    .filter(({ score }) => score <= TYPO_DISTANCE)
    .sort((a, b) => a.score - b.score || a.index - b.index);
  const [best, runnerUp] = scored;
  const meant =
    !guess && best && (!runnerUp || best.score < runnerUp.score)
      ? best.page
      : null;
  const pages: PageSuggestion[] = [];
  for (const page of [
    ...first,
    ...scored.map(({ page }) => page),
    ...pagesAt(FALLBACK_PATHS),
  ]) {
    if (!pages.includes(page)) pages.push(page);
  }
  return {
    likely: guess ? guess[lang] : null,
    meant,
    pages: pages.slice(0, limit),
  };
}

export function absolutePageUrl(path: string): string {
  return `${SITE_URL}${path}`;
}

/** The next step for a story id that matched nothing. Stories are all public. */
export const STORY_NOT_FOUND_NEXT =
  "Story ids are 8 or more lowercase hex characters. List current ids with GET /api/public?lang=en, or search titles with GET /api/feed?q=<words>&lang=en (MCP: search_news).";

/** The body for an /api/* path that no route serves. */
export function apiRouteNotFoundPayload(path: string) {
  return {
    error: "route_not_found",
    message: `No API route at ${path}.`,
    message_vi: `Không có API ở ${path}.`,
    next: "Read GET /openapi.json for every route, or start with GET /api/public?lang=en (ranked stories, no API key). MCP: POST /api/mcp.",
    see: [
      absolutePageUrl("/openapi.json"),
      absolutePageUrl("/api/public?lang=en"),
      absolutePageUrl("/llms.txt"),
    ],
  };
}

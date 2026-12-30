import { registrySourceIds } from "../../worker/sources/catalog.js";
import { ABOUT_FAQ } from "./about-faq";
import { agentFactsMarkdown } from "./agent-facts";
import {
  firstHeading,
  htmlToMarkdown,
  MARKDOWN_MAX_BYTES,
  truncateMarkdown,
  utf8Bytes,
  withoutFirstHeading,
} from "./html-to-markdown";
import { LEGACY_LOCALE_QUERY_PARAM, LOCALE_QUERY_PARAM } from "./lang";
import { resolveRequestLocale } from "./locale-response";
import { isLanguageNeutralSsrPath } from "./locale-routing";
import { absoluteSiteUrl } from "./locale-url";
import { SITE_NAME, SITE_URL } from "./site";
import type { Lang } from "./types";

/** Hand-made twin: about.md carries the FAQ and is not rendered from HTML. */
const ABOUT_MD = "/about.md";

/** Every page twin llms.txt lists. `/release/vX.Y.Z.md` is not listed. */
export const PAGE_MARKDOWN_PATHS = [
  ABOUT_MD,
  "/subscribe.md",
  "/data.md",
  "/brand.md",
  "/release.md",
  "/privacy.md",
  "/terms.md",
  "/mcp.md",
  "/contribute.md",
  "/calendar.md",
  "/changelog.md",
  "/ios.md",
  "/models.md",
  "/papers.md",
  "/weeks.md",
] as const;

export type PageMarkdownPath = (typeof PAGE_MARKDOWN_PATHS)[number];

const RELEASE_TWIN_RE = /^\/release\/v\d+\.\d+\.\d+\.md$/;

/** The changelog is English-only by owner decision. */
const ENGLISH_ONLY_PATHS = new Set(["/changelog"]);

export function ingestSourceCount(): number {
  return registrySourceIds().length;
}

export function rankedEditionLine(): string {
  return `AI news ranked and summary from ${ingestSourceCount()} sources. ${SITE_NAME} is a machine that reads the day's AI news and publishes one ranked edition.`;
}

function aboutFaqMarkdown(): string {
  return ABOUT_FAQ.map(
    ({ title, entries }) =>
      `## ${title}\n\n${entries
        .map(({ question, answer }) => `### ${question}\n\n${answer}\n\n`)
        .join("")}`
  ).join("");
}

function footer(htmlUrl: string): string {
  return `- [HTML](${htmlUrl})\n- [llms.txt](${SITE_URL}/llms.txt)\n`;
}

/** The hand-made about twin. Every other twin is rendered from its page. */
export function pageMarkdown(path: string): string | null {
  if (path !== ABOUT_MD) return null;
  return `# About

${rankedEditionLine()}

What the site is, who it is for, and how an edition is produced.

${aboutFaqMarkdown()}${footer(`${SITE_URL}/about`)}`;
}

export function isPageMarkdownPath(path: string): path is PageMarkdownPath {
  return (PAGE_MARKDOWN_PATHS as readonly string[]).includes(path);
}

/** `/mcp.md` -> `/mcp`, `/release/v0.1.23.md` -> `/release/v0.1.23`. */
export function renderedTwinHtmlPath(path: string): string | null {
  if (path === ABOUT_MD) return null;
  if (isPageMarkdownPath(path) || RELEASE_TWIN_RE.test(path)) {
    return path.slice(0, -3);
  }
  return null;
}

export function pageMarkdownResponse(path: string): Response | null {
  const body = pageMarkdown(path);
  if (!body) return null;
  const htmlPath = path.slice(0, -3);
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control": "public, max-age=3600",
      link: `<${canonicalHtmlUrl(htmlPath, "en")}>; rel="canonical"`,
    },
  });
}

function canonicalHtmlUrl(htmlPath: string, lang: Lang): string {
  return isLanguageNeutralSsrPath(htmlPath)
    ? `${SITE_URL}${htmlPath}`
    : absoluteSiteUrl(htmlPath, lang);
}

/** Renders the HTML page at `htmlUrl` through the worker itself. */
export type RenderHtml = (htmlUrl: string) => Promise<Response>;

function fallbackTitle(html: string): string | null {
  const match = /<title>([^<]*)<\/title>/i.exec(html);
  const title = match?.[1]?.replace(/\s*\|\s*AI;DR\s*$/, "").trim();
  return title || null;
}

function twinUnavailable(
  htmlPath: string,
  lang: Lang,
  method: string
): Response {
  const canonical = canonicalHtmlUrl(htmlPath, lang);
  const body = `# ${SITE_NAME}\n\nThis page could not be rendered right now. Try again in a minute, or read the [HTML page](${canonical}).\n\n${footer(canonical)}`;
  return new Response(method === "HEAD" ? null : body, {
    status: 503,
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control": "no-store",
      "retry-after": "60",
      link: `<${canonical}>; rel="canonical"`,
    },
  });
}

/**
 * The Markdown twin of a page: its title, the shared key facts, the page body
 * converted from its own HTML, and the usual footer. Returns null when the
 * path has no twin or the page is missing; a page that fails to render gives
 * a short Markdown 503 so agents retry instead of treating the twin as gone.
 */
export async function renderedPageMarkdownResponse(
  request: Request,
  render: RenderHtml
): Promise<Response | null> {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;
  const url = new URL(request.url);
  const htmlPath = renderedTwinHtmlPath(url.pathname);
  if (!htmlPath) return null;

  const resolution = resolveRequestLocale(request);
  if (!resolution.ok) return null;
  const lang: Lang = ENGLISH_ONLY_PATHS.has(htmlPath) ? "en" : resolution.lang;
  const neutral = isLanguageNeutralSsrPath(htmlPath);

  const target = new URL(`${SITE_URL}${htmlPath}`);
  if (!neutral) target.searchParams.set(LOCALE_QUERY_PARAM, lang);
  target.searchParams.delete(LEGACY_LOCALE_QUERY_PARAM);
  const page = await render(target.toString());
  if (page.status >= 500) return twinUnavailable(htmlPath, lang, method);
  if (page.status !== 200) return null;
  const html = await page.text();

  const converted = htmlToMarkdown(html, { baseUrl: target.toString() });
  const title = firstHeading(converted) ?? fallbackTitle(html) ?? SITE_NAME;
  const canonical = canonicalHtmlUrl(htmlPath, lang);
  const top = `# ${title}\n\n${agentFactsMarkdown(lang)}\n\n`;
  const bottom = `\n\n${footer(canonical)}`;
  const notice = `_This page is longer than ${MARKDOWN_MAX_BYTES / 1000} KB, so the Markdown stops here. Read the rest on the [HTML page](${canonical})._`;
  const budget = MARKDOWN_MAX_BYTES - utf8Bytes(top) - utf8Bytes(bottom);
  const body = truncateMarkdown(withoutFirstHeading(converted), budget, notice);

  const stable =
    neutral || resolution.explicit || resolution.source === "default";
  const headers: Record<string, string> = {
    "content-type": "text/markdown; charset=utf-8",
    "cache-control": stable ? "public, max-age=3600" : "private, max-age=3600",
    link: `<${canonical}>; rel="canonical"`,
  };
  if (!stable) headers.vary = "Accept-Language, Cookie";
  return new Response(method === "HEAD" ? null : `${top}${body}${bottom}`, {
    status: 200,
    headers,
  });
}

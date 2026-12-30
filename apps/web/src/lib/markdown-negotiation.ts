import { HOME_MARKDOWN_PATH } from "./home-markdown";
import { langFromQuery } from "./lang";
import { absoluteSiteUrl } from "./locale-url";
import { SITE_URL } from "./site";

const STORY_PAGE_RE = /^\/([0-9a-f]{8,64})$/;
const STORY_MARKDOWN_ALIAS_RE = /^\/([0-9a-f]{8,64})\.md$/;
const DAY_PAGE_RE = /^\/date\/(\d{4}-\d{2}-\d{2})$/;
const WEEK_PAGE_RE = /^\/week\/(\d{4}-W\d{2})$/;

const RELEASE_PAGE_RE = /^\/release\/(v\d+\.\d+\.\d+)$/;

/** Pages whose Markdown twin is the page itself with `.md` added. */
const PAGE_TWIN_PATHS = new Set([
  "/about",
  "/subscribe",
  "/data",
  "/brand",
  "/release",
  "/privacy",
  "/terms",
  "/mcp",
  "/contribute",
  "/calendar",
  "/changelog",
  "/ios",
  "/models",
  "/papers",
  "/weeks",
]);

export function negotiableMarkdownPath(pathname: string): string | null {
  if (pathname === "/") return HOME_MARKDOWN_PATH;
  const story = STORY_PAGE_RE.exec(pathname);
  if (story) return `/api/story/${story[1]}.md`;
  const day = DAY_PAGE_RE.exec(pathname);
  if (day) return `/date/${day[1]}.md`;
  const week = WEEK_PAGE_RE.exec(pathname);
  if (week) return `/week/${week[1]}.md`;
  if (PAGE_TWIN_PATHS.has(pathname)) return `${pathname}.md`;
  const release = RELEASE_PAGE_RE.exec(pathname);
  if (release) return `/release/${release[1]}.md`;
  return null;
}

export function storyMarkdownAliasPath(pathname: string): string | null {
  const story = STORY_MARKDOWN_ALIAS_RE.exec(pathname);
  return story ? `/api/story/${story[1]}.md` : null;
}

interface MediaRange {
  type: string;
  q: number;
}

function parseAccept(accept: string): MediaRange[] {
  return accept.split(",").flatMap((part) => {
    const [type, ...params] = part.split(";").map((s) => s.trim());
    if (!type) return [];
    let q = 1;
    for (const param of params) {
      const match = /^q=(.*)$/i.exec(param);
      if (match) {
        const value = /^[0-9.]+$/.test(match[1] ?? "")
          ? Number(match[1])
          : Number.NaN;
        q = Number.isFinite(value) ? value : 0;
      }
    }
    return [{ type: type.toLowerCase(), q }];
  });
}

function qualityOf(ranges: MediaRange[], type: string): number {
  const major = `${type.split("/")[0]}/*`;
  for (const candidate of [type, major, "*/*"]) {
    const hits = ranges.filter((range) => range.type === candidate);
    if (hits.length > 0) return Math.max(...hits.map((range) => range.q));
  }
  return 0;
}

export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const ranges = parseAccept(accept);
  const markdown = ranges.filter((range) => range.type === "text/markdown");
  if (markdown.length === 0) return false;
  const q = Math.max(...markdown.map((range) => range.q));
  return q > 0 && q >= qualityOf(ranges, "text/html");
}

export function withAcceptVary(response: Response, link?: string): Response {
  const out = new Response(response.body, response);
  const vary = out.headers.get("vary");
  const names = (vary ?? "").split(",").map((v) => v.trim().toLowerCase());
  if (!names.includes("accept")) {
    out.headers.set("Vary", vary ? `${vary}, Accept` : "Accept");
  }
  if (link) out.headers.append("Link", link);
  return out;
}

export function markdownAlternateLink(
  twinPath: string,
  search: string
): string {
  const lang = langFromQuery(search);
  const href = lang
    ? absoluteSiteUrl(twinPath, lang)
    : `${SITE_URL}${twinPath}`;
  return `<${href}>; rel="alternate"; type="text/markdown"`;
}

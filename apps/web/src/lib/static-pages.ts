/**
 * Settled story pages served as Workers Static Assets
 * (plans/static-pages-2026-12.md). A request for a static file runs no
 * Worker. Static matching reads the path only, never the query, so the
 * language is in the path: `/en/{id}` and `/vi/{id}`, one file each.
 *
 * Files are captured once from the live site after the story settles, then
 * carried byte for byte by every later deploy (`scripts/static-pages.ts`).
 * The manifest names the `/assets/*` chunks each page loads, so the deploy
 * keeps them (`planAssetCarry` pins).
 */
import { STORY_SETTLED_AGE_S } from "./edge-cache-window";
import { SITE_URL } from "./site";
import type { Lang } from "./types";

const LANGS: readonly Lang[] = ["en", "vi"];
const ID = "[0-9a-f]{8}";
const STATIC_STORY_PATH = new RegExp(`^/(en|vi)/(${ID})$`);
const STORY_PATH = new RegExp(`^/(${ID})$`);
const ASSET_REF = /^assets\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** Published at the site root by the assets binding, not by the Worker. */
export const STATIC_MANIFEST_PATH = "static-pages.json";

export interface StaticStory {
  /** The story's 8-hex canonical prefix. */
  id: string;
  lang: Lang;
}

function isLang(value: string | null): value is Lang {
  return value !== null && (LANGS as readonly string[]).includes(value);
}

/** `/en/abcdef12`: the URL a static story file is served at. */
export function staticStoryPath({ id, lang }: StaticStory): string {
  return `/${lang}/${id}`;
}

/** `en/abcdef12.html` under `dist/client`; `html_handling` serves it at `staticStoryPath`. */
export function staticStoryFile(story: StaticStory): string {
  return `${staticStoryPath(story).slice(1)}.html`;
}

export function parseStaticStoryPath(pathname: string): StaticStory | null {
  const match = STATIC_STORY_PATH.exec(pathname);
  return match ? { lang: match[1] as Lang, id: match[2] } : null;
}

/**
 * The static file a story request can be answered with: `/{8-hex}` with
 * exactly one valid `lang`. Bare `/{8-hex}` picks its language from the
 * cookie and stays a render.
 */
export function staticStoryForRequest(url: URL): StaticStory | null {
  const match = STORY_PATH.exec(url.pathname);
  const langs = url.searchParams.getAll("lang");
  if (!match || langs.length !== 1 || !isLang(langs[0])) return null;
  return { id: match[1], lang: langs[0] };
}

/**
 * R2 marker that takes a story's static file out of service until the next
 * deploy drops it. `purgeStoryHtml` writes it on every editorial change
 * (reject, restore, re-rate, unmerge), so a takedown never waits for a deploy.
 */
export function staticOffKey(id: string): string {
  return `static-off/${id.slice(0, 8)}`;
}

interface StaticStoryEnv {
  ASSETS?: Fetcher;
  OG_CACHE?: R2Bucket;
}

/**
 * The story's static file through the assets binding, or null when there is
 * none or an editor changed the story since it was captured. The caller then
 * renders as before. With `not_found_handling` and no `index.html` in the
 * build, a missing file is a 404 here (checked in local workerd), never an
 * SPA shell.
 */
export async function fetchStaticStory(
  request: Request,
  env: StaticStoryEnv | undefined
): Promise<Response | null> {
  const assets = env?.ASSETS;
  if (!assets || (request.method !== "GET" && request.method !== "HEAD")) {
    return null;
  }
  const url = new URL(request.url);
  const story = staticStoryForRequest(url);
  if (!story) return null;
  const [file, off] = await Promise.all([
    assets.fetch(
      new Request(`${url.origin}${staticStoryPath(story)}`, {
        method: request.method,
      })
    ),
    env.OG_CACHE?.head(staticOffKey(story.id)).catch(() => null) ?? null,
  ]);
  if (file.status !== 200 || off) {
    await file.body?.cancel();
    return null;
  }
  return new Response(file.body, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Language": story.lang,
      "X-AIDR-Cache": "STATIC",
    },
  });
}

/**
 * The zone inserts three things into HTML at the edge, into a Worker response
 * and again into a Workers Static Assets file (none are in the app):
 *
 * - the WebMCP bridge script, right after `<html>`;
 * - the Google tag gateway, right after `<head>`: an inline script that names
 *   the tag, `<script async src="/hello/">`, an inline `gtag` script, and the
 *   newline and tabs after each;
 * - the Web Analytics beacon, followed by a newline, before `</body>`.
 *
 * A captured page drops all of it, byte for byte. A script tag stripped alone
 * would leave its inline siblings and its newline in the file, and the zone
 * would insert a whole set again on every serve, so a carried page's bytes
 * would never equal its manifest sha256.
 */
const EDGE_INSERTION = new RegExp(
  [
    // The gateway as the zone writes it, then a bare `/hello/` script.
    String.raw`<script>\(function\(w,i,g\)\{[^<]*\}\)\s*\(window,'[^']*','google_tags_first_party'\);<\/script><script async src="\/hello\/"><\/script>\n\t\t\t<script>[^<]*<\/script>\n\t\t\t`,
    String.raw`<script async src="\/hello\/"><\/script>`,
    String.raw`<script\b[^>]*\bsrc="(?:https:\/\/aidr\.today)?\/\.webmcp\/[^"]*"[^>]*><\/script>`,
    String.raw`<script\b[^>]*\bsrc="https:\/\/static\.cloudflareinsights\.com\/[^"]*"[^>]*><\/script>\n?`,
  ].join("|"),
  "g"
);

export function stripEdgeInsertions(html: string): string {
  return html.replace(EDGE_INSERTION, "");
}

const EDGE_FRAGMENTS = [
  "google_tags_first_party",
  'src="/hello/"',
  "/.webmcp/",
  "static.cloudflareinsights.com",
];

/**
 * The first piece of an edge insertion still in `html`, or null. A page that
 * keeps one loads that loader twice once the zone inserts it again on serve,
 * and a changed insertion format shows up here instead of as a carry that
 * never matches.
 */
export function edgeResidue(html: string): string | null {
  return EDGE_FRAGMENTS.find((fragment) => html.includes(fragment)) ?? null;
}

export interface CapturedPage {
  status: number;
  contentLanguage: string | null;
  html: string;
}

/**
 * Why a captured page must not become `story`'s static file, or null. The
 * language check is what keeps English and Vietnamese apart: a file is
 * written only when the response, the document and the canonical all name
 * the path's language.
 */
export function captureProblem(
  story: StaticStory,
  page: CapturedPage
): string | null {
  if (page.status !== 200) return `HTTP ${page.status}`;
  if (page.contentLanguage !== story.lang) {
    return `Content-Language ${page.contentLanguage ?? "(none)"} is not ${story.lang}`;
  }
  if (!new RegExp(`<html\\b[^>]*\\blang="${story.lang}"`).test(page.html)) {
    return `<html lang> is not ${story.lang}`;
  }
  const canonical = `<link rel="canonical" href="${SITE_URL}/${story.id}?lang=${story.lang}"/>`;
  if (!page.html.includes(canonical)) return "canonical does not match";
  const residue = edgeResidue(page.html);
  if (residue) return `edge insertion left in the page (${residue})`;
  return null;
}

/**
 * Why a live page must not be carried into the next deploy, or null. The
 * sha256 is the check that keeps a stale or wrong-language file out; the
 * residue check also drops a file captured before the strip removed a whole
 * insertion, which would run that loader twice.
 */
export async function carryProblem(
  entry: StaticPageEntry,
  served: { status: number; html: string }
): Promise<string | null> {
  if (served.status !== 200) return `HTTP ${served.status}`;
  const residue = edgeResidue(served.html);
  if (residue) return `edge insertion left in the page (${residue})`;
  if ((await sha256Hex(served.html)) !== entry.sha256) return "sha256 differs";
  return null;
}

export interface SitemapStory extends StaticStory {
  /** `YYYY-MM-DD`, the sitemap's day of the story's newest change. */
  lastmod: string;
}

const SITEMAP_STORY = new RegExp(
  `<loc>${SITE_URL.replace(/[.]/g, "\\.")}/(${ID})\\?lang=(en|vi)</loc>\\s*<lastmod>(\\d{4}-\\d{2}-\\d{2})</lastmod>`,
  "g"
);

/** Story URLs of one sitemap shard (`/sitemaps/sitemap-YYYY-MM[-n].xml`). */
export function parseSitemapStories(xml: string): SitemapStory[] {
  return [...xml.matchAll(SITEMAP_STORY)].map((m) => ({
    id: m[1],
    lang: m[2] as Lang,
    lastmod: m[3],
  }));
}

const DAY_MS = 86_400_000;

/**
 * True when the story's newest change is past the settle age. `lastmod` is a
 * UTC day, so the age runs from the end of that day.
 */
export function isSettled(lastmod: string, nowMs: number): boolean {
  const dayStart = Date.parse(`${lastmod}T00:00:00Z`);
  return (
    Number.isFinite(dayStart) &&
    dayStart + DAY_MS + STORY_SETTLED_AGE_S * 1000 <= nowMs
  );
}

export interface StaticPageEntry extends SitemapStory {
  /** Hex sha256 of the file's bytes. */
  sha256: string;
  /** Build files the page loads (`assets/index-abc.js`). */
  assets: string[];
}

export interface StaticManifest {
  version: 1;
  pages: StaticPageEntry[];
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}

/**
 * Parse the live manifest. Its ids and asset paths become write paths, so
 * anything off-shape is rejected rather than skipped.
 */
export function parseStaticManifest(raw: unknown): StaticManifest {
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.pages)) {
    throw new Error("static manifest must be { version: 1, pages: [...] }");
  }
  const pages = raw.pages.map((page, i): StaticPageEntry => {
    if (
      !isRecord(page) ||
      typeof page.id !== "string" ||
      !new RegExp(`^${ID}$`).test(page.id) ||
      typeof page.lang !== "string" ||
      !isLang(page.lang) ||
      typeof page.lastmod !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(page.lastmod) ||
      typeof page.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(page.sha256) ||
      !Array.isArray(page.assets) ||
      !page.assets.every((a) => typeof a === "string" && ASSET_REF.test(a))
    ) {
      throw new Error(`static manifest page ${i} is malformed`);
    }
    return {
      id: page.id,
      lang: page.lang,
      lastmod: page.lastmod,
      sha256: page.sha256,
      assets: page.assets as string[],
    };
  });
  return { version: 1, pages };
}

const key = (s: StaticStory) => `${s.lang}/${s.id}`;

export interface StaticPlan {
  /** Live pages to carry unchanged. */
  keep: StaticPageEntry[];
  /** Settled stories to capture this run, newest change first. */
  capture: SitemapStory[];
  /** Live pages whose story left the sitemap or changed since capture. */
  dropped: number;
  /** Why every live page was kept as is, when the sitemap was not trusted. */
  held?: string;
}

/**
 * Most live pages a run may drop. A D1 error makes a sitemap shard answer 200
 * with fewer URLs (fail-closed), which would read as a mass takedown; above
 * this share the run keeps the live set instead. Takedowns between deploys
 * are covered by `staticOffKey`.
 */
export const MAX_DROP_SHARE = 0.05;
const MIN_DROP_ALLOWANCE = 20;

/**
 * Which pages the next deploy ships. A live page is kept while the sitemap
 * lists its story with the same `lastmod`; a moved `lastmod` (correction,
 * translation review) or a missing story (rejected, merged) drops it, and the
 * Worker renders it again until it settles and is captured anew.
 */
export function planStaticPages(options: {
  live: readonly StaticPageEntry[];
  /** null: the sitemap could not be read. */
  sitemap: readonly SitemapStory[] | null;
  nowMs: number;
  maxCaptures: number;
  maxPages: number;
}): StaticPlan {
  const hold = (held: string): StaticPlan => ({
    keep: [...options.live],
    capture: [],
    dropped: 0,
    held,
  });
  if (!options.sitemap) return hold("sitemap unreadable");
  const listed = new Map(options.sitemap.map((s) => [key(s), s]));
  const keep = options.live.filter(
    (page) => listed.get(key(page))?.lastmod === page.lastmod
  );
  const dropped = options.live.length - keep.length;
  if (
    dropped > Math.max(MIN_DROP_ALLOWANCE, options.live.length * MAX_DROP_SHARE)
  ) {
    return hold(
      `sitemap would drop ${dropped} of ${options.live.length} pages`
    );
  }
  const kept = new Set(keep.map(key));
  const room = Math.max(
    0,
    Math.min(options.maxCaptures, options.maxPages - keep.length)
  );
  const capture = options.sitemap
    .filter((s) => !kept.has(key(s)) && isSettled(s.lastmod, options.nowMs))
    .sort((a, b) =>
      a.lastmod === b.lastmod
        ? key(a).localeCompare(key(b))
        : b.lastmod.localeCompare(a.lastmod)
    )
    .slice(0, room);
  return { keep, capture, dropped };
}

/**
 * Split pages by whether every chunk they load is in the deploy. A page whose
 * pinned chunk the asset carry could not fetch would load without its CSS or
 * JS, so it does not ship; the Worker renders it instead.
 */
export function pagesWithAssets(
  pages: readonly StaticPageEntry[],
  present: (asset: string) => boolean
): { ship: StaticPageEntry[]; missing: StaticPageEntry[] } {
  const ship: StaticPageEntry[] = [];
  const missing: StaticPageEntry[] = [];
  for (const page of pages) {
    (page.assets.every(present) ? ship : missing).push(page);
  }
  return { ship, missing };
}

/** Every build file a shipped static page loads: the deploy carries them all. */
export function pinnedAssets(pages: readonly StaticPageEntry[]): string[] {
  return [...new Set(pages.flatMap((page) => page.assets))].sort();
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

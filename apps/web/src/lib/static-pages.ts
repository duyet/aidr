import { STORY_SETTLED_AGE_S } from "./edge-cache-window";
import { SITE_URL } from "./site";
import type { Lang } from "./types";

const LANGS: readonly Lang[] = ["en", "vi"];
const ID = "[0-9a-f]{8}";
const STATIC_STORY_PATH = new RegExp(`^/(en|vi)/(${ID})$`);
const STORY_PATH = new RegExp(`^/(${ID})$`);
const ASSET_REF = /^assets\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

export const STATIC_MANIFEST_PATH = "static-pages.json";

export interface StaticStory {
  id: string;
  lang: Lang;
}

function isLang(value: string | null): value is Lang {
  return value !== null && (LANGS as readonly string[]).includes(value);
}

export function staticStoryPath({ id, lang }: StaticStory): string {
  return `/${lang}/${id}`;
}

export function staticStoryFile(story: StaticStory): string {
  return `${staticStoryPath(story).slice(1)}.html`;
}

export function parseStaticStoryPath(pathname: string): StaticStory | null {
  const match = STATIC_STORY_PATH.exec(pathname);
  return match ? { lang: match[1] as Lang, id: match[2] } : null;
}

export function staticStoryForRequest(url: URL): StaticStory | null {
  const match = STORY_PATH.exec(url.pathname);
  const langs = url.searchParams.getAll("lang");
  if (!match || langs.length !== 1 || !isLang(langs[0])) return null;
  return { id: match[1], lang: langs[0] };
}

export function staticOffKey(id: string): string {
  return `static-off/${id.slice(0, 8)}`;
}

interface StaticStoryEnv {
  ASSETS?: Fetcher;
  OG_CACHE?: R2Bucket;
}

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

const EDGE_INSERTION = new RegExp(
  [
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

export function edgeResidue(html: string): string | null {
  return EDGE_FRAGMENTS.find((fragment) => html.includes(fragment)) ?? null;
}

export interface CapturedPage {
  status: number;
  contentLanguage: string | null;
  render: string | null;
  html: string;
}

export function captureProblem(
  story: StaticStory,
  page: CapturedPage,
  render: string
): string | null {
  if (page.status !== 200) return `HTTP ${page.status}`;
  if (page.render !== render) {
    return `rendered by story page code ${page.render ?? "(unknown)"}, not this build's ${render}`;
  }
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
  lastmod: string;
}

const SITEMAP_STORY = new RegExp(
  `<loc>${SITE_URL.replace(/[.]/g, "\\.")}/(${ID})\\?lang=(en|vi)</loc>\\s*<lastmod>(\\d{4}-\\d{2}-\\d{2})</lastmod>`,
  "g"
);

export function parseSitemapStories(xml: string): SitemapStory[] {
  return [...xml.matchAll(SITEMAP_STORY)].map((m) => ({
    id: m[1],
    lang: m[2] as Lang,
    lastmod: m[3],
  }));
}

const DAY_MS = 86_400_000;

export function isSettled(lastmod: string, nowMs: number): boolean {
  const dayStart = Date.parse(`${lastmod}T00:00:00Z`);
  return (
    Number.isFinite(dayStart) &&
    dayStart + DAY_MS + STORY_SETTLED_AGE_S * 1000 <= nowMs
  );
}

export interface StaticPageEntry extends SitemapStory {
  sha256: string;
  assets: string[];
}

export interface StaticManifest {
  /** The story page code that rendered every page, or null for a version 2 manifest, which did not record it. */
  render: string | null;
  pages: StaticPageEntry[];
}

/**
 * On disk each distinct asset list is stored once and a page names it by
 * index: 11,593 pages shared 51 lists, and writing every page's list in full
 * passed the Workers 25 MiB asset limit on 2026-12-14.
 */
export function serializeStaticManifest(
  pages: readonly StaticPageEntry[],
  render: string
): string {
  const assetSets: string[][] = [];
  const indexOf = new Map<string, number>();
  const rows = pages.map(({ assets, ...page }) => {
    const setKey = JSON.stringify(assets);
    let assetSet = indexOf.get(setKey);
    if (assetSet === undefined) {
      assetSet = assetSets.push(assets) - 1;
      indexOf.set(setKey, assetSet);
    }
    return { ...page, assetSet };
  });
  return `${JSON.stringify({ version: 3, render, assetSets, pages: rows })}\n`;
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}

function isAssetList(raw: unknown): raw is string[] {
  return (
    Array.isArray(raw) &&
    raw.every((a) => typeof a === "string" && ASSET_REF.test(a))
  );
}

export function parseStaticManifest(raw: unknown): StaticManifest {
  if (
    !isRecord(raw) ||
    (raw.version !== 2 && raw.version !== 3) ||
    !Array.isArray(raw.pages)
  ) {
    throw new Error(
      "static manifest must be { version: 3, render, assetSets, pages }"
    );
  }
  if (raw.version === 3 && (typeof raw.render !== "string" || !raw.render)) {
    throw new Error("static manifest render is malformed");
  }
  const { assetSets } = raw;
  if (!Array.isArray(assetSets) || !assetSets.every(isAssetList)) {
    throw new Error("static manifest assetSets is malformed");
  }
  const pages = raw.pages.map((page, i): StaticPageEntry => {
    const assets =
      isRecord(page) && typeof page.assetSet === "number"
        ? assetSets[page.assetSet]
        : undefined;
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
      !isAssetList(assets)
    ) {
      throw new Error(`static manifest page ${i} is malformed`);
    }
    return {
      id: page.id,
      lang: page.lang,
      lastmod: page.lastmod,
      sha256: page.sha256,
      assets: [...assets],
    };
  });
  return { render: raw.version === 3 ? (raw.render as string) : null, pages };
}

const key = (s: StaticStory) => `${s.lang}/${s.id}`;

export interface StaticPlan {
  keep: StaticPageEntry[];
  capture: SitemapStory[];
  dropped: number;
  /** Live pages rendered by other story page code than this build's. */
  stale: number;
  held?: string;
}

export const MAX_DROP_SHARE = 0.05;
const MIN_DROP_ALLOWANCE = 20;

export function planStaticPages(options: {
  live: readonly StaticPageEntry[];
  /** The story page code that rendered `live`. */
  liveRender: string | null;
  /** The story page code of this build. */
  render: string;
  sitemap: readonly SitemapStory[] | null;
  nowMs: number;
  maxCaptures: number;
  maxPages: number;
}): StaticPlan {
  // Pages rendered by other code are dropped whole, outside the sitemap guard
  // below: that guard is for a short sitemap, and a new render version retires
  // every page by design.
  const live = options.liveRender === options.render ? options.live : [];
  const stale = options.live.length - live.length;
  const hold = (held: string): StaticPlan => ({
    keep: [...live],
    capture: [],
    dropped: 0,
    stale,
    held,
  });
  if (!options.sitemap) return hold("sitemap unreadable");
  const listed = new Map(options.sitemap.map((s) => [key(s), s]));
  const keep = live.filter(
    (page) => listed.get(key(page))?.lastmod === page.lastmod
  );
  const dropped = live.length - keep.length;
  if (dropped > Math.max(MIN_DROP_ALLOWANCE, live.length * MAX_DROP_SHARE)) {
    return hold(`sitemap would drop ${dropped} of ${live.length} pages`);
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
  return { keep, capture, dropped, stale };
}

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

import {
  dayArchivePath,
  isSettledArchiveDate,
  latestArchiveDate,
} from "./day-archive";
import {
  DAY_VIDEO_TITLE_MAX,
  isYoutubeId,
  youtubeThumbnailUrl,
} from "./day-video";
import type { DbReader } from "./db";
import { DEFAULT_LANG } from "./lang";
import {
  ENGLISH_ONLY_SSR_PATHS,
  isLanguageNeutralSsrPath,
} from "./locale-routing";
import { absoluteSiteUrl, withLang } from "./locale-url";
import { RELEASE_VERSIONS, releasePathForVersion } from "./releases/versions";
import { NEWS_SITEMAP_PATH, SITE_URL } from "./site";
import { storyPath } from "./slug";
import type { Lang } from "./types";
import { parseWeek, weekPath } from "./week";
import { parseJsonArray, parseStoryLines } from "./week-model";

export const SITEMAP_STATIC_PATHS = [
  "/",
  "/about",
  "/brand",
  "/release",
  "/changelog",
  "/privacy",
  "/terms",
  "/mcp",
  "/ios",
  "/contribute",
  "/subscribe",
  "/data",
  "/weeks",
  "/calendar",
  "/papers",
  "/models",
] as const;

export const SITEMAP_STATIC_PAGE_PATHS: readonly string[] = [
  ...SITEMAP_STATIC_PATHS,
  ...RELEASE_VERSIONS.map(releasePathForVersion),
];

export interface SitemapUrl {
  loc: string;
  lastmod?: string;
  changefreq?: string;
  priority?: string;
  image?: string;
  imageTitle?: string;
}

const XML_ILLEGAL_CHARS =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export function escapeXml(value: string): string {
  return value
    .replace(XML_ILLEGAL_CHARS, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export const SITEMAP_IMAGE_NAMESPACE =
  "http://www.google.com/schemas/sitemap-image/1.1";

export function buildSitemapXml(urls: SitemapUrl[]): string {
  const withImages = urls.some((url) => url.image);
  const entries = urls
    .map((url) => {
      const lastmod = url.lastmod
        ? `\n    <lastmod>${escapeXml(url.lastmod)}</lastmod>`
        : "";
      const changefreq = url.changefreq
        ? `\n    <changefreq>${escapeXml(url.changefreq)}</changefreq>`
        : "";
      const priority = url.priority
        ? `\n    <priority>${escapeXml(url.priority)}</priority>`
        : "";
      const image = url.image
        ? `\n    <image:image>\n      <image:loc>${escapeXml(url.image)}</image:loc>${
            url.imageTitle
              ? `\n      <image:title>${escapeXml(url.imageTitle)}</image:title>`
              : ""
          }\n    </image:image>`
        : "";
      return `  <url>\n    <loc>${escapeXml(url.loc)}</loc>${lastmod}${changefreq}${priority}${image}\n  </url>`;
    })
    .join("\n");
  const imageNs = withImages ? ` xmlns:image="${SITEMAP_IMAGE_NAMESPACE}"` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${imageNs}>\n${entries}\n</urlset>\n`;
}

export const ROBOTS_DISALLOW_PATHS = [
  "/sign-in",
  "/sign-up",
  "/account",
] as const;

export function isRobotsDisallowedPath(pathname: string): boolean {
  return ROBOTS_DISALLOW_PATHS.some(
    (root) => pathname === root || pathname.startsWith(`${root}/`)
  );
}

export function isCrawlerUserAgent(userAgent: string | null): boolean {
  return /bot\b|bot\/|crawl|spider|slurp|externalagent|externalhit/i.test(
    userAgent ?? ""
  );
}

export const ROBOTS_BLOCKED_CRAWLERS = [
  "SemrushBot",
  "AhrefsBot",
  "DataForSeoBot",
  "DotBot",
] as const;

export function isRobotsBlockedCrawler(userAgent: string | null): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  return ROBOTS_BLOCKED_CRAWLERS.some((name) =>
    ua.includes(name.toLowerCase())
  );
}

export function robotsTxt(): string {
  const blocked = ROBOTS_BLOCKED_CRAWLERS.map(
    (name) => `User-agent: ${name}\nDisallow: /\n\n`
  ).join("");
  return `User-agent: *\nAllow: /\n${ROBOTS_DISALLOW_PATHS.map((path) => `Disallow: ${path}\n`).join("")}\n${blocked}Sitemap: ${SITE_URL}/sitemap.xml\n# LLMs-txt: ${SITE_URL}/llms.txt\n`;
}

export function sitemapLastmod(
  epoch: number | null | undefined
): string | undefined {
  if (typeof epoch !== "number" || !Number.isFinite(epoch)) return undefined;
  const seconds = epoch > 1e12 ? Math.floor(epoch / 1000) : Math.floor(epoch);
  if (seconds <= 0) return undefined;
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

export function staticSitemapUrls(now: number = Date.now()): SitemapUrl[] {
  const lastmod = sitemapLastmod(now);
  return SITEMAP_STATIC_PAGE_PATHS.flatMap((path) => {
    if (!isLanguageNeutralSsrPath(path)) {
      const langs: Lang[] = ENGLISH_ONLY_SSR_PATHS.has(path)
        ? ["en"]
        : ["vi", "en"];
      return langs.map((lang) => ({
        loc: absoluteSiteUrl(path, lang),
        ...(lastmod ? { lastmod } : {}),
        changefreq: path === "/" ? "hourly" : "weekly",
        priority: path === "/" ? "1.0" : "0.4",
      }));
    }
    return [
      {
        loc: `${SITE_URL}${path}`,
        ...(lastmod ? { lastmod } : {}),
        changefreq: "weekly",
        priority: "0.4",
      },
    ];
  });
}

export function storySitemapImage(id: string): string {
  return `${SITE_URL}${withLang(`/api/og/${id}.png`, DEFAULT_LANG)}`;
}

export function storySitemapUrl(
  item: {
    id: string;
    category: string | null;
    published_at: number;
    updated_at?: number | null;
  },
  lang: Lang = "vi"
): SitemapUrl {
  const published = sitemapLastmod(item.published_at);
  const updated = sitemapLastmod(item.updated_at);
  const lastmod =
    published && updated
      ? // biome-ignore lint/complexity/useMathMinMax: ISO date strings, not numbers
        updated > published
        ? updated
        : published
      : (published ?? updated);
  return {
    loc: absoluteSiteUrl(storyPath(item), lang),
    ...(lastmod ? { lastmod } : {}),
    changefreq: "daily",
    priority: "0.7",
  };
}

export function storySitemapUrls(item: {
  id: string;
  category: string | null;
  published_at: number;
  updated_at?: number | null;
}): SitemapUrl[] {
  const [vi, en] = [storySitemapUrl(item, "vi"), storySitemapUrl(item, "en")];
  if (vi.loc) {
    return [{ ...vi, image: storySitemapImage(item.id) }, en];
  }
  return [vi, en];
}

export function sitemapResponse(xml: string): Response {
  return new Response(xml, {
    status: 200,
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control":
        "public, max-age=300, s-maxage=600, stale-while-revalidate=3600",
    },
  });
}

export function robotsResponse(): Response {
  return new Response(robotsTxt(), {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}

export async function safeSitemapResponse(
  loadUrls: () => Promise<SitemapUrl[]> | SitemapUrl[]
): Promise<Response> {
  try {
    return sitemapResponse(buildSitemapXml(await loadUrls()));
  } catch (error) {
    console.error("sitemap.xml failed; serving static fallback", error);
    return sitemapResponse(buildSitemapXml(staticSitemapUrls()));
  }
}

export const SITEMAP_SHARD_ITEM_LIMIT = 1000;
export const SITEMAP_CHILD_DIR = "/sitemaps";
export const SITEMAP_STATIC_CHILD_PATH = `${SITEMAP_CHILD_DIR}/static.xml`;
export const SITEMAP_DAYS_CHILD_PATH = `${SITEMAP_CHILD_DIR}/days.xml`;
export const SITEMAP_WEEKS_CHILD_PATH = `${SITEMAP_CHILD_DIR}/weeks.xml`;
/** Each Paper of the day's page and each paper page a board linked to. */
export const SITEMAP_PAPERS_CHILD_PATH = `${SITEMAP_CHILD_DIR}/papers.xml`;
/** Each model's page and each benchmark's page. */
export const SITEMAP_MODELS_CHILD_PATH = `${SITEMAP_CHILD_DIR}/models.xml`;
const SHARD_MONTH_RE = /^(\d{4}-\d{2})(?:-(\d+))?$/;

export interface SitemapIndexEntry {
  loc: string;
  lastmod?: string;
}

export interface SitemapShard {
  month: string;
  part: number;
}

export function sitemapShardPath(shard: SitemapShard): string {
  const suffix = shard.part > 1 ? `-${shard.part}` : "";
  return `${SITEMAP_CHILD_DIR}/sitemap-${shard.month}${suffix}.xml`;
}

export function parseSitemapShardPath(pathname: string): SitemapShard | null {
  const match = /^\/sitemaps\/sitemap-(\d{4}-\d{2})(?:-(\d+))?\.xml$/.exec(
    pathname
  );
  if (!match) return null;
  const part = match[2] ? Number.parseInt(match[2], 10) : 1;
  if (!Number.isFinite(part) || part < 1 || part > 999) return null;
  return { month: match[1], part };
}

export function sitemapShardParts(count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.max(1, Math.ceil(count / SITEMAP_SHARD_ITEM_LIMIT));
}

export function buildSitemapIndexXml(entries: SitemapIndexEntry[]): string {
  const children = entries
    .map((entry) => {
      const lastmod = entry.lastmod
        ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`
        : "";
      return `  <sitemap>\n    <loc>${escapeXml(entry.loc)}</loc>${lastmod}\n  </sitemap>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${children}\n</sitemapindex>\n`;
}

interface SitemapMonthRow {
  month: string | null;
  count: number;
  newest: number | null;
  updated?: number | null;
}

export function sitemapIndexEntries(
  monthCounts: SitemapMonthRow[],
  now: number = Date.now()
): SitemapIndexEntry[] {
  const generated = sitemapLastmod(now);
  const entries: SitemapIndexEntry[] = [
    {
      loc: `${SITE_URL}${SITEMAP_STATIC_CHILD_PATH}`,
      ...(generated ? { lastmod: generated } : {}),
    },
  ];
  for (const row of monthCounts) {
    if (!row.month || !SHARD_MONTH_RE.test(row.month)) continue;
    const lastmod = sitemapLastmod(
      Math.max(row.newest ?? 0, row.updated ?? 0) || null
    );
    for (let part = 1; part <= sitemapShardParts(row.count); part += 1) {
      entries.push({
        loc: `${SITE_URL}${sitemapShardPath({ month: row.month, part })}`,
        ...(lastmod ? { lastmod } : {}),
      });
    }
  }
  entries.push({
    loc: `${SITE_URL}${SITEMAP_DAYS_CHILD_PATH}`,
    ...(generated ? { lastmod: generated } : {}),
  });
  for (const path of [
    SITEMAP_WEEKS_CHILD_PATH,
    SITEMAP_PAPERS_CHILD_PATH,
    SITEMAP_MODELS_CHILD_PATH,
  ]) {
    entries.push({
      loc: `${SITE_URL}${path}`,
      ...(generated ? { lastmod: generated } : {}),
    });
  }
  entries.push({
    loc: `${SITE_URL}${NEWS_SITEMAP_PATH}`,
    ...(generated ? { lastmod: generated } : {}),
  });
  return entries;
}

const MONTH_COUNTS_SQL = `SELECT strftime('%Y-%m', published_at, 'unixepoch') AS month,
       COUNT(*) AS count, MAX(published_at) AS newest,
       MAX(COALESCE((SELECT MAX(t.qa_at) FROM translations t WHERE t.item_id = items.id), 0)) AS updated
FROM items WHERE status = 'published'
GROUP BY month ORDER BY month DESC`;

const SHARD_ROWS_SQL = `SELECT i.id AS id, i.category AS category,
       i.published_at AS published_at,
       max(i.published_at, COALESCE(i.fetched_at, 0),
           COALESCE((SELECT MAX(t.qa_at) FROM translations t WHERE t.item_id = i.id), 0)) AS updated_at
FROM items i
WHERE i.status = 'published'
  AND i.published_at >= ? AND i.published_at < ?
ORDER BY i.published_at DESC
LIMIT ? OFFSET ?`;

interface SitemapShardRow {
  id: string;
  category: string | null;
  published_at: number;
  updated_at: number | null;
}

export async function loadSitemapMonthCounts(
  db: DbReader
): Promise<SitemapMonthRow[]> {
  const { results } = await db.prepare(MONTH_COUNTS_SQL).all<{
    month: string | null;
    count: number;
    newest: number | null;
    updated: number | null;
  }>();
  return results ?? [];
}

export async function loadSitemapShardUrls(
  db: DbReader,
  shard: SitemapShard
): Promise<SitemapUrl[]> {
  const offset = (shard.part - 1) * SITEMAP_SHARD_ITEM_LIMIT;
  const [year, month] = shard.month.split("-").map(Number);
  if (month < 1 || month > 12) return [];
  const { results } = await db
    .prepare(SHARD_ROWS_SQL)
    .bind(
      Date.UTC(year, month - 1, 1) / 1000,
      Date.UTC(year, month, 1) / 1000,
      SITEMAP_SHARD_ITEM_LIMIT,
      offset
    )
    .all<SitemapShardRow>();
  return (results ?? []).flatMap((row) => storySitemapUrls(row));
}

export async function safeSitemapIndexResponse(
  loadMonths: () => Promise<SitemapMonthRow[]> | SitemapMonthRow[]
): Promise<Response> {
  try {
    return sitemapResponse(
      buildSitemapIndexXml(sitemapIndexEntries(await loadMonths()))
    );
  } catch (error) {
    console.error("sitemap index failed; serving static-only index", error);
    return sitemapResponse(
      buildSitemapIndexXml(sitemapIndexEntries([], Date.now()))
    );
  }
}

export const SITEMAP_DAY_LIMIT = 5000;

const DAY_ROWS_SQL = `SELECT date, MAX(updated) AS updated FROM (
  SELECT date(published_at, 'unixepoch', '+7 hours') AS date,
         MAX(max(published_at, COALESCE(fetched_at, 0))) AS updated
  FROM items WHERE status = 'published'
  GROUP BY 1
  UNION ALL
  SELECT date, CASE WHEN created_at > 1000000000000 THEN created_at / 1000
                    ELSE COALESCE(created_at, 0) END AS updated
  FROM tldr_snapshots
)
WHERE date IS NOT NULL
GROUP BY date ORDER BY date DESC
LIMIT ?`;

const DAY_VIDEO_ROWS_SQL =
  "SELECT date, youtube_id, short_id, title, youtube_id_vi, short_id_vi, title_vi, updated_at FROM day_videos";

const DAY_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface SitemapDayRow {
  date: string | null;
  updated: number | null;
}

export interface SitemapDayVideoRow {
  date: string | null;
  youtube_id: string | null;
  short_id: string | null;
  title: string | null;
  youtube_id_vi?: string | null;
  short_id_vi?: string | null;
  title_vi?: string | null;
  updated_at: number | null;
}

export function daySitemapUrls(
  days: SitemapDayRow[],
  videos: SitemapDayVideoRow[] = [],
  now: number = Date.now()
): SitemapUrl[] {
  const videoByDate = new Map<string, SitemapDayVideoRow>();
  for (const video of videos) {
    if (video.date) videoByDate.set(video.date, video);
  }
  const today = latestArchiveDate(now);
  return days.flatMap((day) => {
    if (!day.date || !DAY_DATE_RE.test(day.date) || day.date > today) {
      return [];
    }
    const date = day.date;
    const video = videoByDate.get(date);
    const lastmod = sitemapLastmod(
      Math.max(epochSeconds(day.updated), epochSeconds(video?.updated_at)) ||
        null
    );
    const settled = isSettledArchiveDate(day.date, now);
    const shared = {
      ...(lastmod ? { lastmod } : {}),
      changefreq: settled ? "monthly" : "daily",
      priority: settled ? "0.5" : "0.6",
    };
    const entry = (lang: "vi" | "en"): SitemapUrl => {
      const ids =
        lang === "vi"
          ? [video?.youtube_id_vi, video?.short_id_vi]
          : [video?.youtube_id, video?.short_id];
      const thumbId = ids.find((id): id is string => isYoutubeId(id));
      const title = (lang === "vi" ? video?.title_vi : video?.title)
        ?.trim()
        .slice(0, DAY_VIDEO_TITLE_MAX);
      return {
        loc: absoluteSiteUrl(dayArchivePath(date), lang),
        ...shared,
        ...(thumbId
          ? {
              image: youtubeThumbnailUrl(thumbId),
              ...(title ? { imageTitle: title } : {}),
            }
          : {}),
      };
    };
    return [entry("vi"), entry("en")];
  });
}

function epochSeconds(epoch: number | null | undefined): number {
  if (typeof epoch !== "number" || !Number.isFinite(epoch)) return 0;
  return epoch > 1e12 ? Math.floor(epoch / 1000) : epoch;
}

export async function loadDaySitemapUrls(
  db: DbReader,
  now: number = Date.now()
): Promise<SitemapUrl[]> {
  const [days, videos] = await Promise.all([
    db.prepare(DAY_ROWS_SQL).bind(SITEMAP_DAY_LIMIT).all<SitemapDayRow>(),
    db.prepare(DAY_VIDEO_ROWS_SQL).all<SitemapDayVideoRow>(),
  ]);
  return daySitemapUrls(days.results ?? [], videos.results ?? [], now);
}

const WEEK_ROWS_SQL =
  "SELECT week, item_ids, stories_en, stories_vi, updated_at FROM weekly_snapshots ORDER BY week DESC";

export interface SitemapWeekRow {
  week: string | null;
  item_ids: string | null;
  stories_en: string | null;
  stories_vi: string | null;
  updated_at: number | null;
}

export function weekSitemapUrls(
  rows: SitemapWeekRow[],
  now: number = Date.now()
): SitemapUrl[] {
  return rows.flatMap((row) => {
    const week = parseWeek(row.week, now);
    if (!week) return [];
    const ids = parseJsonArray(row.item_ids);
    const lastmod = sitemapLastmod(row.updated_at);
    return (["vi", "en"] as const)
      .filter((lang) => {
        const lines = parseStoryLines(
          lang === "vi" ? row.stories_vi : row.stories_en
        );
        return ids.some((id) => typeof id === "string" && lines.has(id));
      })
      .map((lang) => ({
        loc: absoluteSiteUrl(weekPath(week), lang),
        ...(lastmod ? { lastmod } : {}),
        changefreq: "monthly",
        priority: "0.6",
      }));
  });
}

export async function loadWeekSitemapUrls(
  db: DbReader,
  now: number = Date.now()
): Promise<SitemapUrl[]> {
  const { results } = await db.prepare(WEEK_ROWS_SQL).all<SitemapWeekRow>();
  return weekSitemapUrls(results ?? [], now);
}

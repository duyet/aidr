import { interruptionText } from "../bugsink.js";
import { fetchWithSafeRedirects } from "../enrich.js";
import {
  buildMediaManifest,
  type MediaCandidate,
  primaryThumbnailUrl,
} from "../media.js";
import { lastSentenceEnd } from "../sentences.js";
import { blockedBy } from "./block.js";
import { isEventPromo } from "./event-promo.js";
import { parseFeedDate, parseUtcOffset } from "./feed-date.js";
import { KEYWORD_FILTERS } from "./keywords.js";
import type { FetchedItem, SourceAdapter, SourceLanguage } from "./types.js";

export type SourceFailureReason = "fetch_failed" | "parse_failed" | "blocked";

export class SourceFetchError extends Error {
  readonly reason: SourceFailureReason;
  /** The HTTP status of a refused response, when there was one. */
  readonly status?: number;

  constructor(reason: SourceFailureReason, message: string, status?: number) {
    super(message);
    this.name = "SourceFetchError";
    this.reason = reason;
    this.status = status;
  }
}

export function sourceFetchFailureReason(
  error: unknown
): SourceFailureReason | null {
  if (error instanceof SourceFetchError) return error.reason;
  const reason = (error as { reason?: unknown } | null)?.reason;
  if (
    reason === "fetch_failed" ||
    reason === "parse_failed" ||
    reason === "blocked"
  )
    return reason;
  const text = interruptionText(error);
  if (/\(blocked: [^)]+\)/.test(text)) return "blocked";
  if (text.includes("rss feed returned an HTML document"))
    return "parse_failed";
  if (
    /rss feed returned \d+\b/.test(text) ||
    text.includes("SourceFetchError:")
  ) {
    return "fetch_failed";
  }
  return null;
}

const RETRYABLE_4XX = new Set([408, 425, 429]);

export function isRetryableSourceFailure(error: SourceFetchError): boolean {
  const status = Number(/returned (\d{3})\b/.exec(error.message)?.[1]);
  if (status) return status >= 500 || RETRYABLE_4XX.has(status);
  return error.reason === "fetch_failed";
}

export function describeFetchError(error: unknown): string {
  const record = (error ?? {}) as { name?: unknown; message?: unknown };
  const name = typeof record.name === "string" ? record.name : "Error";
  const message =
    typeof record.message === "string" ? record.message : String(error);
  return `${name}: ${message}`
    .replace(/(https?:\/\/[^\s?#]*)[?#]\S*/g, "$1")
    .slice(0, 300);
}

const XML_NAMED_REFS: Record<string, string> = {
  nbsp: " ",
  rsquo: "\u2019",
  lsquo: "\u2018",
  ldquo: "\u201c",
  rdquo: "\u201d",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
};

function decodeXmlReference(
  match: string,
  decimal: string | undefined,
  hex: string | undefined,
  name: string | undefined
): string {
  if (name) return XML_NAMED_REFS[name] ?? match;
  const digits = hex ?? decimal;
  if (!digits) return match;
  const codePoint = Number.parseInt(digits, hex ? 16 : 10);
  if (
    !Number.isInteger(codePoint) ||
    codePoint < 0 ||
    codePoint > 0x10ffff ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return match;
  }
  return String.fromCodePoint(codePoint);
}

const XML_CHAR_REF = new RegExp(
  `&#(\\d+);|&#[xX]([0-9a-fA-F]+);|&(${Object.keys(XML_NAMED_REFS).join("|")});`,
  "g"
);

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(XML_CHAR_REF, (match, decimal, hex, name) =>
      decodeXmlReference(match, decimal, hex, name)
    )
    .replace(/&amp;/g, "&")
    .trim();
}

export function tagText(block: string, tag: string): string | null {
  const match = block.match(
    new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i")
  );
  if (!match) return null;
  const text = decodeXml(match[1]);
  return text || null;
}

function stripHtml(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const RSS_SUMMARY_MAX_CHARS = 1200;

export function clipFeedSummary(text: string): string {
  if (text.length <= RSS_SUMMARY_MAX_CHARS) return text;
  const slice = text.slice(0, RSS_SUMMARY_MAX_CHARS);
  const boundary = lastSentenceEnd(text, RSS_SUMMARY_MAX_CHARS);
  if (boundary > 0) return slice.slice(0, boundary).trim();
  const room = slice.slice(0, RSS_SUMMARY_MAX_CHARS - 1);
  const space = room.lastIndexOf(" ");
  const cut = (space > 0 ? room.slice(0, space) : room).trimEnd();
  return /(?:\.{3}|…)\s*$/.test(cut) ? cut : `${cut}…`;
}

function linkHref(block: string): string | null {
  const match = block.match(/<link[^>]*href="([^"]+)"/i);
  const href = match?.[1]?.trim();
  return href || null;
}

function attributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  const pattern = /([\w:-]+)\s*=\s*["']([^"']*)["']/g;
  let match: RegExpExecArray | null = pattern.exec(tag);
  while (match !== null) {
    result[match[1].toLowerCase()] = decodeXml(match[2]);
    match = pattern.exec(tag);
  }
  return result;
}

function mediaCandidatesFromBlock(block: string): MediaCandidate[] {
  const candidates: MediaCandidate[] = [];
  const poster = block.match(
    /<(?:media:thumbnail|thumbnail)\b[^>]*(?:url|href)\s*=\s*["']([^"']+)["']/i
  )?.[1];
  const tags =
    block.match(/<(?:media:content|media:thumbnail|enclosure)\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const attrs = attributes(tag);
    const url = attrs.url ?? attrs.href ?? attrs.src;
    if (!url) continue;
    const typeHint = `${attrs.type ?? ""} ${attrs.medium ?? ""}`.toLowerCase();
    const isVideo =
      typeHint.includes("video") ||
      /\.(?:mp4|m4v|mov|webm)(?:$|[?#])/i.test(url);
    const isImage =
      /^<(?:media:thumbnail|thumbnail)\b/i.test(tag) ||
      typeHint.includes("image") ||
      /\.(?:jpe?g|png|webp|gif|avif|svg)(?:$|[?#])/i.test(url);
    if (!isVideo && !isImage) continue;
    candidates.push({
      type: isVideo ? "video" : "image",
      url,
      ...(isVideo && poster ? { poster_url: poster } : {}),
    });
  }
  return candidates;
}

export function applyFloodGate(
  items: FetchedItem[],
  config: Record<string, unknown>
): FetchedItem[] {
  const named =
    typeof config.keywordFilter === "string"
      ? KEYWORD_FILTERS[config.keywordFilter.trim().toLowerCase()]
      : undefined;
  const filtered = items.filter(
    (item) => !isEventPromo(item) && (!named || named.test(item.title))
  );
  const rawMax = config.maxItems;
  const max =
    typeof rawMax === "number" && Number.isFinite(rawMax) && rawMax > 0
      ? Math.floor(rawMax)
      : Number.POSITIVE_INFINITY;
  if (filtered.length <= max) return filtered;
  return [...filtered]
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, max);
}

const hostQueues = new Map<string, Promise<unknown>>();
const hostLastStart = new Map<string, number>();

async function pacedFetch(
  url: string,
  intervalMs: number,
  init: RequestInit
): Promise<Response> {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    return fetchWithSafeRedirects(url, init);
  }
  let host: string;
  try {
    host = new URL(url).host;
  } catch {
    return fetchWithSafeRedirects(url, init);
  }
  const previous = hostQueues.get(host);
  const run = (async () => {
    if (previous) {
      await previous.catch(() => undefined);
      const lastStart = hostLastStart.get(host);
      if (lastStart !== undefined) {
        const waitMs = lastStart + intervalMs - Date.now();
        if (waitMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
        }
      }
    }
    hostLastStart.set(host, Date.now());
    return fetchWithSafeRedirects(url, init);
  })();
  const chainEntry = run.then(
    () => undefined,
    () => undefined
  );
  hostQueues.set(host, chainEntry);
  try {
    return await run;
  } finally {
    if (hostQueues.get(host) === chainEntry) {
      hostQueues.delete(host);
      hostLastStart.delete(host);
    }
  }
}

export function resetRssHostQueues(): void {
  hostQueues.clear();
  hostLastStart.clear();
}

export function parseRssItems(
  xml: string,
  options: { utcOffsetMinutes?: number | null } = {}
): FetchedItem[] {
  const chunks =
    xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) ?? [];
  const items: FetchedItem[] = [];
  for (const chunk of chunks) {
    const title = tagText(chunk, "title");
    const url =
      tagText(chunk, "link") ??
      linkHref(chunk) ??
      tagText(chunk, "guid") ??
      tagText(chunk, "id");
    if (!title || !url || !/^https?:\/\//i.test(url)) continue;
    const pub =
      tagText(chunk, "pubDate") ??
      tagText(chunk, "published") ??
      tagText(chunk, "updated");
    const publishedAt = pub
      ? parseFeedDate(pub, options.utcOffsetMinutes)
      : Number.NaN;
    const rawSummary =
      tagText(chunk, "description") ?? tagText(chunk, "summary");
    const summary = rawSummary
      ? clipFeedSummary(stripHtml(rawSummary))
      : undefined;
    const media = mediaCandidatesFromBlock(chunk);
    const mediaManifest = buildMediaManifest(media, { articleUrls: [url] });
    const imageUrl = primaryThumbnailUrl(mediaManifest);
    items.push({
      url,
      title,
      summary: summary || undefined,
      publishedAt,
      ...(media.length > 0 ? { media } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      ...(mediaManifest.assets.length > 0 ? { mediaManifest } : {}),
      sources: [
        { kind: "source", url, postedAt: Math.floor(publishedAt / 1000) },
      ],
    });
  }
  return items;
}

export const rssAdapter: SourceAdapter = {
  type: "rss",

  async fetchItems(config, sinceEpochSec) {
    const feed = typeof config.feed === "string" ? config.feed.trim() : "";
    if (!feed) return [];
    const intervalMs =
      typeof config.minRequestIntervalMs === "number"
        ? config.minRequestIntervalMs
        : 0;
    let res: Response;
    try {
      res = await pacedFetch(feed, intervalMs, {
        signal: AbortSignal.timeout(12_000),
        headers: { Accept: "application/rss+xml, application/xml, text/xml" },
      });
    } catch (error) {
      throw new SourceFetchError(
        "fetch_failed",
        error instanceof Error ? error.message : "rss fetch failed"
      );
    }
    if (!res.ok) {
      const blocked = blockedBy(res.status, res.headers);
      throw new SourceFetchError(
        blocked ? "blocked" : "fetch_failed",
        `rss feed returned ${res.status}${blocked ? ` (blocked: ${blocked})` : ""}`
      );
    }
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    const xml = await res.text();
    if (contentType.includes("text/html") && !/<(?:item|entry)\b/i.test(xml)) {
      const blocked = blockedBy(res.status, res.headers, xml);
      if (blocked)
        throw new SourceFetchError(
          "blocked",
          `rss feed returned an HTML document (blocked: ${blocked})`
        );
      throw new SourceFetchError(
        "parse_failed",
        "rss feed returned an HTML document"
      );
    }
    const sinceMs = sinceEpochSec * 1000;
    const inWindow = inSinceWindow(
      parseRssItems(xml, {
        utcOffsetMinutes: parseUtcOffset(config.timezone),
      }),
      sinceMs,
      Date.now()
    );
    const sourceLang: SourceLanguage | null =
      config.sourceLang === "vi" ? "vi" : null;
    return applyFloodGate(inWindow, config).map((item) => ({
      ...item,
      ...(sourceLang ? { sourceLang } : {}),
    }));
  },
};

const UNDATED_FEED_MAX_ITEMS = 3;

export function inSinceWindow(
  items: FetchedItem[],
  sinceMs: number,
  nowMs: number
): FetchedItem[] {
  if (items.length > 0 && items.every((i) => !Number.isFinite(i.publishedAt)))
    return items.slice(0, UNDATED_FEED_MAX_ITEMS).map((item) => ({
      ...item,
      publishedAt: nowMs,
      sources: item.sources?.map((s) => ({
        ...s,
        postedAt: Math.floor(nowMs / 1000),
      })),
    }));
  return items.filter(
    (item) => Number.isFinite(item.publishedAt) && item.publishedAt >= sinceMs
  );
}

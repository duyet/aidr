import {
  isRelevantMedia,
  isSiteShareCard,
  type MediaRatingContext,
  rateImageUrl,
  rateVideoUrl,
} from "./media-rating.js";

export const MEDIA_MANIFEST_VERSION = 1 as const;
export const MAX_MEDIA_ASSETS = 6;
export const MAX_PUBLIC_MEDIA_ASSETS = 3;
export const MAX_PUBLIC_MEDIA_URL_LENGTH = 512;
export const MAX_MEDIA_URL_LENGTH = 2048;
const MAX_MEDIA_MANIFEST_JSON_LENGTH = 64_000;

const MAX_ENTITY_PASSES = 3;
const MAX_JSON_LD_DEPTH = 8;
const MAX_JSON_LD_NODES = 100;
const MAX_UNICODE_CODE_POINT = 0x10ffff;
const FIRST_SURROGATE = 0xd800;
const LAST_SURROGATE = 0xdfff;

export type MediaType = "image" | "video";

export interface MediaCandidate {
  type: MediaType;
  url: string;
  poster_url?: string;
  priority?: number;
}

export type MediaAsset =
  | {
      type: "image";
      url: string;
    }
  | {
      type: "video";
      url: string;
      poster_url?: string;
    };

export interface MediaManifest {
  version: typeof MEDIA_MANIFEST_VERSION;
  assets: MediaAsset[];
}

const SIGNED_MEDIA_QUERY_KEYS = new Set([
  "AWSAccessKeyId",
  "Policy",
  "X-Amz-Algorithm",
  "X-Amz-Credential",
  "X-Amz-Date",
  "X-Amz-Expires",
  "X-Amz-Security-Token",
  "X-Amz-Signature",
  "X-Goog-Algorithm",
  "X-Goog-Credential",
  "X-Goog-Date",
  "X-Goog-Expires",
  "X-Goog-Signature",
  "auth",
  "expires",
  "key",
  "kid",
  "policy",
  "se",
  "sig",
  "signature",
  "sp",
  "st",
  "sv",
  "token",
]);

function isSignedMediaQueryKey(key: string): boolean {
  const normalized = key.toLowerCase();
  return (
    SIGNED_MEDIA_QUERY_KEYS.has(key) ||
    SIGNED_MEDIA_QUERY_KEYS.has(normalized) ||
    [...SIGNED_MEDIA_QUERY_KEYS].some(
      (signed) => signed.toLowerCase() === normalized
    )
  );
}

const TRACKING_QUERY_KEYS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "_",
  "ref",
  "ref_src",
  "ref_url",
  "si",
  "source",
  "spm",
]);

const RESIZE_QUERY_KEYS = new Set([
  "auto",
  "crop",
  "dpr",
  "fit",
  "format",
  "h",
  "height",
  "name",
  "q",
  "quality",
  "resize",
  "s",
  "size",
  "w",
  "width",
]);

const BLOCKED_IMAGE_URLS = new Set(["https://huggingnews.com/og-image.png"]);
const AGGREGATOR_CARD_HOSTS = new Set(["huggingnews.com", "marketbrief.now"]);

const ENTITY_NAMES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
};

function isUnicodeScalarValue(codePoint: number): boolean {
  return (
    Number.isSafeInteger(codePoint) &&
    codePoint >= 0 &&
    codePoint <= MAX_UNICODE_CODE_POINT &&
    (codePoint < FIRST_SURROGATE || codePoint > LAST_SURROGATE)
  );
}

function decodeNumericEntity(
  whole: string,
  digits: string,
  radix: 10 | 16
): string {
  const codePoint = Number.parseInt(digits, radix);
  if (!isUnicodeScalarValue(codePoint)) return whole;
  try {
    return String.fromCodePoint(codePoint);
  } catch {
    return whole;
  }
}

export function decodeUrlEntities(value: string): string {
  let output = value.trim();
  for (let pass = 0; pass < MAX_ENTITY_PASSES; pass++) {
    const next = output
      .replace(/&#(\d+);/g, (whole, decimal: string) =>
        decodeNumericEntity(whole, decimal, 10)
      )
      .replace(/&#x([0-9a-f]+);/gi, (whole, hexadecimal: string) =>
        decodeNumericEntity(whole, hexadecimal, 16)
      )
      .replace(/&([a-z]+);/gi, (whole, name: string) => {
        return ENTITY_NAMES[name.toLowerCase()] ?? whole;
      });
    if (next === output) break;
    output = next;
  }
  return output;
}

function parseIpv4(hostname: string): number[] | null {
  const match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return null;
  const octets = match.slice(1).map((part) => Number(part));
  return octets.every(
    (part) => Number.isInteger(part) && part >= 0 && part <= 255
  )
    ? octets
    : null;
}

function parseIpv6(hostname: string): number[] | null {
  let value = hostname.toLowerCase();
  if (value.includes("%")) return null;

  if (value.includes(".")) {
    const lastColon = value.lastIndexOf(":");
    if (lastColon < 0) return null;
    const ipv4 = parseIpv4(value.slice(lastColon + 1));
    if (!ipv4) return null;
    const high = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const low = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (
    (halves.length === 1 && missing !== 0) ||
    (halves.length === 2 && missing < 1) ||
    [...left, ...right].some((part) => !/^[0-9a-f]{1,4}$/i.test(part))
  ) {
    return null;
  }
  const groups = [
    ...left,
    ...Array.from({ length: halves.length === 2 ? missing : 0 }, () => "0"),
    ...right,
  ].map((part) => Number.parseInt(part, 16));
  return groups.length === 8 && groups.every(Number.isInteger) ? groups : null;
}

function isPrivateIpv4(hostname: string): boolean {
  const octets = parseIpv4(hostname);
  if (!octets) return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname);
  const [a, b, c] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isPrivateIpv6(hostname: string): boolean {
  const groups = parseIpv6(hostname);
  if (!groups) return false;
  const [first, second] = groups;
  const isUnspecified = groups.every((group) => group === 0);
  const isLoopback =
    groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1;
  const isIpv4Compatible = groups.slice(0, 6).every((group) => group === 0);
  const isIpv4Mapped =
    groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  const isIpv4Translated =
    groups.slice(0, 4).every((group) => group === 0) &&
    groups[4] === 0xffff &&
    groups[5] === 0;
  const isNat64 = first === 0x64 && second === 0xff9b;
  const isUla = (first & 0xfe00) === 0xfc00;
  const isLinkLocal = (first & 0xffc0) === 0xfe80;
  const isMulticast = (first & 0xff00) === 0xff00;
  const isDocumentation = first === 0x2001 && second === 0x0db8;
  const isBenchmarking = first === 0x2001 && second === 0x0002;
  const isDiscard =
    first === 0x0100 && groups.slice(1, 4).every((group) => group === 0);
  const isOrchid = first === 0x2001 && second >= 0x0010 && second <= 0x002f;
  const isSixToFour = first === 0x2002;
  const isTeredo = first === 0x2001 && second === 0x0000;

  return (
    isUnspecified ||
    isLoopback ||
    isIpv4Compatible ||
    isIpv4Mapped ||
    isIpv4Translated ||
    isNat64 ||
    isUla ||
    isLinkLocal ||
    isMulticast ||
    isDocumentation ||
    isBenchmarking ||
    isDiscard ||
    isOrchid ||
    isSixToFour ||
    isTeredo
  );
}

export function isPrivateHostname(rawHostname: string): boolean {
  const hostname = rawHostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".home") ||
    hostname.endsWith(".lan")
  ) {
    return true;
  }
  if (hostname.includes(":")) {
    return !parseIpv6(hostname) || isPrivateIpv6(hostname);
  }
  return isPrivateIpv4(hostname);
}

function removeQueryKeys(url: URL, keys: Set<string>): void {
  for (const key of [...url.searchParams.keys()]) {
    const normalized = key.toLowerCase();
    if (
      (keys.has(normalized) || normalized.startsWith("utm_")) &&
      !isSignedMediaQueryKey(normalized)
    ) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();
}

const STORY_MEDIA_HOSTS = new Set([
  "static.marketbrief.now",
  "static.huggingnews.com",
]);

export function withStoryMediaSuffix(url: URL): void {
  if (url.hostname.toLowerCase() !== "static.marketbrief.now") return;
  if (!url.pathname.startsWith("/story-media/")) return;
  const last = url.pathname.split("/").pop() ?? "";
  if (last && !last.includes(".")) url.pathname += "-large.jpg";
}

function withFtImageSource(url: URL, source: string | null): void {
  if (url.hostname.toLowerCase() !== "images.ft.com") return;
  if (!url.pathname.startsWith("/v3/image/")) return;
  const fallback = url.pathname.includes("cms-image-bucket")
    ? "nar-cms"
    : "next-article";
  url.searchParams.set("source", source || fallback);
  url.searchParams.sort();
}

const MEMO_MAX_ENTRIES = 4096;
const MEMO_MAX_KEY_LENGTH = 512;
const canonicalMediaUrls = new Map<string, string | null>();
const mediaIdentityKeys = new Map<string, string | null>();

function memoized(
  cache: Map<string, string | null>,
  key: string,
  compute: () => string | null
): string | null {
  if (key.length > MEMO_MAX_KEY_LENGTH) return compute();
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const value = compute();
  if (cache.size >= MEMO_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
  return value;
}

export function canonicalizeMediaUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return memoized(canonicalMediaUrls, raw, () => computeCanonicalMediaUrl(raw));
}

function computeCanonicalMediaUrl(raw: string): string | null {
  const decoded = decodeUrlEntities(raw);
  if (!decoded || decoded.length > MAX_MEDIA_URL_LENGTH) return null;

  let parsed: URL;
  try {
    parsed = new URL(decoded);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username || parsed.password || !parsed.hostname) return null;
  const defaultPort = parsed.protocol === "https:" ? "443" : "80";
  if (parsed.port && parsed.port !== defaultPort) return null;
  if (isPrivateHostname(parsed.hostname)) return null;

  parsed.hash = "";
  withStoryMediaSuffix(parsed);
  const ftSource = parsed.searchParams.get("source");
  removeQueryKeys(parsed, TRACKING_QUERY_KEYS);
  withFtImageSource(parsed, ftSource);
  const normalized = parsed.toString();
  return normalized.length <= MAX_MEDIA_URL_LENGTH ? normalized : null;
}

export function canonicalizeMediaImageUrl(raw: unknown): string | null {
  const url = canonicalizeMediaUrl(raw);
  return url && !isGenericImageUrl(url) && isRelevantMedia(rateImageUrl(url))
    ? url
    : null;
}

export function mediaIdentityKey(
  type: MediaType,
  canonicalUrl: string
): string | null {
  return memoized(mediaIdentityKeys, `${type} ${canonicalUrl}`, () =>
    computeMediaIdentityKey(type, canonicalUrl)
  );
}

function computeMediaIdentityKey(
  type: MediaType,
  canonicalUrl: string
): string | null {
  const url = canonicalizeMediaUrl(canonicalUrl);
  if (!url) return null;
  const parsed = new URL(url);
  let host = parsed.hostname.toLowerCase();
  let pathname = parsed.pathname;
  const photon = /^i[0-3]\.wp\.com$/.test(host)
    ? pathname.match(/^\/([^/]+\.[^/]+)(\/.+)$/)
    : null;
  if (photon) {
    host = photon[1].toLowerCase();
    pathname = photon[2];
  }
  if (STORY_MEDIA_HOSTS.has(host) && pathname.startsWith("/story-media/")) {
    host = "static.huggingnews.com";
    if (type === "image")
      pathname = pathname.replace(/-large(?=\.[^/.]+$)/i, "");
    const mediaKey =
      type === "image"
        ? pathname.match(
            /^\/story-media\/\d+\/([A-Za-z0-9_-]{15})(?:\.[^/.]+)?$/
          )
        : null;
    if (mediaKey) {
      host = "pbs.twimg.com";
      pathname = `/media/${mediaKey[1]}`;
    }
  }
  if (type === "image") {
    pathname = pathname
      .replace(/[.:@](?:orig|large|medium|small|thumb|\d+x\d+)$/i, "")
      .replace(/-(?:\d{2,5}x\d{2,5}|scaled)(?=\.[^/.]+$)/i, "")
      .replace(
        /[._-](?:width|resize|resized|size)[-_]?\d+(?:x\d+)?(?=\.[^/.]+$)/i,
        ""
      )
      .replace(/\.(?:jpe?g|png|webp|gif|avif|svg)$/i, "");
  }
  removeQueryKeys(parsed, RESIZE_QUERY_KEYS);
  const port = parsed.port && !photon ? `:${parsed.port}` : "";
  return `${host}${port}${pathname}${parsed.search}`;
}

export function isGenericImageUrl(url: string): boolean {
  if (BLOCKED_IMAGE_URLS.has(url)) return true;
  let pathname: string;
  let hostname: string;
  try {
    const parsed = new URL(url);
    pathname = parsed.pathname.toLowerCase();
    hostname = parsed.hostname.toLowerCase();
  } catch {
    return true;
  }
  if (
    AGGREGATOR_CARD_HOSTS.has(hostname.replace(/^www\./, "")) &&
    pathname.startsWith("/og/")
  ) {
    return true;
  }
  if (
    hostname === "pbs.twimg.com" &&
    /^\/profile_(?:images|banners)\//.test(pathname)
  ) {
    return true;
  }
  if (/^\/(?:.+\/)?(?:avatars?|profile_images)\//.test(pathname)) return true;
  if (
    /(^|\.)techmeme\.com$/.test(hostname) &&
    /\/techmeme_sq\d+/.test(pathname)
  ) {
    return true;
  }
  let filename: string;
  try {
    filename = decodeURIComponent(pathname.split("/").pop() ?? "");
  } catch {
    return true;
  }
  filename = filename.replace(/\.[a-z0-9]+$/, "").replace(/[._@-]+/g, "-");
  return /(^|-)(logo|favicon|site-icon|icon|avatar|placeholder|default|default-image|og-image|brand|brandmark|wordmark|spacer|pixel|blank)(-|$)/.test(
    filename
  );
}

export const MIN_STORY_IMAGE_SIDE = 400;

export function imageSizeHint(
  url: string
): { width: number; height: number } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const suffix = parsed.pathname.match(
    /[-_.@](\d{2,5})x(\d{2,5})(?=\.[^/.]+$|$)/
  );
  if (suffix) return { width: Number(suffix[1]), height: Number(suffix[2]) };
  const side = (...keys: string[]) => {
    for (const key of keys) {
      const value = Number(parsed.searchParams.get(key));
      if (Number.isInteger(value) && value > 0) return value;
    }
    return null;
  };
  const width = side("w", "width");
  const height = side("h", "height");
  const dpr = Number(parsed.searchParams.get("dpr"));
  const scale = Math.max(1, dpr || 1);
  const only = width ?? height;
  if (only === null) return null;
  return {
    width: (width ?? only) * scale,
    height: (height ?? only) * scale,
  };
}

export function storyImageIssue(
  url: string | null | undefined,
  size?: { width: number; height: number } | null
): "missing" | "generic" | "too_small" | null {
  if (!url) return "missing";
  if (isGenericImageUrl(url)) return "generic";
  const known = size ?? imageSizeHint(url);
  if (known && Math.min(known.width, known.height) < MIN_STORY_IMAGE_SIDE) {
    return "too_small";
  }
  return null;
}

export function isGeneratedOgCard(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    const parts = pathname.split("/");
    return (
      parts.includes("og") ||
      parts.some((part) =>
        /og[-_]?(image|card)|opengraph[-_]?image/.test(part)
      ) ||
      host === "opengraph.githubassets.com" ||
      (host === "cdn-thumbnails.huggingface.co" &&
        pathname.startsWith("/social-thumbnails/")) ||
      isSiteShareCard(url) ||
      /(?:\/|%2f)post_preview(?:\/|%2f)/.test(pathname)
    );
  } catch {
    return false;
  }
}

function isImageHostUpload(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "imgur.com" || host.endsWith(".imgur.com");
  } catch {
    return false;
  }
}

const CARD_TIER = 2;

function imageTier(url: string): number {
  if (isImageHostUpload(url)) return 1;
  return isGeneratedOgCard(url) ? CARD_TIER : 0;
}

function pictureTier(asset: {
  type: string;
  url: string;
  poster_url?: string | null;
}): number | null {
  if (asset.type === "image") return imageTier(asset.url);
  return asset.poster_url ? imageTier(asset.poster_url) : null;
}

export function withoutFallbackImages<
  T extends { type: string; url: string; poster_url?: string | null },
>(assets: readonly T[]): T[] {
  const pictured = assets
    .map(pictureTier)
    .filter((tier): tier is number => tier !== null);
  if (pictured.length === 0) return [...assets];
  const best = Math.min(...pictured);
  const rank = (asset: T) => pictureTier(asset) ?? 0;
  let cardKept = false;
  return assets
    .filter((asset) => {
      if (asset.type !== "image" || imageTier(asset.url) > best) {
        return asset.type !== "image";
      }
      if (best !== CARD_TIER) return true;
      if (cardKept) return false;
      cardKept = true;
      return true;
    })
    .sort((a, b) => rank(a) - rank(b));
}

function normalizeCandidate(
  candidate: MediaCandidate,
  context: MediaRatingContext
): { asset: MediaAsset; score: number } | null {
  const url = canonicalizeMediaUrl(candidate.url);
  if (!url) return null;
  if (candidate.type === "image") {
    if (isGenericImageUrl(url)) return null;
    const rating = rateImageUrl(url, context);
    return isRelevantMedia(rating)
      ? { asset: { type: "image", url }, score: rating.score }
      : null;
  }
  if (candidate.type !== "video") return null;
  const rating = rateVideoUrl(url);
  if (!isRelevantMedia(rating)) return null;

  const poster = canonicalizeMediaUrl(candidate.poster_url);
  const keepPoster =
    poster &&
    !isGenericImageUrl(poster) &&
    isRelevantMedia(rateImageUrl(poster, context));
  return {
    asset: keepPoster
      ? { type: "video", url, poster_url: poster }
      : { type: "video", url },
    score: rating.score,
  };
}

function candidatePriority(candidate: MediaCandidate): number {
  return typeof candidate.priority === "number" &&
    Number.isFinite(candidate.priority)
    ? candidate.priority
    : 100;
}

function assetIdentity(asset: MediaAsset): string {
  return `${asset.type}:${mediaIdentityKey(asset.type, asset.url) ?? asset.url}`;
}

export interface BuildMediaOptions {
  articleUrls?: readonly unknown[];
}

const IMAGE_EXTENSION = /\.(?:jpe?g|png|webp|gif|avif|svg)$/i;

function hasImageExtension(url: string): boolean {
  return IMAGE_EXTENSION.test(new URL(url).pathname);
}

function articleIdentities(urls: readonly unknown[] = []): Set<string> {
  const identities = new Set<string>();
  for (const raw of urls) {
    const url = canonicalizeMediaUrl(raw);
    if (!url) continue;
    const imageKey = mediaIdentityKey("image", url);
    identities.add(
      `${hasImageExtension(url) ? "image" : "page-image"}:${imageKey}`
    );
    identities.add(`video:${mediaIdentityKey("video", url)}`);
  }
  return identities;
}

function isArticleImage(url: string, articles: Set<string>): boolean {
  const key = mediaIdentityKey("image", url);
  return (
    articles.has(`image:${key}`) ||
    (!hasImageExtension(url) && articles.has(`page-image:${key}`))
  );
}

function withoutArticle(
  asset: MediaAsset,
  articles: Set<string>
): MediaAsset | null {
  if (asset.type === "image" && isArticleImage(asset.url, articles)) {
    return null;
  }
  if (asset.type === "video" && articles.has(assetIdentity(asset))) {
    return null;
  }
  if (
    asset.type === "video" &&
    asset.poster_url &&
    isArticleImage(asset.poster_url, articles)
  ) {
    return { type: "video", url: asset.url };
  }
  return asset;
}

interface RankedCandidate {
  asset: MediaAsset;
  score: number;
  priority: number;
  order: number;
}

function compareCandidates(a: RankedCandidate, b: RankedCandidate): number {
  const urlOrder =
    a.asset.url < b.asset.url ? -1 : a.asset.url > b.asset.url ? 1 : 0;
  return (
    b.score - a.score ||
    a.priority - b.priority ||
    a.order - b.order ||
    (a.asset.type === b.asset.type ? 0 : a.asset.type === "image" ? -1 : 1) ||
    urlOrder
  );
}

export function buildMediaManifest(
  candidates: readonly MediaCandidate[] = [],
  options: BuildMediaOptions = {}
): MediaManifest {
  const articles = articleIdentities(options.articleUrls);
  const context = { articleUrls: options.articleUrls };
  const normalized = candidates
    .map((candidate, order) => {
      const normal = normalizeCandidate(candidate, context);
      const asset = normal && withoutArticle(normal.asset, articles);
      return normal && asset
        ? {
            asset,
            score: normal.score,
            priority: candidatePriority(candidate),
            order,
          }
        : null;
    })
    .filter((entry): entry is RankedCandidate => entry !== null);
  normalized.sort(compareCandidates);

  const ranked: RankedCandidate[] = [];
  const byIdentity = new Map<string, number>();
  for (const entry of normalized) {
    const identity = assetIdentity(entry.asset);
    const existingIndex = byIdentity.get(identity);
    if (existingIndex !== undefined) {
      const existing = ranked[existingIndex];
      if (
        entry.asset.type === "video" &&
        existing.asset.type === "video" &&
        !existing.asset.poster_url &&
        entry.asset.poster_url
      ) {
        existing.asset = {
          ...existing.asset,
          poster_url: entry.asset.poster_url,
        };
      }
      continue;
    }
    byIdentity.set(identity, ranked.length);
    ranked.push(entry);
  }

  const posterIdentities = new Set(
    ranked
      .map(({ asset }) =>
        asset.type === "video" && asset.poster_url
          ? mediaIdentityKey("image", asset.poster_url)
          : null
      )
      .filter((identity): identity is string => identity !== null)
  );
  const assets = withoutFallbackImages(ranked.map(({ asset }) => asset))
    .filter((asset) => {
      if (asset.type !== "image") return true;
      return !posterIdentities.has(mediaIdentityKey("image", asset.url) ?? "");
    })
    .slice(0, MAX_MEDIA_ASSETS);

  return { version: MEDIA_MANIFEST_VERSION, assets };
}

function emptyManifest(): MediaManifest {
  return { version: MEDIA_MANIFEST_VERSION, assets: [] };
}

function legacyImageUrlFor(
  raw: unknown,
  options: BuildMediaOptions
): string | null {
  return typeof raw === "string"
    ? firstImageUrl(buildMediaManifest([{ type: "image", url: raw }], options))
    : null;
}

function mergeLegacyImage(
  manifest: MediaManifest,
  legacyImageUrl: unknown,
  options: BuildMediaOptions
): MediaManifest {
  if (
    manifest.assets.some(
      (asset) =>
        asset.type === "image" ||
        (asset.type === "video" && Boolean(asset.poster_url))
    )
  ) {
    return manifest;
  }
  const legacy = legacyImageUrlFor(legacyImageUrl, options);
  if (!legacy) return manifest;
  return buildMediaManifest(
    [...manifest.assets, { type: "image", url: legacy, priority: -1 }],
    options
  );
}

function assetToCandidate(value: unknown): MediaCandidate | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const type = record.type ?? record.kind;
  const url = record.url ?? record.src ?? record.contentUrl;
  if (typeof type !== "string" || typeof url !== "string") return null;
  if (type !== "image" && type !== "video") return null;
  const poster = record.poster_url ?? record.posterUrl ?? record.thumbnail_url;
  return {
    type,
    url,
    ...(typeof poster === "string" ? { poster_url: poster } : {}),
  };
}

export function parseMediaManifest(
  raw: unknown,
  legacyImageUrl?: unknown,
  articleUrl?: unknown
): MediaManifest {
  const options = { articleUrls: [articleUrl] };
  let value = raw;
  if (typeof raw === "string") {
    if (!raw.trim() || raw.length > MAX_MEDIA_MANIFEST_JSON_LENGTH) {
      return mergeLegacyImage(emptyManifest(), legacyImageUrl, options);
    }
    try {
      value = JSON.parse(raw);
    } catch {
      return mergeLegacyImage(emptyManifest(), legacyImageUrl, options);
    }
  }

  let candidates: MediaCandidate[] = [];
  if (Array.isArray(value)) {
    candidates = value
      .map(assetToCandidate)
      .filter((candidate): candidate is MediaCandidate => candidate !== null);
  } else if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const version = record.version;
    if (
      (version === undefined || version === MEDIA_MANIFEST_VERSION) &&
      Array.isArray(record.assets)
    ) {
      candidates = record.assets
        .map(assetToCandidate)
        .filter((candidate): candidate is MediaCandidate => candidate !== null);
    }
  }

  const manifest = buildMediaManifest(candidates, options);
  return mergeLegacyImage(manifest, legacyImageUrl, options);
}

export function serializeMediaManifest(
  manifest: MediaManifest | null | undefined
): string {
  const candidates = Array.isArray(manifest?.assets) ? manifest.assets : [];
  return JSON.stringify(buildMediaManifest(candidates));
}

export function firstImageUrl(
  manifest: MediaManifest | null | undefined
): string | null {
  return (
    manifest?.assets.find(
      (asset): asset is Extract<MediaAsset, { type: "image" }> =>
        asset.type === "image"
    )?.url ?? null
  );
}

export function primaryThumbnailUrl(
  manifest: MediaManifest | null | undefined,
  legacyImageUrl?: unknown,
  articleUrl?: unknown
): string | null {
  const options = { articleUrls: [articleUrl] };
  const usable = buildMediaManifest(
    Array.isArray(manifest?.assets) ? manifest.assets : [],
    options
  );
  const primary = usable.assets[0];
  if (primary?.type === "image") return canonicalizeMediaImageUrl(primary.url);
  if (primary?.type === "video" && primary.poster_url) {
    return canonicalizeMediaImageUrl(primary.poster_url);
  }
  return firstImageUrl(usable) ?? legacyImageUrlFor(legacyImageUrl, options);
}

export function boundedPublicManifest(
  manifest: MediaManifest,
  maxAssets = MAX_PUBLIC_MEDIA_ASSETS
): MediaManifest | undefined {
  const normalized = buildMediaManifest(
    Array.isArray(manifest.assets) ? manifest.assets : []
  );
  const assets = normalized.assets
    .filter(
      (asset) =>
        asset.url.length <= MAX_PUBLIC_MEDIA_URL_LENGTH &&
        (asset.type !== "video" ||
          !asset.poster_url ||
          asset.poster_url.length <= MAX_PUBLIC_MEDIA_URL_LENGTH)
    )
    .slice(0, Math.max(0, Math.min(maxAssets, MAX_MEDIA_ASSETS)));
  const hasVideo = assets.some((asset) => asset.type === "video");
  const imageCount = assets.filter((asset) => asset.type === "image").length;
  if (!hasVideo && imageCount < 2) return undefined;
  return { version: MEDIA_MANIFEST_VERSION, assets };
}

export interface PublicStoryMedia {
  image_url: string | null;
  media_manifest?: MediaManifest;
}

function computePublicStoryMedia(
  rawManifest: unknown,
  legacyImageUrl: unknown,
  articleUrl: unknown
): PublicStoryMedia {
  const manifest = parseMediaManifest(rawManifest, legacyImageUrl, articleUrl);
  const exposed = boundedPublicManifest(manifest);
  const imageUrl = canonicalizeMediaImageUrl(
    primaryThumbnailUrl(manifest, legacyImageUrl, articleUrl)
  );
  return {
    image_url:
      imageUrl && imageUrl.length <= MAX_PUBLIC_MEDIA_URL_LENGTH
        ? imageUrl
        : null,
    ...(exposed ? { media_manifest: exposed } : {}),
  };
}

function copyPublicStoryMedia(media: PublicStoryMedia): PublicStoryMedia {
  return {
    image_url: media.image_url,
    ...(media.media_manifest
      ? {
          media_manifest: {
            version: media.media_manifest.version,
            assets: media.media_manifest.assets.map((asset) => ({ ...asset })),
          },
        }
      : {}),
  };
}

const STORY_MEDIA_MEMO_MAX_ENTRIES = 2048;
const STORY_MEDIA_MEMO_MAX_KEY_LENGTH = 8192;
const publicStoryMediaByRow = new Map<string, PublicStoryMedia>();

export function publicStoryMedia(
  rawManifest: unknown,
  legacyImageUrl: unknown,
  articleUrl: unknown
): PublicStoryMedia {
  const key = JSON.stringify([rawManifest, legacyImageUrl, articleUrl]);
  if (key.length > STORY_MEDIA_MEMO_MAX_KEY_LENGTH) {
    return computePublicStoryMedia(rawManifest, legacyImageUrl, articleUrl);
  }
  const hit = publicStoryMediaByRow.get(key);
  if (hit) return copyPublicStoryMedia(hit);
  const media = computePublicStoryMedia(
    rawManifest,
    legacyImageUrl,
    articleUrl
  );
  if (publicStoryMediaByRow.size >= STORY_MEDIA_MEMO_MAX_ENTRIES) {
    const oldest = publicStoryMediaByRow.keys().next().value;
    if (oldest !== undefined) publicStoryMediaByRow.delete(oldest);
  }
  publicStoryMediaByRow.set(key, copyPublicStoryMedia(media));
  return media;
}

function parseAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const pattern = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null = pattern.exec(tag);
  while (match !== null) {
    attributes[match[1].toLowerCase()] = decodeUrlEntities(
      match[2] ?? match[3] ?? match[4] ?? ""
    );
    match = pattern.exec(tag);
  }
  return attributes;
}

function firstUrl(value: unknown, depth = 0): string | undefined {
  if (depth > 4) return undefined;
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = firstUrl(entry, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of [
      "url",
      "src",
      "contentUrl",
      "embedUrl",
      "thumbnailUrl",
      "image",
    ]) {
      const found = firstUrl(record[key], depth + 1);
      if (found) return found;
    }
  }
  return undefined;
}

function typeNames(value: Record<string, unknown>): string[] {
  const raw = value["@type"] ?? value.type;
  const normalize = (entry: string): string => {
    const trimmed = entry.trim().toLowerCase();
    const qualified = trimmed.match(/(?:^|[/#:])([a-z0-9]+)$/);
    return qualified?.[1] ?? trimmed;
  };
  if (typeof raw === "string") return [normalize(raw)];
  if (Array.isArray(raw)) {
    return raw
      .filter((entry): entry is string => typeof entry === "string")
      .map(normalize);
  }
  return [];
}

const JSON_LD_PEOPLE_KEYS = new Set([
  "author",
  "creator",
  "editor",
  "contributor",
  "publisher",
  "sponsor",
  "logo",
]);

function collectJsonLdMedia(
  value: unknown,
  candidates: MediaCandidate[],
  depth = 0,
  budget = { count: 0 }
): void {
  if (depth > MAX_JSON_LD_DEPTH || budget.count >= MAX_JSON_LD_NODES) return;
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectJsonLdMedia(entry, candidates, depth + 1, budget);
      if (budget.count >= MAX_JSON_LD_NODES) break;
    }
    return;
  }
  if (!value || typeof value !== "object") return;
  budget.count++;
  const record = value as Record<string, unknown>;
  const names = typeNames(record);
  const isVideo = names.some((name) =>
    ["videoobject", "video", "newsmediaobject", "mediaobject"].includes(name)
  );
  const isImageObject = names.some((name) =>
    ["imageobject", "image"].includes(name)
  );
  const isArticle = names.some((name) =>
    ["newsarticle", "article"].includes(name)
  );
  const isImage = isImageObject || isArticle;

  if (isVideo) {
    const videoUrl = firstUrl(
      record.contentUrl ?? record.embedUrl ?? record.url ?? record.videoUrl
    );
    if (videoUrl) {
      candidates.push({
        type: "video",
        url: videoUrl,
        poster_url: firstUrl(
          record.thumbnailUrl ??
            record.thumbnail_url ??
            record.posterUrl ??
            record.image
        ),
        priority: 30,
      });
    }
  } else if (isImage) {
    const imageUrl = isImageObject
      ? firstUrl(
          record.contentUrl ?? record.url ?? record.image ?? record.thumbnailUrl
        )
      : firstUrl(record.image ?? record.thumbnailUrl);
    const articleUrl = isArticle
      ? firstUrl(record.url ?? record["@id"])
      : undefined;
    if (
      imageUrl &&
      canonicalizeMediaUrl(imageUrl) !== canonicalizeMediaUrl(articleUrl)
    ) {
      candidates.push({ type: "image", url: imageUrl, priority: 30 });
    }
  }

  for (const [key, child] of Object.entries(record)) {
    if (key === "url" || key === "contentUrl" || key === "embedUrl") continue;
    if (JSON_LD_PEOPLE_KEYS.has(key)) continue;
    collectJsonLdMedia(child, candidates, depth + 1, budget);
    if (budget.count >= MAX_JSON_LD_NODES) break;
  }
}

function videoTagCandidates(html: string): MediaCandidate[] {
  const candidates: MediaCandidate[] = [];
  const blocks = html.match(/<video\b[\s\S]*?<\/video\s*>/gi) ?? [];
  for (const block of blocks) {
    const openTag = block.match(/<video\b[^>]*>/i)?.[0] ?? "";
    const videoAttributes = parseAttributes(openTag);
    const poster = videoAttributes.poster;
    const add = (url: string | undefined, typeHint: string | undefined) => {
      if (!url) return;
      const hint = typeHint?.trim().toLowerCase() ?? "";
      const type =
        hint === "image" ||
        hint.startsWith("image/") ||
        IMAGE_EXTENSION.test(url.split(/[?#]/)[0])
          ? "image"
          : "video";
      candidates.push({
        type,
        url,
        poster_url: poster,
        priority: type === "video" ? 50 : 60,
      });
    };
    add(videoAttributes.src, videoAttributes.type);
    for (const sourceTag of block.match(/<source\b[^>]*>/gi) ?? []) {
      const attrs = parseAttributes(sourceTag);
      add(attrs.src, attrs.type);
    }
  }
  return candidates;
}

export function parseMediaMetadata(html: string): MediaCandidate[] {
  const candidates: MediaCandidate[] = [];
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  let imageOrder = 0;
  let videoOrder = 0;
  let videoPoster: string | undefined;

  for (const tag of metaTags) {
    const attrs = parseAttributes(tag);
    const key = (
      attrs.property ??
      attrs.name ??
      attrs.itemprop ??
      ""
    ).toLowerCase();
    const content = attrs.content;
    if (!key || !content) continue;
    if (["og:video:poster", "twitter:player:poster"].includes(key)) {
      videoPoster = content;
      continue;
    }
    if (
      [
        "og:image",
        "og:image:url",
        "og:image:secure_url",
        "twitter:image",
        "twitter:image:src",
      ].includes(key)
    ) {
      candidates.push({
        type: "image",
        url: content,
        priority: 10 + imageOrder++ / 1000,
      });
    }
    if (
      [
        "og:video",
        "og:video:url",
        "og:video:secure_url",
        "twitter:player:stream",
        "twitter:player",
      ].includes(key)
    ) {
      candidates.push({
        type: "video",
        url: content,
        ...(videoPoster ? { poster_url: videoPoster } : {}),
        priority: 40 + videoOrder++ / 1000,
      });
    }
  }

  candidates.push(...videoTagCandidates(html));

  const scriptPattern =
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi;
  let script: RegExpExecArray | null = scriptPattern.exec(html);
  let scriptCount = 0;
  while (script !== null && scriptCount < 8) {
    scriptCount++;
    try {
      collectJsonLdMedia(JSON.parse(script[1]), candidates);
    } catch {}
    script = scriptPattern.exec(html);
  }

  const firstImage = candidates
    .filter((candidate) => candidate.type === "image")
    .map((candidate) => buildMediaManifest([candidate]).assets[0]?.url)
    .find((url): url is string => Boolean(url));
  const explicitPoster = videoPoster
    ? buildMediaManifest([{ type: "image", url: videoPoster, priority: 0 }])
        .assets[0]?.url
    : undefined;
  for (const candidate of candidates) {
    if (candidate.type === "video" && !candidate.poster_url) {
      candidate.poster_url = explicitPoster ?? firstImage;
    }
  }
  return candidates.filter(
    (candidate) =>
      candidate.type !== "image" || candidate.url !== explicitPoster
  );
}

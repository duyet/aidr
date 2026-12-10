/**
 * Media rating: how likely a collected image or video shows the story.
 *
 * A manifest is built from whatever a feed or an article page names: the
 * lead image, but also author headshots, publisher logos, the site's default
 * share image, ad players and files that are not media at all. Each candidate
 * gets a score from 0 to 1 out of its URL alone. Nothing is fetched and no
 * model is called, so the same rule runs at ingest and on every read of a
 * stored row. Below MEDIA_RELEVANCE_THRESHOLD a candidate is not story media.
 *
 * Measured on 5,010 published stories (2026-10-15 to 12-11): see
 * ALGORITHM.md "Media rating".
 */

export const MEDIA_RELEVANCE_THRESHOLD = 0.5;

/** A clean candidate. Every rule below only takes away from it, so two
 * candidates without a finding keep their collected order. */
const BASE_SCORE = 0.8;

export type MediaRatingReason =
  | "unparseable"
  | "tracker_host"
  | "avatar_host"
  | "ad_player_host"
  | "logo_directory"
  | "site_mark"
  | "site_default_name"
  | "tiny"
  | "small"
  | "small_square"
  | "person_marker"
  | "vector"
  | "not_a_video_file"
  | "unknown_video_shape";

export interface MediaRating {
  /** 0 to 1, in steps of 0.05. */
  score: number;
  reasons: MediaRatingReason[];
}

export interface MediaRatingContext {
  /** The story's own page URLs. An image named after the site is its mark. */
  articleUrls?: readonly unknown[];
}

/** Hosts that serve counters, ads and open-tracking pixels, never a picture
 * of a story. Matched on the host or any parent domain. */
const TRACKER_HOSTS = [
  "doubleclick.net",
  "googlesyndication.com",
  "google-analytics.com",
  "googletagmanager.com",
  "scorecardresearch.com",
  "quantserve.com",
  "amazon-adsystem.com",
  "adnxs.com",
  "taboola.com",
  "outbrain.com",
  "pixel.wp.com",
  "stats.wp.com",
  "feeds.feedburner.com",
  "list-manage.com",
];

/** Gravatar serves the author's or the blog's avatar. */
const AVATAR_HOSTS = ["gravatar.com"];

/** Players that fill an article with sponsored or "recommended" clips. */
const AD_PLAYER_HOSTS = [
  "ex.co",
  "connatix.com",
  "primis.tech",
  "anyclip.com",
  "vidazoo.com",
  "aniview.com",
];

/** Hosts whose URL is a player or a stream without a file extension. */
const VIDEO_PLAYER_HOSTS = [
  "youtube.com",
  "youtube-nocookie.com",
  "youtu.be",
  "vimeo.com",
  "volume.vox-cdn.com",
  "stream.mux.com",
  "cloudflarestream.com",
  "videodelivery.net",
  "video.twimg.com",
  "wistia.com",
  "wistia.net",
  "loom.com",
  "brightcove.net",
  "jwplatform.com",
  "jwplayer.com",
  "dailymotion.com",
  "twitch.tv",
];

const VIDEO_FILE = /\.(?:mp4|m4v|webm|mov|m3u8|mpd|ogv)$/i;
/** A file extension that is not a video: a document, data or an image. */
const OTHER_FILE =
  /\.(?:json|md|txt|pdf|html?|xml|zip|gz|tar|csv|js|css|jpe?g|png|webp|gif|avif|svg)$/i;

/** Words a file name is made of when it is the site's fallback image. */
const DEFAULT_NAME_TOKENS = new Set([
  "home",
  "homepage",
  "default",
  "fallback",
  "generic",
  "sitewide",
  "monogram",
]);

/** A file named only for where it is shown is the site's share image. */
const SHARE_NAME_TOKENS = new Set(["og", "social", "share", "meta"]);

/** Words that say nothing about which site or story an image belongs to. */
const NEUTRAL_NAME_TOKENS = new Set([
  "the",
  "amp",
  "og",
  "social",
  "share",
  "card",
  "image",
  "img",
  "square",
  "meta",
]);

const HOST_NOISE_LABELS = new Set([
  "www",
  "blog",
  "blogs",
  "news",
  "cdn",
  "static",
  "assets",
  "images",
  "image",
  "media",
  "uploads",
]);

function parse(url: unknown): URL | null {
  if (typeof url !== "string") return null;
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function hostMatches(hostname: string, domains: readonly string[]): boolean {
  return domains.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
  );
}

function decoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Both sides only when the URL states both: `photo-96x96.png` or
 * `?w=300&h=200`. One side alone bounds the shorter side from above. */
function statedSize(url: URL): { short: number; square: boolean } | null {
  // Two digits a side, so an aspect name such as `16x9` is not a size.
  const suffix = url.pathname.match(/[-_.@](\d{2,5})x(\d{2,5})(?=\.[^/.]+$|$)/);
  if (suffix) {
    const width = Number(suffix[1]);
    const height = Number(suffix[2]);
    return { short: Math.min(width, height), square: width === height };
  }
  const side = (...keys: string[]): number | null => {
    for (const key of keys) {
      const value = Number(url.searchParams.get(key));
      if (Number.isInteger(value) && value > 0) return value;
    }
    return null;
  };
  const width = side("w", "width");
  const height = side("h", "height");
  // Gravatar and friends: one `s` for a square.
  const only = width ?? height;
  if (only === null) return null;
  const scale = Math.max(1, Number(url.searchParams.get("dpr")) || 1);
  return {
    short: Math.min(width ?? only, height ?? only) * scale,
    square: width !== null && height !== null && width === height,
  };
}

/** The names a site goes by in its own host: `blog.google` gives
 * `google` and `bloggoogle`, `deepsense.ai` gives `deepsense` and
 * `deepsenseai`. Labels under four letters say too little. */
function siteNames(hostname: string, into: Set<string>): void {
  const labels = hostname.toLowerCase().split(".").filter(Boolean);
  for (const label of labels.slice(0, -1)) {
    if (label.length >= 4 && !HOST_NOISE_LABELS.has(label)) into.add(label);
  }
  const meaningful = labels.filter((label) => !HOST_NOISE_LABELS.has(label));
  const joined = meaningful.join("").replace(/[^a-z0-9]/g, "");
  if (joined.length >= 4) into.add(joined);
}

function round(score: number): number {
  return Math.round(Math.max(0, Math.min(1, score)) * 20) / 20;
}

interface FileName {
  /** The words of the name that are its own. */
  words: string[];
  /** The name says it is a share image: `og`, `social`, `share`. */
  share: boolean;
}

function nameOf(fileName: string): FileName {
  // A size, a counter or a content hash is not part of the name.
  const all = tokens(fileName).filter(
    (token) => !/^(?:\d+|\d+x\d+|[0-9a-f]{8,})$/.test(token)
  );
  return {
    words: all.filter((token) => !NEUTRAL_NAME_TOKENS.has(token)),
    share: all.some((token) => SHARE_NAME_TOKENS.has(token)),
  };
}

function isSiteName(
  words: readonly string[],
  hostname: string,
  context: MediaRatingContext
): boolean {
  if (words.length === 0) return false;
  const names = new Set<string>();
  siteNames(hostname, names);
  for (const raw of context.articleUrls ?? []) {
    const article = parse(raw);
    if (article) siteNames(article.hostname, names);
  }
  const joined = words.join("");
  return names.has(joined) || names.has(joined.replace(/^the/, ""));
}

/**
 * The site's own share image: `og.png`, `social-card.jpg`,
 * `<site>-og.png`. It shows the brand, not the story, so it is a fallback
 * picture like a generated card. A name with words of its own
 * (`gemini-carbon-social-share.png`) is that story's art and is not one.
 */
export function isSiteShareCard(rawUrl: unknown): boolean {
  const url = parse(rawUrl);
  if (!url) return false;
  const last = decoded(url.pathname).split("/").filter(Boolean).pop() ?? "";
  const extension = last.match(/\.(?:jpe?g|png|webp|gif|avif)$/i);
  if (!extension) return false;
  const name = nameOf(last.slice(0, -extension[0].length));
  if (!name.share) return false;
  return (
    name.words.length === 0 ||
    isSiteName(name.words, url.hostname.toLowerCase(), {})
  );
}

/** Rate one image URL as a picture of the story. */
export function rateImageUrl(
  rawUrl: unknown,
  context: MediaRatingContext = {}
): MediaRating {
  const url = parse(rawUrl);
  if (!url) return { score: 0, reasons: ["unparseable"] };
  const hostname = url.hostname.toLowerCase();
  if (hostMatches(hostname, TRACKER_HOSTS)) {
    return { score: 0, reasons: ["tracker_host"] };
  }
  if (hostMatches(hostname, AVATAR_HOSTS)) {
    return { score: 0, reasons: ["avatar_host"] };
  }

  const segments = decoded(url.pathname).split("/").filter(Boolean);
  const fileName = (segments.pop() ?? "").replace(/\.[a-z0-9]{2,5}$/i, "");
  if (
    segments.some((segment) =>
      tokens(segment).some((token) =>
        /^(?:logos?|favicons?|icons)$/.test(token)
      )
    )
  ) {
    return { score: 0, reasons: ["logo_directory"] };
  }

  const name = nameOf(fileName);
  // `home.png`, `default.jpg`: no word of its own. Under a directory named
  // like a post it is that post's.
  if (
    name.words.length > 0 &&
    name.words.every((token) => DEFAULT_NAME_TOKENS.has(token)) &&
    !segments.some((segment) => tokens(segment).length >= 3)
  ) {
    return { score: 0, reasons: ["site_default_name"] };
  }
  // A share card named after the site is rated as a card, in media.ts.
  if (!name.share && isSiteName(name.words, hostname, context)) {
    return { score: 0, reasons: ["site_mark"] };
  }

  const size = statedSize(url);
  let score = BASE_SCORE;
  const reasons: MediaRatingReason[] = [];
  if (size && size.short < 200) {
    // 96 px author boxes and `?w=150` bylines.
    score -= 0.35;
    reasons.push("tiny");
  } else if (size && size.short < 400) {
    score -= 0.1;
    reasons.push("small");
  }
  const person = /headshot|portrait|mugshot|byline|author/i.test(fileName);
  if (person) {
    score -= 0.15;
    reasons.push("person_marker");
  }
  // A square box is how a site crops a face or its own mark: under 300 px
  // on its own word, under 400 px when the name also says it is a person.
  // A 300 px square news photo stays.
  if (size?.square && (size.short < 300 || (person && size.short < 400))) {
    score -= 0.25;
    reasons.push("small_square");
  }
  if (/\.svg$/i.test(url.pathname)) {
    score -= 0.2;
    reasons.push("vector");
  }
  return { score: round(score), reasons };
}

/** Rate one video URL as a clip of the story. The poster is rated on its
 * own with `rateImageUrl`. */
export function rateVideoUrl(rawUrl: unknown): MediaRating {
  const url = parse(rawUrl);
  if (!url) return { score: 0, reasons: ["unparseable"] };
  const hostname = url.hostname.toLowerCase();
  if (hostMatches(hostname, TRACKER_HOSTS)) {
    return { score: 0, reasons: ["tracker_host"] };
  }
  if (hostMatches(hostname, AD_PLAYER_HOSTS)) {
    return { score: 0, reasons: ["ad_player_host"] };
  }
  const pathname = decoded(url.pathname);
  if (VIDEO_FILE.test(pathname)) return { score: BASE_SCORE, reasons: [] };
  if (OTHER_FILE.test(pathname)) {
    return { score: 0, reasons: ["not_a_video_file"] };
  }
  if (hostMatches(hostname, VIDEO_PLAYER_HOSTS)) {
    return { score: BASE_SCORE, reasons: [] };
  }
  // A publisher's own player page: `/video/<slug>/?embed=1`.
  if (/(?:^|\/)(?:videos?|embed|player)(?:\/|$)/i.test(pathname)) {
    return { score: BASE_SCORE - 0.1, reasons: [] };
  }
  return { score: 0.3, reasons: ["unknown_video_shape"] };
}

export function isRelevantMedia(rating: MediaRating): boolean {
  return rating.score >= MEDIA_RELEVANCE_THRESHOLD;
}

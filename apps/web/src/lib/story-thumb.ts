/**
 * Feed thumbnails: a story's picture as a `THUMB_SIDE` square WebP, resized
 * once and kept in the `aidr-og` R2 bucket. `scripts/render-thumbs.ts`
 * (GitHub Actions) draws them with sharp, so they cost no Cloudflare Images
 * transformation. `/api/thumb/$id` serves them, and the render job, the
 * upload route and that route share the key and the source rules here.
 */
import { sha256Hex } from "../../worker/hash.js";
import type { DbReader } from "./db";
import { OG_PUBLIC_ORIGIN } from "./og-cache";
import {
  isSafeStoryImageUrl,
  readBoundedBody,
  storyOgImageCandidates,
} from "./story-og";
import { getStoryMedia, mapStoryRow } from "./story-queries";
import { resizeCdnImageUrl, sanitizeImageUrl } from "./tldr-images";
import type { FeedItem } from "./types";

/** Pixels on each side. The feed thumb is 48 CSS px (`2lh`), so one square
 *  covers a 3x display without a srcset. */
export const THUMB_SIDE = 144;
export const THUMB_QUALITY = 75;

/** Larger sources are a miss. The whole body is held in memory, and the
 *  largest homepage thumb source on 2026-12-10 was 1.5 MB. */
export const MAX_THUMB_SOURCE_BYTES = 8_000_000;

/** The off-Worker job holds one source at a time and decodes it with sharp, so
 *  it takes a full-size original: Politico's of one wire photo was 8.8 MB. */
export const MAX_RENDER_SOURCE_BYTES = 32_000_000;

/** Covers the headers and the whole body, so a publisher that trickles
 *  bytes cannot hold the caller past it. */
export const SOURCE_TIMEOUT_MS = 5000;

/** Largest upload stored. Over 40 homepage pictures on 2026-12-10 the 144 px
 *  WebP averaged 3.3 KB and the largest was 7.9 KB. */
export const MAX_THUMB_BYTES = 64 * 1024;

/** The object and the URL that serves it both name their source picture, so
 *  neither is ever revalidated by a browser. */
export const THUMB_OBJECT_CACHE_CONTROL = "public, max-age=31536000, immutable";

const ITEM_ID = /^[0-9a-f]{64}$/;

/** R2 key of the thumbnail of one source picture. Bump `v1` when the size or
 *  encoder changes: old objects are never replaced. */
export async function storyThumbKey(source: string): Promise<string> {
  return `thumb/v1/${await sha256Hex(source)}.webp`;
}

export function storyThumbPublicUrl(key: string): string {
  return `${OG_PUBLIC_ORIGIN}/${key}`;
}

/** The requested picture when it is safe to fetch and the story carries it,
 *  else null. Anything else would make the routes an open image proxy. */
export async function ownedThumbSource(
  db: DbReader,
  id: string,
  requested: string | null
): Promise<string | null> {
  const wanted = sanitizeImageUrl(requested);
  if (!ITEM_ID.test(id) || !wanted || !isSafeStoryImageUrl(wanted)) return null;
  const item = await getStoryMedia(db, id);
  if (!item) return null;
  return storyOgImageCandidates(item).some(
    (candidate) => sanitizeImageUrl(candidate) === wanted
  )
    ? wanted
    : null;
}

/** The picture each client asks `/api/thumb` for: the story's public
 *  `image_url`, mapped from a raw row the same way the feed maps it. */
export function thumbSourcesFromRows(
  rows: Record<string, unknown>[]
): { id: string; source: string }[] {
  const out: { id: string; source: string }[] = [];
  for (const row of rows) {
    const item: FeedItem | null = mapStoryRow(row, []);
    const source = sanitizeImageUrl(item?.image_url);
    if (item && source && isSafeStoryImageUrl(source)) {
      out.push({ id: item.id, source });
    }
  }
  return out;
}

/**
 * The picture behind an image resizer's URL, when the story carries the
 * resizer's own copy: `/dims4/default/resize/1200/quality/90/format/jpg?url=<original>`
 * (Politico, Arc and Gannett sites). Those hosts answer 403 to a server fetch of
 * the resizer URL, while the `url` they wrap is a plain static file. Null for
 * anything else, and for an original that is not a safe image URL.
 */
export function originalBehindResizer(source: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(source);
  } catch {
    return null;
  }
  if (!/^\/dims[34]\//i.test(parsed.pathname)) return null;
  const original = sanitizeImageUrl(parsed.searchParams.get("url"));
  return original && original !== source && isSafeStoryImageUrl(original)
    ? original
    : null;
}

async function fetchImageBytes(
  url: string,
  timeoutMs: number,
  maxBytes: number
): Promise<Uint8Array | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "GET",
      // "manual" hands a 3xx back unfollowed, so a publisher can never bounce
      // the caller to a private host. A redirect is a miss.
      redirect: "manual",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: {
        Accept: "image/webp,image/png,image/jpeg,image/gif",
        "User-Agent":
          "Mozilla/5.0 (compatible; AIDRBot/1.0; +https://aidr.today)",
      },
      signal: controller.signal,
    });
    const type = response.headers
      .get("content-type")
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase();
    const length = response.headers.get("content-length");
    if (
      !response.ok ||
      !type?.startsWith("image/") ||
      type === "image/svg+xml" ||
      (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes))
    ) {
      return null;
    }
    return await readBoundedBody(response, maxBytes);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The publisher's bytes, or null for anything that is not a bounded raster
 *  answered directly. A resizer URL the publisher refuses is retried on the
 *  original file it wraps (`originalBehindResizer`). `maxBytes` is the
 *  caller's: the route keeps the default, the off-Worker job allows more. */
export async function fetchThumbSource(
  source: string,
  timeoutMs: number = SOURCE_TIMEOUT_MS,
  maxBytes: number = MAX_THUMB_SOURCE_BYTES
): Promise<Uint8Array | null> {
  if (!isSafeStoryImageUrl(source)) return null;
  // A CDN that already serves a small variant (twimg `name=small`) saves the
  // egress before the resize.
  const url = resizeCdnImageUrl(source, "thumb") ?? source;
  const bytes = await fetchImageBytes(url, timeoutMs, maxBytes);
  if (bytes) return bytes;
  const original = originalBehindResizer(source);
  return original ? fetchImageBytes(original, timeoutMs, maxBytes) : null;
}

/** Write once: the key names the source, and its public URL is immutable.
 *  False when the key was already there. */
export async function putStoryThumb(
  bucket: R2Bucket,
  key: string,
  bytes: Uint8Array
): Promise<boolean> {
  const stored = await bucket.put(key, bytes, {
    httpMetadata: {
      contentType: "image/webp",
      cacheControl: THUMB_OBJECT_CACHE_CONTROL,
    },
    onlyIf: new Headers({ "If-None-Match": "*" }),
  });
  return stored !== null;
}

function isWebp(bytes: Uint8Array): boolean {
  const tag = (from: number) =>
    String.fromCharCode(...bytes.subarray(from, from + 4));
  return bytes.byteLength > 12 && tag(0) === "RIFF" && tag(8) === "WEBP";
}

function uploadError(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

/**
 * `PUT /api/admin/thumbs/<item id>?u=<source>`: the off-Worker renderer
 * stores one thumbnail through the Worker's R2 binding, so it needs no R2 API
 * keys. The Worker derives the key, from a picture the story carries only.
 * The caller is already an admin.
 */
export async function storeStoryThumb(
  db: DbReader,
  bucket: R2Bucket | undefined,
  id: string,
  request: Request
): Promise<Response> {
  if (request.headers.get("content-type") !== "image/webp") {
    return uploadError(415, "body must be image/webp");
  }
  const declared = Number(request.headers.get("content-length"));
  if (!(declared > 0)) return uploadError(411, "content-length required");
  if (declared > MAX_THUMB_BYTES) return uploadError(413, "thumb too large");
  const source = await ownedThumbSource(
    db,
    id,
    new URL(request.url).searchParams.get("u")
  );
  if (!source) return uploadError(404, "not found");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength !== declared) {
    return uploadError(400, "body does not match content-length");
  }
  if (!isWebp(bytes)) return uploadError(415, "body is not a WebP");
  if (!bucket) return uploadError(500, "R2 binding OG_CACHE not configured");
  const key = await storyThumbKey(source);
  const stored = await putStoryThumb(bucket, key, bytes);
  return Response.json({ key, stored }, { status: stored ? 201 : 200 });
}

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

export const THUMB_SIDE = 144;
export const THUMB_QUALITY = 75;

export const MAX_THUMB_SOURCE_BYTES = 8_000_000;

export const MAX_RENDER_SOURCE_BYTES = 32_000_000;

export const SOURCE_TIMEOUT_MS = 5000;

export const MAX_THUMB_BYTES = 64 * 1024;

export const THUMB_OBJECT_CACHE_CONTROL = "public, max-age=31536000, immutable";

const ITEM_ID = /^[0-9a-f]{64}$/;

export async function storyThumbKey(source: string): Promise<string> {
  return `thumb/v1/${await sha256Hex(source)}.webp`;
}

export function storyThumbPublicUrl(key: string): string {
  return `${OG_PUBLIC_ORIGIN}/${key}`;
}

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

export async function fetchThumbSource(
  source: string,
  timeoutMs: number = SOURCE_TIMEOUT_MS,
  maxBytes: number = MAX_THUMB_SOURCE_BYTES
): Promise<Uint8Array | null> {
  if (!isSafeStoryImageUrl(source)) return null;
  const url = resizeCdnImageUrl(source, "thumb") ?? source;
  const bytes = await fetchImageBytes(url, timeoutMs, maxBytes);
  if (bytes) return bytes;
  const original = originalBehindResizer(source);
  return original ? fetchImageBytes(original, timeoutMs, maxBytes) : null;
}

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

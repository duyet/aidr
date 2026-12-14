/**
 * The paper thumbnail proxy (/api/paper-thumb/:id). It fetches a paper's
 * stored source once (arXiv, Hugging Face or GitHub), draws it at 16:9 as
 * WebP, keeps it in the OG_CACHE bucket under a key of the source's hash and
 * serves it with a long cache. Readers' browsers and the apps never call
 * arxiv.org. The address comes from the `papers` row, never from the request,
 * and only the three hosts of `isThumbSourceUrl` are fetched. Cloudflare
 * Images is a best effort: its free unique-transformation quota is already
 * spent, and a thrown draw used to 404 every paper. When the draw fails the
 * fetched raster is served as itself, so the tile is still the figure. When
 * the source cannot be fetched, or the bytes are not a raster, the answer is
 * 404, never a redirect to the publisher, and the client draws its tile.
 */
import { sha256Hex } from "../../worker/hash.js";
import type { DbReader } from "./db";
import { isThumbSource, isThumbSourceUrl } from "./paper-thumb";
import { fetchThumbSource, MAX_RENDER_SOURCE_BYTES } from "./story-thumb";

export const PAPER_THUMB_W = 640;
export const PAPER_THUMB_H = 360;
export const PAPER_THUMB_QUALITY = 78;
export const PAPER_THUMB_RENDER_VERSION = "2";
const SOURCE_TIMEOUT_MS = 10_000;

const OBJECT_CACHE_CONTROL = "public, max-age=31536000, immutable";
const HIT_CACHE_CONTROL =
  "public, max-age=31536000, s-maxage=604800, immutable";
const UNKNOWN_CACHE_CONTROL = "public, max-age=300, s-maxage=900";
const MISS_CACHE_CONTROL = "public, max-age=60, s-maxage=300";

const PAPER_ID = /^\d{4}\.\d{4,5}$/;

export async function paperThumbKey(source: string): Promise<string> {
  return `paper-thumb/v${PAPER_THUMB_RENDER_VERSION}/${await sha256Hex(source)}.webp`;
}

function image(body: BodyInit, contentType: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": HIT_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** PNG, JPEG, GIF or WebP. Anything else is not a picture we will store. */
export function rasterType(bytes: Uint8Array): string | null {
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.byteLength >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return "image/gif";
  }
  if (bytes.byteLength > 12) {
    const tag = (from: number) =>
      String.fromCharCode(...bytes.subarray(from, from + 4));
    if (tag(0) === "RIFF" && tag(8) === "WEBP") return "image/webp";
  }
  return null;
}

function notFound(cacheControl: string): Response {
  return new Response(null, {
    status: 404,
    headers: { "Cache-Control": cacheControl },
  });
}

interface DrawnThumb {
  body: Uint8Array;
  type: string;
}

/**
 * A figure keeps all of itself on white; a social card is cropped to fill.
 * The Images binding draws the WebP. When it is missing or throws (the free
 * quota is spent), the fetched raster is the thumbnail.
 */
async function render(
  images: ImagesBinding | undefined,
  source: string,
  kind: string
): Promise<DrawnThumb | null> {
  const bytes = await fetchThumbSource(
    source,
    SOURCE_TIMEOUT_MS,
    MAX_RENDER_SOURCE_BYTES
  );
  if (!bytes) return null;
  if (images) {
    try {
      const out = await images
        .input(new Blob([new Uint8Array(bytes)]).stream())
        .transform(
          kind === "figure"
            ? {
                width: PAPER_THUMB_W,
                height: PAPER_THUMB_H,
                fit: "pad",
                background: "#ffffff",
              }
            : { width: PAPER_THUMB_W, height: PAPER_THUMB_H, fit: "cover" }
        )
        .output({ format: "image/webp", quality: PAPER_THUMB_QUALITY });
      const drawn = new Uint8Array(await out.response().arrayBuffer());
      if (drawn.byteLength > 0) return { body: drawn, type: "image/webp" };
    } catch {
      // Quota, decode, or a binding that refuses the transform.
    }
  }
  const type = rasterType(bytes);
  return type ? { body: bytes, type } : null;
}

export interface PaperThumbEnv {
  db: DbReader;
  bucket?: R2Bucket;
  images?: ImagesBinding;
  cache?: Cache;
  /** Runs work after the response, or awaits it when there is no request context. */
  background: (work: Promise<unknown>) => Promise<void>;
  origin: string;
}

export async function servePaperThumb(
  env: PaperThumbEnv,
  paperId: string
): Promise<Response> {
  if (!PAPER_ID.test(paperId)) return notFound(UNKNOWN_CACHE_CONTROL);
  const row = await env.db
    .prepare(
      "SELECT thumbnail_url, thumbnail_source FROM papers WHERE paper_id = ?"
    )
    .bind(paperId)
    .first<{ thumbnail_url: string | null; thumbnail_source: string | null }>();
  const source = row?.thumbnail_url;
  if (!source || !isThumbSourceUrl(source))
    return notFound(UNKNOWN_CACHE_CONTROL);

  const key = await paperThumbKey(source);
  const stored = await env.bucket?.get(key).catch(() => null);
  if (stored) {
    return image(stored.body, stored.httpMetadata?.contentType ?? "image/webp");
  }

  const missKey = new Request(
    `${env.origin}/api/paper-thumb-miss/v${PAPER_THUMB_RENDER_VERSION}/${paperId}?u=${encodeURIComponent(source)}`
  );
  if (await env.cache?.match(missKey).catch(() => undefined))
    return notFound(MISS_CACHE_CONTROL);

  const kind = isThumbSource(row?.thumbnail_source)
    ? row.thumbnail_source
    : "hf";
  const rendered = await render(env.images, source, kind);
  if (rendered) {
    const { bucket } = env;
    if (bucket)
      await env.background(
        bucket
          .put(key, rendered.body, {
            httpMetadata: {
              contentType: rendered.type,
              cacheControl: OBJECT_CACHE_CONTROL,
            },
          })
          .then(() => undefined)
      );
    return image(new Uint8Array(rendered.body), rendered.type);
  }
  const { cache } = env;
  if (cache)
    await env.background(cache.put(missKey, notFound(MISS_CACHE_CONTROL)));
  return notFound(MISS_CACHE_CONTROL);
}

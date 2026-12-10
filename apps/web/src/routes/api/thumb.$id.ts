import { createFileRoute } from "@tanstack/react-router";
import { readSession } from "../../lib/db";
import {
  fetchThumbSource,
  ownedThumbSource,
  putStoryThumb,
  storyThumbKey,
  THUMB_QUALITY,
  THUMB_SIDE,
} from "../../lib/story-thumb";

/** Bump to drop every cached miss on the next deploy. "1" also keyed the
 *  resized 200s the edge held before R2, which must not read as misses. */
export const THUMB_RENDER_VERSION = "2";

/** The URL names its source picture, so a browser keeps it for good. A shared
 *  cache sits in front of the ownership check, so it keeps it 7 days only. */
const THUMB_CACHE_CONTROL =
  "public, max-age=31536000, s-maxage=604800, immutable";

/** A miss sends the browser to the publisher URL it would have loaded before
 *  this route existed, so the thumb still shows. Short, so the thumbnail the
 *  render job stores a little later takes over. */
const FALLBACK_CACHE_CONTROL = "public, max-age=300";

/** The source loaded but would not resize. Mostly the Images plan's monthly
 *  quota, which stays spent for days, so the Worker remembers this miss for 6
 *  hours instead of downloading the source again every 5 minutes. */
const RESIZE_FAILED_CACHE_CONTROL = "public, max-age=300, s-maxage=21600";

async function renderThumb(
  images: ImagesBinding,
  source: string
): Promise<Uint8Array | "resize-failed" | null> {
  const bytes = await fetchThumbSource(source);
  if (!bytes) return null;
  try {
    const out = await images
      .input(new Blob([new Uint8Array(bytes)]).stream())
      .transform({ width: THUMB_SIDE, height: THUMB_SIDE, fit: "cover" })
      .output({ format: "image/webp", quality: THUMB_QUALITY });
    return new Uint8Array(await out.response().arrayBuffer());
  } catch {
    return "resize-failed";
  }
}

function thumbResponse(body: BodyInit): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": THUMB_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function publisherRedirect(location: string, cacheControl: string): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": cacheControl },
  });
}

/** One remembered miss per (item, image, render version), whatever else the
 *  request URL carries, so query noise cannot force a fresh fetch. */
function thumbMissKey(origin: string, id: string, wanted: string): Request {
  const key = new URL(`/api/thumb/v${THUMB_RENDER_VERSION}/${id}`, origin);
  key.searchParams.set("u", wanted);
  return new Request(key.toString(), { method: "GET" });
}

/**
 * Resized feed thumbnail for one of a story's own images.
 *
 * `u` must be an image the story already carries (`image_url` or a manifest
 * image asset), so this is not an open image proxy: an unknown URL is a 404
 * before any fetch. Ownership is read on every request that reaches the
 * Worker, so once a story drops an image the Worker answers 404 for it. A
 * shared cache can keep the copy up to 7 days, and a browser that already
 * loaded it keeps it, but the page stops asking for that URL.
 *
 * The thumbnail comes from R2, where `scripts/render-thumbs.ts` puts it. One
 * the job has not drawn yet is resized here through the Images binding while
 * its monthly quota lasts, and stored, so it is resized once. Otherwise the
 * answer is a 302 to the publisher.
 */
export const Route = createFileRoute("/api/thumb/$id")({
  server: {
    handlers: {
      GET: async ({
        request,
        params,
        context,
      }: {
        request: Request;
        params: { id: string };
        context: any;
      }) => {
        let env =
          context?.cloudflare?.env ||
          context?.env ||
          (globalThis as any).CF_ENV;
        if (!env?.DB) {
          try {
            env = (await import("cloudflare:workers")).env;
          } catch {
            // not running in a workers runtime
          }
        }
        const ctx = context?.cloudflare?.ctx ?? context?.ctx;
        const db: D1Database | undefined = env?.DB;
        if (!db) {
          return Response.json(
            { error: "D1 binding DB not configured" },
            { status: 500 }
          );
        }
        const wanted = await ownedThumbSource(
          readSession(db),
          params.id,
          new URL(request.url).searchParams.get("u")
        );
        if (!wanted) {
          return Response.json({ error: "not found" }, { status: 404 });
        }

        const bucket: R2Bucket | undefined = env?.OG_CACHE;
        const key = await storyThumbKey(wanted);
        const stored = await bucket?.get(key).catch(() => null);
        if (stored) return thumbResponse(stored.body);

        const cache = (globalThis as { caches?: { default?: Cache } }).caches
          ?.default;
        const missKey = thumbMissKey(
          new URL(request.url).origin,
          params.id,
          wanted
        );
        const missed = await cache?.match(missKey).catch(() => undefined);
        if (missed) return publisherRedirect(wanted, FALLBACK_CACHE_CONTROL);

        const background = async (work: Promise<unknown>) => {
          const safe = work.catch(() => undefined);
          if (ctx?.waitUntil) ctx.waitUntil(safe);
          else await safe;
        };
        const images: ImagesBinding | undefined = env?.IMAGES;
        const rendered = images ? await renderThumb(images, wanted) : null;
        if (rendered instanceof Uint8Array) {
          if (bucket) await background(putStoryThumb(bucket, key, rendered));
          return thumbResponse(new Uint8Array(rendered));
        }
        if (cache) {
          const miss = publisherRedirect(
            wanted,
            rendered === "resize-failed"
              ? RESIZE_FAILED_CACHE_CONTROL
              : FALLBACK_CACHE_CONTROL
          );
          await background(cache.put(missKey, miss));
        }
        return publisherRedirect(wanted, FALLBACK_CACHE_CONTROL);
      },
    },
  },
});

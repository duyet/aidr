export const DAY_OG_RENDER_VERSION = "1";

type WaitUntil = { waitUntil?: (p: Promise<unknown>) => void } | undefined;

export interface OgCacheOptions {
  bucket?: R2Bucket;
  key: string;
  maxAgeSec?: number;
  /** The same card drawn off the Worker, a palette PNG. Served first. */
  staticCard?: { key: string; cacheControl: string };
}

function edgeCache(): Cache | null {
  const c = (globalThis as { caches?: { default?: Cache } }).caches;
  return c?.default ?? null;
}

export function dayOgObjectKey(
  url: URL,
  version: string = DAY_OG_RENDER_VERSION
): string {
  const lang = url.searchParams.get("lang") === "vi" ? "vi" : "en";
  const stamp = url.searchParams.get("v") ?? "";
  const suffix = /^[a-z0-9]{4,16}$/.test(stamp) ? `/${stamp}` : "";
  return `og-day/v${version}${url.pathname}/${lang}${suffix}`;
}

export const OG_PUBLIC_ORIGIN = "https://og.aidr.today";

export function dayOgStaticKey(
  date: string,
  lang: "en" | "vi",
  version: string
): string {
  return `og-day-static/${date}/${lang}/${version}.png`;
}

export function dayOgPublicUrl(
  date: string,
  lang: "en" | "vi",
  version: string
): string {
  return `${OG_PUBLIC_ORIGIN}/${dayOgStaticKey(date, lang, version)}`;
}

const STATIC_CARD_CACHE_CONTROL = "public, max-age=31536000, immutable";

export async function putDayCardStatic(
  bucket: R2Bucket,
  key: string,
  bytes: Uint8Array
): Promise<void> {
  await bucket.put(key, bytes, {
    httpMetadata: {
      contentType: "image/png",
      cacheControl: STATIC_CARD_CACHE_CONTROL,
    },
  });
}

function background(ctx: WaitUntil, work: Promise<unknown>): Promise<void> {
  const safe = work.then(
    () => undefined,
    () => undefined
  );
  if (ctx?.waitUntil) {
    ctx.waitUntil(safe);
    return Promise.resolve();
  }
  return safe;
}

export interface OgUnstored {
  response: Response;
  store: false;
}

export interface OgExpiring {
  response: Response;
  maxAgeSec: number;
}

export async function cachedOgResponse(
  request: Request,
  ctx: WaitUntil,
  render: () => Promise<Response | OgUnstored | OgExpiring>,
  options: OgCacheOptions
): Promise<Response> {
  const url = new URL(request.url);
  const cache = edgeCache();
  const { bucket, key: objectKey } = options;
  const keyUrl = new URL(url);
  keyUrl.searchParams.set("_k", objectKey);
  const edgeKey = new Request(keyUrl.toString(), { method: "GET" });
  const hit = await cache?.match(edgeKey).catch(() => undefined);
  if (hit) return new Response(hit.body, hit);

  const lang = url.searchParams.get("lang") === "vi" ? "vi" : "en";
  if (bucket && options.staticCard) {
    const { key, cacheControl } = options.staticCard;
    const card = await bucket.get(key).catch(() => null);
    if (card) {
      const res = new Response(card.body, {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": cacheControl,
          "Content-Language": lang,
        },
      });
      if (cache) await background(ctx, cache.put(edgeKey, res.clone()));
      return res;
    }
  }

  if (bucket) {
    const obj = await bucket.get(objectKey).catch(() => null);
    const expiresAt = Number(obj?.customMetadata?.expiresAt ?? 0);
    if (obj && (!expiresAt || Date.now() < expiresAt)) {
      const headers = new Headers({
        "Content-Type": "image/png",
        "Cache-Control":
          obj.customMetadata?.cacheControl ?? "public, max-age=3600",
        "Content-Language": lang,
      });
      const res = new Response(obj.body, { headers });
      if (cache) await background(ctx, cache.put(edgeKey, res.clone()));
      return res;
    }
  }

  const rendered = await render();
  if (!(rendered instanceof Response) && "store" in rendered) {
    return rendered.response;
  }
  const res = rendered instanceof Response ? rendered : rendered.response;
  const maxAgeSec =
    rendered instanceof Response ? options.maxAgeSec : rendered.maxAgeSec;
  if (!res.ok || !res.headers.get("content-type")?.startsWith("image/png")) {
    return res;
  }
  const bytes = await res.arrayBuffer();
  const out = new Response(bytes, res);
  if (cache) await background(ctx, cache.put(edgeKey, out.clone()));
  if (bucket) {
    await background(
      ctx,
      putDayCardObject(bucket, objectKey, out.clone(), maxAgeSec)
    );
  }
  return out;
}

export async function putDayCardObject(
  bucket: R2Bucket,
  key: string,
  response: Response,
  maxAgeSec?: number,
  contentVersion?: string
): Promise<void> {
  const bytes = await response.arrayBuffer();
  await bucket.put(key, bytes, {
    httpMetadata: { contentType: "image/png" },
    customMetadata: {
      ...(maxAgeSec === undefined
        ? {}
        : { expiresAt: String(Date.now() + maxAgeSec * 1000) }),
      ...(contentVersion === undefined ? {} : { contentVersion }),
      cacheControl: response.headers.get("Cache-Control") ?? "",
    },
  });
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function validateDayCardPng(
  bytes: Uint8Array,
  width: number,
  height: number
): boolean {
  if (bytes.byteLength < 2_000) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  if (String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(16) !== width || view.getUint32(20) !== height) {
    return false;
  }
  const end = bytes.byteLength;
  return (
    view.getUint32(end - 12) === 0 &&
    String.fromCharCode(...bytes.subarray(end - 8, end - 4)) === "IEND" &&
    view.getUint32(end - 4) === 0xae426082
  );
}

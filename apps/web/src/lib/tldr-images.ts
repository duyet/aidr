import {
  canonicalizeMediaImageUrl,
  canonicalizeMediaUrl,
} from "../../worker/media.js";
import type { TldrBullet } from "./types";

export function sanitizeImageUrl(
  url: string | null | undefined
): string | null {
  return canonicalizeMediaImageUrl(url);
}

export type CdnImageSize = "thumb" | "card" | "full";

export function resizeCdnImageUrl(
  url: string | null | undefined,
  size: CdnImageSize = "thumb"
): string | null {
  const clean = sanitizeImageUrl(url);
  if (!clean) return null;
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    return clean;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "pbs.twimg.com" || host.endsWith(".twimg.com")) {
    return rewriteTwimg(parsed, size);
  }
  if (size === "thumb") {
    const widthHint = parsed.pathname.match(/\.width-(\d+)\./i);
    if (widthHint && Number(widthHint[1]) > 400) return null;
  }
  if (host === "images.unsplash.com") {
    const w = size === "thumb" ? "96" : size === "card" ? "640" : "1600";
    parsed.searchParams.set("w", w);
    parsed.searchParams.set("q", size === "full" ? "80" : "60");
    parsed.searchParams.set("fit", "crop");
    return parsed.toString();
  }
  return parsed.toString();
}

function rewriteTwimg(parsed: URL, size: CdnImageSize): string {
  const name =
    size === "thumb" ? "small" : size === "card" ? "900x900" : "large";
  const suffix = parsed.pathname.match(
    /^(.*)\.(jpe?g|png|webp|gif):(orig|large|medium|small|thumb|360x360|240x240|900x900|4096x4096)$/i
  );
  if (suffix) {
    const ext = suffix[2].toLowerCase().replace("jpeg", "jpg");
    parsed.pathname = `${suffix[1]}.${suffix[2]}`;
    parsed.searchParams.set("format", ext);
    parsed.searchParams.set("name", name);
    return parsed.toString();
  }
  if (parsed.searchParams.has("name")) {
    parsed.searchParams.set("name", name);
  }
  parsed.pathname = parsed.pathname.replace(
    /_(400x400|200x200)\.(jpe?g|png|webp)$/i,
    size === "thumb" ? "_200x200.$2" : "_400x400.$2"
  );
  return parsed.toString();
}

export function thumbRouteUrl(
  itemId: string | null | undefined,
  url: string | null | undefined
): string | null {
  const clean = sanitizeImageUrl(url);
  if (!itemId || !clean) return null;
  return `/api/thumb/${encodeURIComponent(itemId)}?u=${encodeURIComponent(clean)}`;
}

export function imageUrlByItemId(
  items: Array<{
    id: string;
    image_url?: string | null;
    url?: string | null;
  }>
): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of items) {
    const url = sanitizeImageUrl(item.image_url);
    const articleUrl = canonicalizeMediaUrl(item.url);
    if (item.id && url && url !== articleUrl) map.set(item.id, url);
  }
  return map;
}

export function collectTldrItemIds(
  tldr: { bullets_en: TldrBullet[]; bullets_vi: TldrBullet[] } | null
): string[] {
  if (!tldr) return [];
  const ids = new Set<string>();
  for (const bullet of [...tldr.bullets_en, ...tldr.bullets_vi]) {
    for (const id of bullet.item_ids ?? []) {
      if (id) ids.add(id);
    }
  }
  return [...ids];
}

export function attachTldrBulletImages(
  bullets: TldrBullet[],
  imageByItemId: Map<string, string>
): TldrBullet[] {
  return bullets.map((bullet) => {
    for (const id of bullet.item_ids ?? []) {
      const url = imageByItemId.get(id);
      if (url) return { ...bullet, image_url: url, image_item_id: id };
    }
    const existing = sanitizeImageUrl(bullet.image_url);
    if (existing) return { ...bullet, image_url: existing };
    if (bullet.image_url !== undefined) {
      const {
        image_url: _discarded,
        image_item_id: _owner,
        ...withoutImage
      } = bullet;
      return withoutImage;
    }
    return bullet;
  });
}

export function withTldrImages<
  T extends { bullets_en: TldrBullet[]; bullets_vi: TldrBullet[] },
>(
  tldr: T | null,
  imageByItemId: Map<string, string>
):
  | (Omit<T, "bullets_en" | "bullets_vi"> & {
      bullets_en: TldrBullet[];
      bullets_vi: TldrBullet[];
    })
  | null {
  if (!tldr) return tldr;
  return {
    ...tldr,
    bullets_en: attachTldrBulletImages(tldr.bullets_en, imageByItemId),
    bullets_vi: attachTldrBulletImages(tldr.bullets_vi, imageByItemId),
  };
}

/** True for a picture that already failed, even before React could listen. */
export function pictureFailed(el: HTMLImageElement | null): boolean {
  return Boolean(el?.complete && el.currentSrc && !el.naturalWidth);
}

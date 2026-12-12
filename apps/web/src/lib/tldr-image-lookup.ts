import { parseMediaManifest, primaryThumbnailUrl } from "../../worker/media.js";
import type { DbReader } from "./db";
import { collectTldrItemIds, imageUrlByItemId } from "./tldr-images";
import type { TldrBullet } from "./types";

export const IMAGES_SQL = `SELECT id, url, image_url, media_manifest FROM items
WHERE id IN ({placeholders}) AND +status = 'published'
  AND (image_url IS NOT NULL AND image_url != ''
       OR media_manifest IS NOT NULL AND media_manifest != '')`;

export async function loadImagesForIds(
  db: DbReader,
  ids: string[]
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const placeholders = ids.map(() => "?").join(",");
  try {
    const { results } = await db
      .prepare(IMAGES_SQL.replace("{placeholders}", placeholders))
      .bind(...ids)
      .all<{
        id: string;
        url?: string | null;
        image_url?: string | null;
        media_manifest?: string | null;
      }>();
    return imageUrlByItemId(
      (results ?? []).map((row) => {
        const manifest = parseMediaManifest(
          row.media_manifest,
          row.image_url,
          row.url
        );
        return {
          id: row.id,
          image_url: primaryThumbnailUrl(manifest, row.image_url, row.url),
        };
      })
    );
  } catch {
    return new Map();
  }
}

export async function tldrImageMap(
  db: DbReader,
  tldr: { bullets_en: TldrBullet[]; bullets_vi: TldrBullet[] } | null,
  items: Array<{
    id: string;
    image_url?: string | null;
    url?: string | null;
  }>
): Promise<Map<string, string>> {
  const images = imageUrlByItemId(items);
  const listed = new Set(items.map((item) => item.id));
  const outside = collectTldrItemIds(tldr).filter((id) => !listed.has(id));
  for (const [id, url] of await loadImagesForIds(db, outside)) {
    images.set(id, url);
  }
  return images;
}

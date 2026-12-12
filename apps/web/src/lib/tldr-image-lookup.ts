import { parseMediaManifest, primaryThumbnailUrl } from "../../worker/media.js";
import type { DbReader } from "./db";
import { collectTldrItemIds, imageUrlByItemId } from "./tldr-images";
import type { TldrBullet } from "./types";

// Published only, like every other reader query: `/api/thumb` vouches only
// for a published story's media, so a merged item's image would 404 there.
// `+status` in the by-id lookups: otherwise SQLite scans the status index
// (every published story) instead of seeking the ids.
export const IMAGES_SQL = `SELECT id, url, image_url, media_manifest FROM items
WHERE id IN ({placeholders}) AND +status = 'published'
  AND (image_url IS NOT NULL AND image_url != ''
       OR media_manifest IS NOT NULL AND media_manifest != '')`;

/** Look up og/thumbnails for TL;DR item ids that are not in the stories
 * payload (past PUBLIC_STORY_MAX). Best-effort: a failed read returns an
 * empty map so the digest still ships. */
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

/**
 * Picture of every story a TL;DR cites. A snapshot can cite a story older
 * than the window the response lists (`?days=1` cuts a story published 25 h
 * ago), so a cited id that is not among `items` is read by id. A cited story
 * the window does hold keeps the answer it already gave, picture or none, so
 * the common read pays no extra query.
 */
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

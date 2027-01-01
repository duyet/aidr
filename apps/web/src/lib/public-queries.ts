import {
  boundedPublicManifest,
  buildMediaManifest,
  canonicalizeMediaImageUrl,
  canonicalizeMediaUrl,
  MAX_PUBLIC_MEDIA_URL_LENGTH,
  type MediaManifest,
  parseMediaManifest,
  primaryThumbnailUrl,
} from "../../worker/media.js";
import { publicViews, STORY_VIEWS_SQL } from "../../worker/reads.js";
import { pickDiverse } from "../../worker/source-diversity.js";
import type { DbReader } from "./db";
import {
  PUBLIC_BULLET_CAP,
  PUBLIC_RESPONSE_MAX_BYTES,
  PUBLIC_STORY_LIMIT,
  PUBLIC_STORY_MAX,
} from "./public-bounds";
import { parseStoredBullets } from "./tldr-bullets";
import { isThinDisplayTldr, synthesizeTldrFromItems } from "./tldr-fallback";
import { loadImagesForIds } from "./tldr-image-lookup";
import {
  collectTldrItemIds,
  imageUrlByItemId,
  withTldrImages,
} from "./tldr-images";
import type { TldrBullet } from "./types";

export {
  PUBLIC_BULLET_CAP,
  PUBLIC_RESPONSE_MAX_BYTES,
  PUBLIC_STORY_LIMIT,
  PUBLIC_STORY_MAX,
} from "./public-bounds";

const PUBLIC_BULLET_TEXT_MAX = 400;
const PUBLIC_ITEM_IDS_MAX = 8;
const PUBLIC_STORY_TEXT_MAX = 400;
const PUBLIC_STORY_URL_MAX_LENGTH = 1024;

function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.length <= max ? value : value.slice(0, max);
}

function boundedPublicUrl(value: unknown, max: number): string | null {
  const canonical = canonicalizeMediaUrl(value);
  return canonical && canonical.length <= max ? canonical : null;
}

function boundedPublicImageUrl(value: unknown, max: number): string | null {
  const canonical = canonicalizeMediaImageUrl(value);
  return canonical && canonical.length <= max ? canonical : null;
}

export interface PublicStory {
  id: string;
  url: string;
  title: string;
  title_vi: string | null;
  category: string | null;
  image_url: string | null;
  media_manifest?: MediaManifest;
  published_at: number;
  /** Opens by a person. Absent when 0. */
  views?: number;
}

export interface PublicDigest {
  tldr: {
    date: string;
    bullets_en: TldrBullet[];
    bullets_vi: TldrBullet[];
  } | null;
  stories: PublicStory[];
  updatedAt: number;
}

interface StoryRow {
  id: string;
  source_id: string;
  url: string;
  title: string;
  title_vi: string | null;
  category: string | null;
  image_url?: string | null;
  media_manifest?: string | null;
  published_at: number;
}

const STORIES_SQL = `SELECT i.id, i.source_id, i.url, i.title, tr.title AS title_vi, i.category,
       i.image_url, i.media_manifest, i.published_at
FROM items i
LEFT JOIN translations tr ON tr.item_id = i.id AND tr.lang = 'vi'
WHERE i.status = 'published' AND i.published_at >= ?
ORDER BY i.rank_score DESC
LIMIT ?`;

const TLDR_SQL =
  "SELECT date, bullets_en, bullets_vi FROM tldr_snapshots ORDER BY date DESC LIMIT 1";

function capBullets(raw: TldrBullet[]): TldrBullet[] {
  return raw.slice(0, PUBLIC_BULLET_CAP).map((b) => ({
    text: clip(
      typeof b.text === "string" ? b.text : "",
      PUBLIC_BULLET_TEXT_MAX
    ),
    item_ids: (Array.isArray(b.item_ids)
      ? b.item_ids
          .filter((id): id is string => typeof id === "string")
          .map((id) => id.slice(0, 128))
      : []
    ).slice(0, PUBLIC_ITEM_IDS_MAX),
  }));
}

export function normalizeStoredBullets(raw: unknown): TldrBullet[] {
  return capBullets(parseStoredBullets(raw));
}

function parseTldrRow(
  row: {
    date: string;
    bullets_en: string;
    bullets_vi: string;
  } | null
): PublicDigest["tldr"] {
  if (!row) return null;
  try {
    return {
      date: row.date,
      bullets_en: normalizeStoredBullets(JSON.parse(row.bullets_en)),
      bullets_vi: normalizeStoredBullets(JSON.parse(row.bullets_vi)),
    };
  } catch {
    return null;
  }
}

function toPublicStory(row: StoryRow): PublicStory {
  const manifest = parseMediaManifest(
    row.media_manifest,
    row.image_url,
    row.url
  );
  const exposedManifest = boundedPublicManifest(manifest);
  return {
    id: clip(row.id, 128),
    url: boundedPublicUrl(row.url, PUBLIC_STORY_URL_MAX_LENGTH) ?? "",
    title: clip(row.title, PUBLIC_STORY_TEXT_MAX),
    title_vi: row.title_vi ? clip(row.title_vi, PUBLIC_STORY_TEXT_MAX) : null,
    category: row.category ? clip(row.category, 64) : null,
    image_url: boundedPublicImageUrl(
      primaryThumbnailUrl(manifest, row.image_url, row.url),
      MAX_PUBLIC_MEDIA_URL_LENGTH
    ),
    ...(exposedManifest ? { media_manifest: exposedManifest } : {}),
    published_at: row.published_at,
  };
}

export const PUBLIC_STORY_WINDOW_SEC = 48 * 60 * 60;

const PUBLIC_STORY_CANDIDATE_LIMIT = 120;

function topStories(rows: StoryRow[] | undefined): PublicStory[] {
  return pickDiverse(rows ?? [], { limit: PUBLIC_STORY_LIMIT }).map(
    toPublicStory
  );
}

const VIEWS_BY_ID_SQL = `SELECT i.id, ${STORY_VIEWS_SQL} AS views
FROM items i WHERE i.id IN (SELECT value FROM json_each(?))`;

/** Asked for the stories shown, not for every candidate the sort reads. */
async function withViews(
  db: DbReader,
  stories: PublicStory[]
): Promise<PublicStory[]> {
  if (stories.length === 0) return stories;
  const { results } = await db
    .prepare(VIEWS_BY_ID_SQL)
    .bind(JSON.stringify(stories.map((story) => story.id)))
    .all<{ id: string; views: number }>();
  const byId = new Map((results ?? []).map((row) => [row.id, row.views]));
  return stories.map((story) => {
    const views = publicViews(byId.get(story.id));
    return views === undefined ? story : { ...story, views };
  });
}

async function loadTopStories(
  db: DbReader,
  nowMs: number = Date.now()
): Promise<PublicStory[]> {
  const since = Math.floor(nowMs / 1000) - PUBLIC_STORY_WINDOW_SEC;
  const { results } = await db
    .prepare(STORIES_SQL)
    .bind(since, PUBLIC_STORY_CANDIDATE_LIMIT)
    .all<StoryRow>();
  return topStories(results);
}

export const STORIES_BY_ID_SQL = STORIES_SQL.replace(
  "i.status = 'published' AND i.published_at >= ?",
  "+i.status = 'published' AND i.id IN ({placeholders})"
).replace(/\nORDER BY i\.rank_score DESC\nLIMIT \?$/, "");

async function loadStoriesByIds(
  db: DbReader,
  ids: string[]
): Promise<PublicStory[]> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "?").join(",");
  const { results } = await db
    .prepare(STORIES_BY_ID_SQL.replace("{placeholders}", placeholders))
    .bind(...ids)
    .all<StoryRow>();
  const byId = new Map((results ?? []).map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toPublicStory(row)] : [];
  });
}

function resolvePublicTldr(
  tldr: PublicDigest["tldr"],
  stories: PublicStory[]
): PublicDigest["tldr"] {
  if (!isThinDisplayTldr(tldr) && tldr) return tldr;
  if (stories.length < 2) return tldr;
  const fallback = synthesizeTldrFromItems(stories);
  if (fallback.bullets_en.length < 2) return tldr;
  return {
    date: tldr?.date ?? "",
    bullets_en: capBullets(fallback.bullets_en),
    bullets_vi: capBullets(fallback.bullets_vi),
  };
}

function responseBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function clonePublicDigest(digest: PublicDigest): PublicDigest {
  return {
    ...digest,
    tldr: digest.tldr
      ? {
          ...digest.tldr,
          bullets_en: digest.tldr.bullets_en.map((bullet) => ({ ...bullet })),
          bullets_vi: digest.tldr.bullets_vi.map((bullet) => ({ ...bullet })),
        }
      : null,
    stories: digest.stories.map((story) => ({ ...story })),
  };
}

export function boundPublicDigest(digest: PublicDigest): PublicDigest {
  const bounded = clonePublicDigest(digest);
  for (const story of bounded.stories) {
    story.url = boundedPublicUrl(story.url, PUBLIC_STORY_URL_MAX_LENGTH) ?? "";
    story.image_url = boundedPublicImageUrl(
      story.image_url,
      MAX_PUBLIC_MEDIA_URL_LENGTH
    );
    if (story.media_manifest) {
      const manifest = boundedPublicManifest(
        buildMediaManifest(story.media_manifest.assets, {
          articleUrls: [story.url],
        })
      );
      if (manifest) story.media_manifest = manifest;
      else delete story.media_manifest;
    }
  }
  for (const language of ["bullets_en", "bullets_vi"] as const) {
    for (const bullet of bounded.tldr?.[language] ?? []) {
      const imageUrl = boundedPublicImageUrl(
        bullet.image_url,
        MAX_PUBLIC_MEDIA_URL_LENGTH
      );
      if (imageUrl) bullet.image_url = imageUrl;
      else delete bullet.image_url;
    }
  }
  if (responseBytes(bounded) <= PUBLIC_RESPONSE_MAX_BYTES) return bounded;

  for (let i = bounded.stories.length - 1; i >= 0; i--) {
    delete bounded.stories[i]?.media_manifest;
    if (responseBytes(bounded) <= PUBLIC_RESPONSE_MAX_BYTES) return bounded;
  }
  for (const language of ["bullets_en", "bullets_vi"] as const) {
    for (let i = bounded.tldr?.[language].length ?? 0; i >= 0; i--) {
      if (bounded.tldr) delete bounded.tldr[language][i]?.image_url;
      if (responseBytes(bounded) <= PUBLIC_RESPONSE_MAX_BYTES) return bounded;
    }
  }
  for (let i = bounded.stories.length - 1; i >= 0; i--) {
    if (bounded.stories[i]) bounded.stories[i]!.image_url = null;
    if (responseBytes(bounded) <= PUBLIC_RESPONSE_MAX_BYTES) return bounded;
  }
  while (bounded.stories.length > 0) {
    bounded.stories.pop();
    if (responseBytes(bounded) <= PUBLIC_RESPONSE_MAX_BYTES) return bounded;
  }

  return {
    tldr: null,
    stories: [],
    updatedAt: bounded.updatedAt,
  };
}

export async function getPublicDigest(db: DbReader): Promise<PublicDigest> {
  const [tldrRes, stories] = await Promise.all([
    db
      .prepare(TLDR_SQL)
      .all<{ date: string; bullets_en: string; bullets_vi: string }>(),
    loadTopStories(db),
  ]);

  const tldr = resolvePublicTldr(
    parseTldrRow(tldrRes.results?.[0] ?? null),
    stories
  );

  const topIds = new Set(stories.map((s) => s.id));
  const citedMissing = collectTldrItemIds(tldr)
    .filter((id) => !topIds.has(id))
    .slice(0, Math.max(0, PUBLIC_STORY_MAX - stories.length));
  const allStories = [
    ...stories,
    ...(await loadStoriesByIds(db, citedMissing)),
  ];

  const images = imageUrlByItemId(allStories);
  const missing = collectTldrItemIds(tldr).filter((id) => !images.has(id));
  if (missing.length > 0) {
    for (const [id, url] of await loadImagesForIds(db, missing)) {
      images.set(id, url);
    }
  }

  return boundPublicDigest({
    tldr: withTldrImages(tldr, images),
    stories: await withViews(db, allStories),
    updatedAt: Date.now(),
  });
}

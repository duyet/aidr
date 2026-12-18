import {
  bumpContentVersion,
  type ContentState,
  markEdgePurged,
  readContentState,
} from "./content-version";
import { sharedMaxAge } from "./edge-cache";
import { EDITION_TTL_S } from "./edge-cache-window";
import { RSS_ALIAS_PATH, RSS_FEED_PATH } from "./site";

export const EDITION_TAG = "edition";

const EDITION_EDGE_SWR_S = 3600;

const EDITION_DOCUMENT_PATHS: ReadonlySet<string> = new Set([
  "/",
  RSS_FEED_PATH,
  RSS_ALIAS_PATH,
]);

const EDITION_PATHS: ReadonlySet<string> = new Set([
  ...EDITION_DOCUMENT_PATHS,
  "/api/feed",
  "/feed.json",
  "/api/public",
  "/api/feed/freshness",
]);

export function isEditionPath(pathname: string): boolean {
  return EDITION_PATHS.has(pathname);
}

export function isEditionDocumentPath(pathname: string): boolean {
  return EDITION_DOCUMENT_PATHS.has(pathname);
}

export function withEditionEdgePolicy(
  response: Response,
  state: ContentState | null
): Response {
  if (sharedMaxAge(response) <= 0) return response;
  const out = new Response(response.body, response);
  out.headers.set("Cache-Tag", EDITION_TAG);
  if (state?.purged) {
    out.headers.set(
      "Cloudflare-CDN-Cache-Control",
      `max-age=${EDITION_TTL_S}, stale-while-revalidate=${EDITION_EDGE_SWR_S}`
    );
  }
  return out;
}

type PurgeResult = { success: boolean; errors?: unknown };
type EdgePurge = (options: { tags: string[] }) => Promise<PurgeResult>;

async function purgeEdition(): Promise<boolean> {
  try {
    const { cache } = (await import("cloudflare:workers")) as unknown as {
      cache?: { purge?: EdgePurge };
    };
    if (!cache?.purge) return false;
    const result = await cache.purge({ tags: [EDITION_TAG] });
    if (!result.success) console.error("edge purge failed", result.errors);
    return result.success;
  } catch (error) {
    console.error("edge purge failed", error);
    return false;
  }
}

export interface ContentChange {
  version: number | null;
  purged: boolean;
}

export async function contentChanged(
  env: { DB?: D1Database },
  options: { bump: boolean },
  purge: () => Promise<boolean> = purgeEdition
): Promise<ContentChange> {
  const db = env.DB;
  if (!db) return { version: null, purged: false };
  try {
    const version = options.bump
      ? await bumpContentVersion(db, Math.floor(Date.now() / 1000))
      : ((await readContentState(db))?.version ?? null);
    if (version === null) return { version, purged: false };
    const purged = await purge();
    if (purged) await markEdgePurged(db, version);
    return { version, purged };
  } catch (error) {
    console.error("content change failed", error);
    return { version: null, purged: false };
  }
}

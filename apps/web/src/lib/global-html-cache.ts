import {
  ARCHIVE_SSR_PATH,
  HOME_FACET_PARAMS,
  STORY_SSR_PATH,
} from "./edge-cache-routes";
import { CONTENT_VERSION_PARAM } from "./edge-cache-window";
import { staticOffKey } from "./static-pages";

export interface GlobalHtmlCache {
  get(key: Request): Promise<Response | null>;
  put(
    key: Request,
    stored: Response,
    fresh: number,
    settled?: boolean
  ): Promise<void>;
}

interface GlobalHtmlCacheEnv {
  OG_CACHE?: R2Bucket;
  CF_VERSION_METADATA?: { id: string };
  DB?: D1Database;
}

const LOCALE_KEY_PARAMS = new Set(["lang", "__l"]);

export function isGloballyCachedKey(key: Request): boolean {
  const url = new URL(key.url);
  const names = [...url.searchParams.keys()];
  if (new Set(names).size !== names.length) return false;
  if (!names.includes("__v")) return false;
  if (names.filter((name) => LOCALE_KEY_PARAMS.has(name)).length !== 1) {
    return false;
  }
  const rest = names.filter(
    (name) =>
      name !== "__v" &&
      name !== CONTENT_VERSION_PARAM &&
      !LOCALE_KEY_PARAMS.has(name)
  );
  if (url.pathname === "/") {
    return rest.every(
      (name) => HOME_FACET_PARAMS.has(name) && url.searchParams.get(name) === ""
    );
  }
  return (
    rest.length === 0 &&
    (STORY_SSR_PATH.test(url.pathname) || ARCHIVE_SSR_PATH.test(url.pathname))
  );
}

export function isGlobalWriteAllowed(key: Request, settled: boolean): boolean {
  return settled || !STORY_SSR_PATH.test(new URL(key.url).pathname);
}

export async function purgeStoryHtml(
  env: GlobalHtmlCacheEnv,
  itemIds: readonly string[]
): Promise<void> {
  if (!env.OG_CACHE || itemIds.length === 0) return;
  try {
    await Promise.all(
      itemIds.map((id) => env.OG_CACHE?.put(staticOffKey(id), ""))
    );
  } catch (error) {
    console.error("purgeStoryHtml failed", error);
  }
}

export function globalHtmlCache(
  _env: GlobalHtmlCacheEnv
): GlobalHtmlCache | null {
  return null;
}

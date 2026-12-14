import {
  ARCHIVE_SSR_PATH,
  edgeCacheVersion,
  HOME_FACET_PARAMS,
  STORY_SSR_PATH,
} from "./edge-cache-routes";
import { CONTENT_VERSION_PARAM, EDGE_CACHE_STALE_S } from "./edge-cache-window";
import { SITE_URL } from "./site";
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

const STORY_ID = /([0-9a-f]{8})[0-9a-f]*$/;

async function editedSince(
  db: D1Database,
  pathname: string,
  storedAt: number
): Promise<boolean> {
  const prefix = STORY_ID.exec(pathname)?.[1];
  if (!prefix) return false;
  const row = await db
    .prepare(
      "SELECT 1 FROM item_content_log WHERE item_id >= ? AND item_id < ? AND created_at >= ? LIMIT 1"
    )
    .bind(prefix, `${prefix}g`, storedAt)
    .first();
  return row !== null;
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

export function storyHtmlCacheKeys(itemId: string): Request[] {
  const id = itemId.slice(0, 8);
  const version = edgeCacheVersion(`/${id}`);
  return ["lang", "__l"].flatMap((param) =>
    ["en", "vi"].map(
      (lang) => new Request(`${SITE_URL}/${id}?${param}=${lang}&__v=${version}`)
    )
  );
}

export async function purgeStoryHtml(
  env: GlobalHtmlCacheEnv,
  itemIds: readonly string[]
): Promise<void> {
  if (!env.OG_CACHE || itemIds.length === 0) return;
  const keys = itemIds.flatMap(storyHtmlCacheKeys).map(objectKeyFor);
  try {
    for (let i = 0; i < keys.length; i += 1000) {
      await env.OG_CACHE.delete(keys.slice(i, i + 1000));
    }
    await Promise.all(
      itemIds.map((id) => env.OG_CACHE?.put(staticOffKey(id), ""))
    );
  } catch (error) {
    console.error("purgeStoryHtml failed", error);
  }
}

const KEY_PREFIX = "html/";

function objectKeyFor(key: Request): string {
  if (contentVersionOf(key) === null) {
    return `${KEY_PREFIX}${encodeURIComponent(key.url)}`;
  }
  const url = new URL(key.url);
  url.searchParams.delete(CONTENT_VERSION_PARAM);
  return `${KEY_PREFIX}${encodeURIComponent(url.toString())}`;
}

function contentVersionOf(key: Request): string | null {
  return new URL(key.url).searchParams.get(CONTENT_VERSION_PARAM);
}

async function gzip(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

async function gunzip(body: ArrayBuffer): Promise<string> {
  const stream = new Blob([body])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

export function globalHtmlCache(
  env: GlobalHtmlCacheEnv
): GlobalHtmlCache | null {
  const bucket = env.OG_CACHE;
  const version = env.CF_VERSION_METADATA?.id;
  if (!(bucket && version)) return null;
  const objectKey = objectKeyFor;
  const nowS = () => Math.floor(Date.now() / 1000);
  return {
    async get(key) {
      try {
        const object = await bucket.get(objectKey(key));
        const meta = object?.customMetadata;
        if (!(object && meta)) return null;
        if (Number(meta.expiresAt) <= nowS()) return null;
        if (meta.version !== version && meta.settled !== "1") return null;
        const content = contentVersionOf(key);
        if (content !== null && meta.content !== content) return null;
        const value =
          meta.encoding === "gzip"
            ? await gunzip(await object.arrayBuffer())
            : await object.text();
        const split = value.indexOf("\n");
        if (split === -1) return null;
        const { headers } = JSON.parse(value.slice(0, split)) as {
          headers: [string, string][];
        };
        const response = new Response(value.slice(split + 1), { headers });
        const { pathname } = new URL(key.url);
        if (env.DB && meta.settled === "1" && STORY_SSR_PATH.test(pathname)) {
          const storedAt = Number(response.headers.get("x-aidr-stored-at"));
          if (await editedSince(env.DB, pathname, storedAt)) return null;
        }
        return response;
      } catch {
        return null;
      }
    },
    async put(key, stored, fresh, settled = false) {
      try {
        const content = contentVersionOf(key);
        const head = JSON.stringify({ headers: [...stored.headers] });
        const body = await gzip(`${head}\n${await stored.text()}`);
        await bucket.put(objectKey(key), body, {
          customMetadata: {
            version,
            expiresAt: String(nowS() + fresh + EDGE_CACHE_STALE_S),
            encoding: "gzip",
            ...(settled ? { settled: "1" } : {}),
            ...(content !== null ? { content } : {}),
          },
        });
      } catch {}
    },
  };
}

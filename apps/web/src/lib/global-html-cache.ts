/**
 * R2 copy of the Worker cache's entry (`edge-cache.ts`), so a colo with an
 * empty or stale cache serves another colo's render instead of rendering.
 * The object body is the stored entry itself, gzipped: one line of JSON
 * headers, then the HTML. There is one object per cache key under `html/`,
 * overwritten in place. Its custom metadata carries the deployed version id,
 * an expiry, and whether the render was settled.
 *
 * A copy is read while its expiry holds and either the version matches or
 * the copy is settled. A settled page (a story past its rank window, a past
 * day) does not change between builds, and its HTML names chunks the deploy
 * carries for `ASSET_RETENTION_MS` after the build that rendered it was
 * replaced; the settled lifetime stays under that (html-cache.test.ts).
 * Without that exception every deploy (several a day) would orphan the
 * archive's copies, and crawlers revisit an archive story less than daily.
 */
import {
  ARCHIVE_SSR_PATH,
  HOME_FACET_PARAMS,
  STORY_SSR_PATH,
} from "./edge-cache-routes";
import {
  CONTENT_VERSION_PARAM,
  EDGE_CACHE_STALE_S,
  EDGE_CACHE_VERSION,
} from "./edge-cache-window";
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

/**
 * Whether a story's text changed after `storedAt` (epoch seconds): every
 * title and summary edit (suggestion, admin, backfill, translation) writes an
 * `item_content_log` row. One indexed read, so a settled copy can live for
 * days and still drop the moment its story is edited.
 */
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

/**
 * Keys whose entries are shared across colos, each in exactly one language:
 * the homepage, unfiltered or with its `tag`/`category` facet blanked by
 * `normalizedCacheUrl`; story pages; day and week archives. `?q=` and any
 * other param would make the key count, and so the R2 writes, unbounded.
 */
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

/**
 * A story is written to R2 only once settled: a story still in its rank
 * window is fresh for minutes, and crawlers spread over colos rarely ask for
 * it twice in that time (about 5% would hit), so its writes would cost a
 * quarter of the account's free class A operations for almost no CPU.
 */
export function isGlobalWriteAllowed(key: Request, settled: boolean): boolean {
  return settled || !STORY_SSR_PATH.test(new URL(key.url).pathname);
}

/**
 * Every cache key a story's page is stored under: its canonical path in each
 * language, keyed by `?lang=` or, bare, by the resolved `__l`.
 */
export function storyHtmlCacheKeys(itemId: string): Request[] {
  const path = `${SITE_URL}/${itemId.slice(0, 8)}`;
  return ["lang", "__l"].flatMap((param) =>
    ["en", "vi"].map(
      (lang) =>
        new Request(`${path}?${param}=${lang}&__v=${EDGE_CACHE_VERSION}`)
    )
  );
}

/**
 * Drop the R2 copies of these stories' pages after an editorial change
 * (reject, restore, re-rate, unmerge). Colos notice within
 * `EDGE_CACHE_FRESH_MAX_S`; deletes are free R2 operations. Also marks each
 * story's static file out of service (`staticOffKey`), which the Worker
 * checks before serving it. Never throws.
 */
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

/** Prefix of every object this tier writes to the shared bucket. */
const KEY_PREFIX = "html/";

/**
 * The content version stays out of the object name, so each edition page
 * keeps one object that the next version overwrites; the version is checked
 * from the object's metadata instead.
 */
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

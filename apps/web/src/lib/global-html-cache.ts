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
 * archive's copies, and crawlers revisit a settled story about once a day.
 */
import {
  ARCHIVE_SSR_PATH,
  HOME_FACET_PARAMS,
  STORY_SSR_PATH,
} from "./edge-cache-routes";
import { EDGE_CACHE_STALE_S } from "./edge-cache-window";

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
    (name) => name !== "__v" && !LOCALE_KEY_PARAMS.has(name)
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

/** Prefix of every object this tier writes to the shared bucket. */
const KEY_PREFIX = "html/";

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
  const objectKey = (key: Request) =>
    `${KEY_PREFIX}${encodeURIComponent(key.url)}`;
  const nowS = () => Math.floor(Date.now() / 1000);
  return {
    async get(key) {
      try {
        const object = await bucket.get(objectKey(key));
        const meta = object?.customMetadata;
        if (!(object && meta)) return null;
        if (Number(meta.expiresAt) <= nowS()) return null;
        if (meta.version !== version && meta.settled !== "1") return null;
        const value =
          meta.encoding === "gzip"
            ? await gunzip(await object.arrayBuffer())
            : await object.text();
        const split = value.indexOf("\n");
        if (split === -1) return null;
        const { headers } = JSON.parse(value.slice(0, split)) as {
          headers: [string, string][];
        };
        return new Response(value.slice(split + 1), { headers });
      } catch {
        return null;
      }
    },
    async put(key, stored, fresh, settled = false) {
      try {
        const head = JSON.stringify({ headers: [...stored.headers] });
        const body = await gzip(`${head}\n${await stored.text()}`);
        await bucket.put(objectKey(key), body, {
          customMetadata: {
            version,
            expiresAt: String(nowS() + fresh + EDGE_CACHE_STALE_S),
            encoding: "gzip",
            ...(settled ? { settled: "1" } : {}),
          },
        });
      } catch {}
    },
  };
}

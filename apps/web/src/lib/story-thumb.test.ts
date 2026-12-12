/**
 * The render job and `/api/thumb` meet in R2. The defects guarded here: the
 * job drawing a different URL than clients ask for (a thumbnail nobody gets),
 * an upload stored for a picture the story does not carry, a body served as
 * `image/webp` that is not one, a stored key replaced under its immutable
 * URL, and an SVG or garbage reaching R2.
 */
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DbReader } from "./db";
import { listOgCardCandidates } from "./og-cards";
import { mapStoryRow } from "./story-queries";
import {
  fetchThumbSource,
  MAX_RENDER_SOURCE_BYTES,
  MAX_THUMB_BYTES,
  MAX_THUMB_SOURCE_BYTES,
  originalBehindResizer,
  storeStoryThumb,
  storyThumbKey,
  THUMB_SIDE,
  thumbSourcesFromRows,
} from "./story-thumb";
import { resizeStoryThumb } from "./story-thumb-resize";
import { sanitizeImageUrl, thumbRouteUrl } from "./tldr-images";

const ID = "a1".repeat(32);
const IMAGE = "https://cdn.example.com/hero.jpg?w=1200&utm_source=feed";
const SOURCE = sanitizeImageUrl(IMAGE) as string;
const WEBP = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 pixels");

let sqlite: DatabaseSync;
let objects: Map<string, Uint8Array>;

const db = {
  prepare(sql: string) {
    let args: unknown[] = [];
    const stmt = {
      bind: (...a: unknown[]) => {
        args = a;
        return stmt;
      },
      first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
      all: async () => ({
        results: sqlite.prepare(sql).all(...(args as never[])),
      }),
    };
    return stmt;
  },
} as unknown as DbReader;

const bucket = {
  put: async (key: string, bytes: Uint8Array) => {
    if (objects.has(key)) return null;
    objects.set(key, bytes);
    return {};
  },
} as unknown as R2Bucket;

function upload(
  u: string,
  body: Uint8Array = WEBP,
  type = "image/webp"
): Promise<Response> {
  const request = new Request(
    `https://aidr.today/api/admin/thumbs/${ID}?u=${encodeURIComponent(u)}`,
    {
      method: "PUT",
      body: new Uint8Array(body),
      headers: {
        "Content-Type": type,
        "Content-Length": String(body.byteLength),
      },
    }
  );
  return storeStoryThumb(db, bucket, ID, request);
}

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE items (id TEXT PRIMARY KEY, url TEXT, title TEXT,
    category TEXT, published_at INTEGER, source_lang TEXT, image_url TEXT,
    media_manifest TEXT, status TEXT);
    CREATE TABLE translations (item_id TEXT, lang TEXT, title TEXT);
    CREATE TABLE story_og_cards (item_id TEXT, lang TEXT, hash TEXT,
      photoless INTEGER, rendered_at INTEGER)`);
  sqlite
    .prepare(
      "INSERT INTO items VALUES (?, ?, 'T', NULL, 1000, 'en', ?, NULL, 'published')"
    )
    .run(ID, "https://publisher.example.com/story", IMAGE);
  objects = new Map();
});

describe("thumbnail sources", () => {
  it("draws the URL the feed rows ask /api/thumb for", () => {
    const row = {
      id: ID,
      url: "https://publisher.example.com/story",
      title: "T",
      published_at: 1000,
      image_url: IMAGE,
      media_manifest: null,
    };
    const [{ source }] = thumbSourcesFromRows([row]);
    const item = mapStoryRow(row, []);
    expect(thumbRouteUrl(ID, item?.image_url)).toBe(
      `/api/thumb/${ID}?u=${encodeURIComponent(source)}`
    );
  });

  it("skips a story without a picture or with a private one", () => {
    const row = { id: ID, url: "https://p.example.com/s", title: "T" };
    expect(
      thumbSourcesFromRows([
        { ...row, image_url: null },
        { ...row, image_url: "http://10.0.0.1/x.png" },
      ])
    ).toEqual([]);
  });

  it("pages the candidates back by publish time for a backfill", async () => {
    const now = 2000 * 1000;
    expect(
      await listOgCardCandidates(db, { limit: 5, now, before: 999 })
    ).toEqual([]);
    expect(
      await listOgCardCandidates(db, { limit: 5, now, before: 1000 })
    ).toHaveLength(1);
    expect(await listOgCardCandidates(db, { limit: 5, now })).toHaveLength(1);
  });
});

describe("thumbnail upload", () => {
  it("stores under the key of the source, once", async () => {
    const first = await upload(SOURCE);
    expect(first.status).toBe(201);
    expect([...objects.keys()]).toEqual([await storyThumbKey(SOURCE)]);

    const again = await upload(
      SOURCE,
      new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 other")
    );
    expect(await again.json()).toMatchObject({ stored: false });
    expect(objects.get(await storyThumbKey(SOURCE))).toEqual(WEBP);
  });

  it("refuses a picture the story does not carry", async () => {
    expect((await upload("https://cdn.example.com/other.jpg")).status).toBe(
      404
    );
    sqlite.exec("UPDATE items SET status = 'merged'");
    expect((await upload(SOURCE)).status).toBe(404);
    expect(objects.size).toBe(0);
  });

  it("refuses a body that is not a small WebP", async () => {
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    expect((await upload(SOURCE, png)).status).toBe(415);
    expect((await upload(SOURCE, WEBP, "image/png")).status).toBe(415);
    const huge = new Uint8Array(MAX_THUMB_BYTES + 1);
    huge.set(WEBP);
    expect((await upload(SOURCE, huge)).status).toBe(413);
    expect(objects.size).toBe(0);
  });
});

describe("thumbnail resize", () => {
  it("covers the square with a WebP far smaller than the source", async () => {
    const noise = Buffer.alloc(1200 * 630 * 3);
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 31) % 251;
    const source = await sharp(noise, {
      raw: { width: 1200, height: 630, channels: 3 },
    })
      .jpeg()
      .toBuffer();
    const thumb = await resizeStoryThumb(source);
    expect(thumb).not.toBeNull();
    const meta = await sharp(thumb as Uint8Array).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual([
      "webp",
      THUMB_SIDE,
      THUMB_SIDE,
    ]);
    expect(thumb?.byteLength).toBeLessThan(MAX_THUMB_BYTES);
  });

  it("refuses an SVG and bytes that are not an image", async () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'
    );
    expect(await resizeStoryThumb(svg)).toBeNull();
    expect(
      await resizeStoryThumb(new TextEncoder().encode("<html>"))
    ).toBeNull();
  });
});

describe("originalBehindResizer", () => {
  const wrap = (inner: string) =>
    `https://www.politico.com/dims4/default/resize/1200/quality/90/format/jpg?url=${encodeURIComponent(inner)}`;

  it("returns the wrapped file of a dims resizer URL", () => {
    const inner = "https://static.politico.com/b4/68/x/downloads/1";
    expect(originalBehindResizer(wrap(inner))).toBe(inner);
  });

  it("returns null for a plain image, a path that is not a resizer, and an unsafe or missing original", () => {
    expect(
      originalBehindResizer("https://cdn.example.com/hero.jpg")
    ).toBeNull();
    expect(
      originalBehindResizer(
        "https://cdn.example.com/other/path?url=https%3A%2F%2Fcdn.example.com%2Fx.jpg"
      )
    ).toBeNull();
    expect(originalBehindResizer(wrap("http://10.0.0.1/x.jpg"))).toBeNull();
    expect(
      originalBehindResizer(
        "https://www.politico.com/dims4/default/resize/1200?w=3"
      )
    ).toBeNull();
  });
});

describe("fetchThumbSource size cap", () => {
  afterEach(() => vi.unstubAllGlobals());

  const big = (bytes: number) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(new Uint8Array(bytes), {
            headers: {
              "content-type": "image/jpeg",
              "content-length": String(bytes),
            },
          })
      )
    );
  };

  it("keeps the route's cap by default and lets the render job take a larger original", async () => {
    const wire = MAX_THUMB_SOURCE_BYTES + 800_000; // an 8.8 MB wire photo
    big(wire);
    expect(await fetchThumbSource(SOURCE)).toBeNull();
    expect(
      (await fetchThumbSource(SOURCE, 20_000, MAX_RENDER_SOURCE_BYTES))
        ?.byteLength
    ).toBe(wire);
  });
});

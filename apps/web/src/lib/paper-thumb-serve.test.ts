import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PAPER_THUMB_H,
  PAPER_THUMB_W,
  paperThumbKey,
  servePaperThumb,
} from "./paper-thumb-serve";

const FIGURE = "https://arxiv.org/html/2508.02739v1/img/Overview.png";
const HF_CARD =
  "https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2508.02739.png";

let row: {
  thumbnail_url: string | null;
  thumbnail_source: string | null;
} | null;
let fetched: string[];
let transforms: Array<Record<string, unknown>>;
let objects: Map<string, { body: Uint8Array; type: string }>;
let misses: Set<string>;
let sourceOk: boolean;
let transformFails: boolean;

const db = {
  prepare: () => ({ bind: () => ({ first: async () => row }) }),
} as unknown as D1Database;

const bucket = {
  get: async (key: string) => {
    const hit = objects.get(key);
    return hit
      ? { body: hit.body, httpMetadata: { contentType: hit.type } }
      : null;
  },
  put: async (
    key: string,
    value: Uint8Array,
    opts?: { httpMetadata?: { contentType?: string } }
  ) => {
    objects.set(key, {
      body: value,
      type: opts?.httpMetadata?.contentType ?? "image/webp",
    });
    return {};
  },
} as unknown as R2Bucket;

const images = {
  input: () => ({
    transform: (options: Record<string, unknown>) => {
      transforms.push(options);
      return {
        output: async () => {
          if (transformFails) throw new Error("decode failed");
          return {
            response: () =>
              new Response("webp-bytes", {
                headers: { "content-type": "image/webp" },
              }),
          };
        },
      };
    },
  }),
} as unknown as ImagesBinding;

const cache = {
  match: async (req: Request) =>
    misses.has(req.url) ? new Response() : undefined,
  put: async (req: Request) => {
    misses.add(req.url);
  },
} as unknown as Cache;

const env = (withImages = true) => ({
  db,
  bucket,
  images: withImages ? images : undefined,
  cache,
  background: async (work: Promise<unknown>) => {
    await work;
  },
  origin: "https://aidr.today",
});

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
]);

beforeEach(() => {
  row = { thumbnail_url: FIGURE, thumbnail_source: "figure" };
  fetched = [];
  transforms = [];
  objects = new Map();
  misses = new Set();
  sourceOk = true;
  transformFails = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      fetched.push(String(input));
      return sourceOk
        ? new Response(new Uint8Array([1, 2, 3, 4]), {
            headers: { "content-type": "image/png" },
          })
        : new Response("gone", { status: 404 });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("servePaperThumb", () => {
  it("fetches the stored source once, draws a 16:9 WebP, keeps it in R2 and serves it for a year", async () => {
    const res = await servePaperThumb(env(), "2508.02739");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toContain("max-age=31536000");
    expect(fetched).toEqual([FIGURE]);
    expect(transforms[0]).toMatchObject({
      width: PAPER_THUMB_W,
      height: PAPER_THUMB_H,
    });
    expect(PAPER_THUMB_W / PAPER_THUMB_H).toBeCloseTo(16 / 9, 2);
    expect(objects.has(await paperThumbKey(FIGURE))).toBe(true);
  });

  it("serves the second request from R2 with no fetch and no draw", async () => {
    await servePaperThumb(env(), "2508.02739");
    fetched = [];
    transforms = [];
    const res = await servePaperThumb(env(), "2508.02739");
    expect(res.status).toBe(200);
    expect(fetched).toEqual([]);
    expect(transforms).toEqual([]);
  });

  it("keeps a whole figure on white, and crops a social card to fill the frame", async () => {
    await servePaperThumb(env(), "2508.02739");
    expect(transforms[0]).toMatchObject({ fit: "pad", background: "#ffffff" });
    row = { thumbnail_url: HF_CARD, thumbnail_source: "hf" };
    await servePaperThumb(env(), "2508.02739");
    expect(transforms[1]).toMatchObject({ fit: "cover" });
  });

  it("serves the fetched raster when Cloudflare Images throws or is missing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        fetched.push(String(input));
        return new Response(PNG, {
          headers: { "content-type": "image/png" },
        });
      })
    );
    transformFails = true;
    const thrown = await servePaperThumb(env(), "2508.02739");
    expect(thrown.status).toBe(200);
    expect(thrown.headers.get("content-type")).toBe("image/png");
    expect(thrown.headers.get("location")).toBeNull();
    expect(new Uint8Array(await thrown.arrayBuffer())).toEqual(PNG);
    objects.clear();
    const missing = await servePaperThumb(env(false), "2508.02739");
    expect(missing.status).toBe(200);
    expect(missing.headers.get("content-type")).toBe("image/png");
  });

  it("answers 404, never a redirect to the publisher, when the source cannot be fetched or drawn", async () => {
    sourceOk = false;
    const gone = await servePaperThumb(env(), "2508.02739");
    expect(gone.status).toBe(404);
    expect(gone.headers.get("location")).toBeNull();
    sourceOk = true;
    transformFails = true;
    misses.clear();
    const broken = await servePaperThumb(env(), "2508.02739");
    expect(broken.status).toBe(404);
    expect(broken.headers.get("location")).toBeNull();
  });

  it("remembers a miss, so a broken source is not fetched again on every view", async () => {
    sourceOk = false;
    await servePaperThumb(env(), "2508.02739");
    await servePaperThumb(env(), "2508.02739");
    expect(fetched).toHaveLength(1);
  });

  it("fetches nothing for a paper with no row, no picture, a bad id or a stored address the proxy refuses", async () => {
    row = null;
    expect((await servePaperThumb(env(), "2508.02739")).status).toBe(404);
    row = { thumbnail_url: null, thumbnail_source: null };
    expect((await servePaperThumb(env(), "2508.02739")).status).toBe(404);
    row = {
      thumbnail_url: "https://evil.example/x.png",
      thumbnail_source: "figure",
    };
    expect((await servePaperThumb(env(), "2508.02739")).status).toBe(404);
    row = { thumbnail_url: FIGURE, thumbnail_source: "figure" };
    expect((await servePaperThumb(env(), "../../etc/passwd")).status).toBe(404);
    expect(fetched).toEqual([]);
  });
});

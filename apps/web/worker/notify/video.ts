import { fetchWithSafeRedirectsResolved, redactUrlForLog } from "../enrich.js";
import {
  canonicalizeMediaImageUrl,
  canonicalizeMediaUrl,
  isGeneratedOgCard,
  type MediaAsset,
  mediaIdentityKey,
} from "../media.js";
import { preflightIvRemoteMedia } from "../telegram-iv.js";
import type { StoryPayload } from "./types.js";

/**
 * Bounded video preflight and delivery plan for the Telegram adapter.
 *
 * The Worker never downloads a video and never proxies one: Telegram fetches
 * the remote URL itself. Before that, a few Range requests prove the file is
 * small enough, MPEG-4, and of known duration. Anything unproven is skipped
 * with a reason and delivery falls back to the poster photo, then text.
 */

/**
 * Bot API `sendVideo` by HTTP URL: "20 MB". Decimal on purpose: a file just
 * over 20,000,000 bytes but under 20 MiB passed the old 20 MiB check and was
 * then rejected by Telegram, which sank the whole album (story 7b847b25).
 */
const TELEGRAM_VIDEO_URL_BYTES = 20_000_000;
const TELEGRAM_ALBUM_VIDEO_BYTES = 40 * 1024 * 1024;
/** Longest clip we post. Telegram has no cap; this keeps the channel tidy. */
export const TELEGRAM_VIDEO_MAX_SECONDS = 300;
export const TELEGRAM_ALBUM_MAX_ITEMS = 10;
const TELEGRAM_THUMBNAIL_BYTES = 200 * 1024;
const TELEGRAM_THUMBNAIL_SIDE = 320;

const HEAD_BYTES = 256 * 1024;
const MOOV_MAX_BYTES = 2 * 1024 * 1024;
const MAX_BOX_HOPS = 6;
const MAX_VIDEO_PROBES = 3;
const PROBE_TIMEOUT_MS = 8_000;
const MP4_MIME = "video/mp4";

type VideoSkipReason =
  | "animation"
  | "unsafe_url"
  | "unreachable"
  | "size_unknown"
  | "oversized"
  | "not_mp4"
  | "duration_unknown"
  | "too_long";

interface VideoProbe {
  ok: boolean;
  reason: VideoSkipReason | null;
  url: string | null;
  bytes: number | null;
  durationSeconds: number | null;
  /** Video track and no audio track: a GIF saved as MP4. Telegram makes it
   *  an animation, which `sendMediaGroup` refuses. */
  silent: boolean;
}

interface RangeResult {
  bytes: Uint8Array;
  total: number | null;
  contentType: string;
  url: string;
}

async function readRange(
  url: string,
  start: number,
  length: number
): Promise<RangeResult | null> {
  let res: Response;
  let finalUrl: string;
  try {
    ({ response: res, url: finalUrl } = await fetchWithSafeRedirectsResolved(
      url,
      {
        method: "GET",
        headers: {
          Range: `bytes=${start}-${start + length - 1}`,
          Accept: MP4_MIME,
        },
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      }
    ));
  } catch {
    return null;
  }
  const contentType = (res.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  // A 200 past offset 0 means the server ignored Range and would stream the
  // whole file, so only a first-window 200 is tolerated (and cancelled below).
  if (res.status !== 206 && !(res.status === 200 && start === 0)) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const range = res.headers.get("content-range")?.match(/\/(\d+)\s*$/);
  const declared = Number(res.headers.get("content-length"));
  const total = range
    ? Number(range[1])
    : res.status === 200 && Number.isFinite(declared) && declared > 0
      ? declared
      : null;
  const out = new Uint8Array(length);
  let read = 0;
  try {
    const reader = res.body?.getReader();
    if (reader) {
      while (read < length) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        const slice = value.subarray(0, length - read);
        out.set(slice, read);
        read += slice.byteLength;
      }
      await reader.cancel().catch(() => undefined);
    }
  } catch {
    return null;
  }
  return { bytes: out.subarray(0, read), total, contentType, url: finalUrl };
}

function view(b: Uint8Array): DataView {
  return new DataView(b.buffer, b.byteOffset, b.byteLength);
}

function u32(b: Uint8Array, at: number): number {
  return view(b).getUint32(at);
}

function u64(b: Uint8Array, at: number): number {
  return u32(b, at) * 2 ** 32 + u32(b, at + 4);
}

function fourcc(b: Uint8Array, at: number): string {
  return String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
}

interface BoxHeader {
  type: string;
  size: number;
  headerSize: number;
}

function readBoxHeader(b: Uint8Array, at: number): BoxHeader | null {
  if (at + 8 > b.byteLength) return null;
  const type = fourcc(b, at + 4);
  const size32 = u32(b, at);
  if (size32 === 1) {
    if (at + 16 > b.byteLength) return null;
    return { type, size: u64(b, at + 8), headerSize: 16 };
  }
  return { type, size: size32, headerSize: 8 };
}

export function isMp4Container(head: Uint8Array): boolean {
  const box = readBoxHeader(head, 0);
  if (box?.type !== "ftyp" || box.size < 12) return false;
  return fourcc(head, box.headerSize) !== "qt  ";
}

export function parseMoovDuration(moov: Uint8Array): number | null {
  const outer = readBoxHeader(moov, 0);
  if (outer?.type !== "moov") return null;
  let at = outer.headerSize;
  while (at + 8 <= moov.byteLength) {
    const box = readBoxHeader(moov, at);
    if (!box || box.size < box.headerSize) return null;
    if (box.type === "mvhd") {
      const body = at + box.headerSize;
      const v1 = moov[body] === 1;
      const scaleAt = body + (v1 ? 20 : 12);
      const durAt = scaleAt + 4;
      if (durAt + (v1 ? 8 : 4) > moov.byteLength) return null;
      const timescale = u32(moov, scaleAt);
      const duration = v1 ? u64(moov, durAt) : u32(moov, durAt);
      if (!timescale) return null;
      return duration / timescale;
    }
    at += box.size;
  }
  return null;
}

/** The first `hdlr` handler type under each `trak` of a `moov` box. */
function trackHandlers(moov: Uint8Array): string[] {
  const handlers: string[] = [];
  const children = (from: number, to: number) => {
    const out: (BoxHeader & { at: number })[] = [];
    for (let at = from; at + 8 <= to; ) {
      const box = readBoxHeader(moov, at);
      if (!box || box.size < box.headerSize) break;
      out.push({ ...box, at });
      at += box.size;
    }
    return out;
  };
  const outer = readBoxHeader(moov, 0);
  if (outer?.type !== "moov") return handlers;
  for (const trak of children(outer.headerSize, moov.byteLength)) {
    if (trak.type !== "trak") continue;
    const end = trak.at + trak.size;
    for (const mdia of children(trak.at + trak.headerSize, end)) {
      if (mdia.type !== "mdia") continue;
      for (const hdlr of children(
        mdia.at + mdia.headerSize,
        mdia.at + mdia.size
      )) {
        // version+flags (4), pre_defined (4), then the handler type.
        const typeAt = hdlr.at + hdlr.headerSize + 8;
        if (hdlr.type === "hdlr" && typeAt + 4 <= moov.byteLength) {
          handlers.push(fourcc(moov, typeAt));
        }
      }
    }
  }
  return handlers;
}

/** A video track and no audio track. A file with no readable tracks is not
 *  called silent: only a positive reading keeps a clip out of an album. */
export function isSilentClip(moov: Uint8Array): boolean {
  const handlers = trackHandlers(moov);
  return handlers.includes("vide") && !handlers.includes("soun");
}

async function findDuration(
  url: string,
  head: Uint8Array,
  total: number
): Promise<{ duration: number; silent: boolean } | null> {
  let cursor = 0;
  for (let hop = 0; hop < MAX_BOX_HOPS && cursor < total; hop++) {
    const header =
      cursor + 16 <= head.byteLength
        ? head.subarray(cursor)
        : ((await readRange(url, cursor, 16))?.bytes ?? null);
    const box = header ? readBoxHeader(header, 0) : null;
    if (!box || box.size < box.headerSize) return null;
    if (box.type === "moov") {
      if (box.size > MOOV_MAX_BYTES) return null;
      const body =
        cursor + box.size <= head.byteLength
          ? head.subarray(cursor, cursor + box.size)
          : ((await readRange(url, cursor, box.size))?.bytes ?? null);
      if (!body || body.byteLength < box.size) return null;
      const duration = parseMoovDuration(body);
      return duration === null
        ? null
        : { duration, silent: isSilentClip(body) };
    }
    cursor += box.size;
  }
  return null;
}

export async function probeVideo(url: string): Promise<VideoProbe> {
  const fail = (
    reason: VideoSkipReason,
    bytes: number | null = null,
    durationSeconds: number | null = null
  ): VideoProbe => ({
    ok: false,
    reason,
    url: null,
    bytes,
    durationSeconds,
    silent: false,
  });

  const canonical = canonicalizeMediaUrl(url);
  if (!canonical) return fail("unsafe_url");
  // `isFetchableUrl` refuses clear-text HTTP outside a few source hosts, so an
  // `http://` video never got past "unreachable" and the story went out as a
  // photo (story 7b847b25). Hosts that serve video 301 http to https anyway:
  // probe, and later send, the https form.
  const safe = canonical.replace(/^http:\/\//i, "https://");
  const head = await readRange(safe, 0, HEAD_BYTES);
  if (!head) return fail("unreachable");
  if (head.total === null) return fail("size_unknown");
  if (head.total > TELEGRAM_VIDEO_URL_BYTES) {
    return fail("oversized", head.total);
  }
  if (head.contentType !== MP4_MIME || !isMp4Container(head.bytes)) {
    return fail("not_mp4", head.total);
  }
  // Later hops and Telegram itself use the URL that answered: an http asset
  // that 301s to https is sent as https, so Telegram never meets the redirect.
  const resolved = canonicalizeMediaUrl(head.url) ?? safe;
  const found = await findDuration(resolved, head.bytes, head.total);
  if (found === null) return fail("duration_unknown", head.total);
  if (found.duration > TELEGRAM_VIDEO_MAX_SECONDS) {
    return fail("too_long", head.total, found.duration);
  }
  return {
    ok: true,
    reason: null,
    url: resolved,
    bytes: head.total,
    durationSeconds: Math.max(1, Math.round(found.duration)),
    silent: found.silent,
  };
}

interface PlannedVideo {
  url: string;
  poster: string | null;
  bytes: number;
  durationSeconds: number;
  silent: boolean;
}

type VideoItem =
  | { type: "video"; video: PlannedVideo }
  | { type: "photo"; url: string };

type VideoDelivery =
  | { method: "sendVideo"; video: PlannedVideo; thumbnail: string | null }
  | { method: "sendMediaGroup"; items: VideoItem[] };

async function legalThumbnail(poster: string | null): Promise<string | null> {
  if (!poster) return null;
  const probe = await preflightIvRemoteMedia(poster, {
    maxBytes: TELEGRAM_THUMBNAIL_BYTES,
  });
  const dims = probe.dimensions;
  const ok =
    probe.mime === "image/jpeg" &&
    dims !== null &&
    dims.width > 0 &&
    dims.width <= TELEGRAM_THUMBNAIL_SIDE &&
    dims.height <= TELEGRAM_THUMBNAIL_SIDE;
  return ok ? poster : null;
}

/** A still that may ride along with a video. A generated share card is the
 * headline as an image: email and the site keep it as the story's still, but
 * next to a video it adds nothing, so the video goes alone. */
function albumStill(raw: string | null | undefined): string | null {
  const url = canonicalizeMediaImageUrl(raw);
  return url && !isGeneratedOgCard(url) ? url : null;
}

export async function planVideoDelivery(
  story: StoryPayload,
  skips: string[] = []
): Promise<VideoDelivery | null> {
  const assets: MediaAsset[] = story.media_manifest?.assets ?? [];
  if (!assets.some((asset) => asset.type === "video")) return null;

  const seen = new Set<string>();
  const isNew = (type: "image" | "video", url: string): boolean => {
    const key = mediaIdentityKey(type, url);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  };

  const entries: VideoItem[] = [];
  let probes = 0;
  for (const asset of assets) {
    if (asset.type === "image") {
      const url = albumStill(asset.url);
      if (url && isNew("image", url)) entries.push({ type: "photo", url });
      continue;
    }
    const url = canonicalizeMediaUrl(asset.url);
    if (!url || !isNew("video", url) || probes >= MAX_VIDEO_PROBES) continue;
    probes++;
    const probe = await probeVideo(url);
    if (
      !probe.ok ||
      !probe.url ||
      probe.bytes === null ||
      probe.durationSeconds === null
    ) {
      skips.push(`video:${probe.reason}`);
      console.warn(
        `telegram video skipped for ${story.id} ${redactUrlForLog(url)}: ${probe.reason}`
      );
      continue;
    }
    const posterUrl = albumStill(asset.poster_url);
    entries.push({
      type: "video",
      video: {
        url: probe.url,
        poster: posterUrl && isNew("image", posterUrl) ? posterUrl : null,
        bytes: probe.bytes,
        durationSeconds: probe.durationSeconds,
        silent: probe.silent,
      },
    });
  }

  // A silent clip is an animation to Telegram, and an animation is refused in
  // an album (#1143). It goes out only as the whole post (`sendVideo`); next
  // to another clip or a still, the album carries those and the clip waits
  // for the photo path, which uses its poster.
  const clipCount = entries.filter((item) => item.type === "video").length;
  const standsAlone =
    clipCount === 1 && entries.every((item) => item.type === "video");
  const kept = standsAlone
    ? entries
    : entries.filter((item) => {
        if (item.type !== "video" || !item.video.silent) return true;
        skips.push("video:animation");
        console.warn(
          `telegram animation kept out of the album for ${story.id} ${redactUrlForLog(item.video.url)}`
        );
        return false;
      });
  const primaryItem = kept.find((item) => item.type === "video");
  if (primaryItem?.type !== "video") return null;
  const primary = primaryItem.video;
  const items: VideoItem[] = [primaryItem];
  if (primary.poster) items.push({ type: "photo", url: primary.poster });
  items.push(...kept.filter((item) => item !== primaryItem));

  const videos = items.filter((item) => item.type === "video");
  const stills = items.filter(
    (item) => item.type === "photo" && item.url !== primary.poster
  );
  if (videos.length === 1 && stills.length === 0) {
    return {
      method: "sendVideo",
      video: primary,
      thumbnail: await legalThumbnail(primary.poster),
    };
  }
  if (items.length > TELEGRAM_ALBUM_MAX_ITEMS) {
    skips.push("album:too_many_items");
    console.warn(`telegram album skipped for ${story.id}: too many items`);
    return null;
  }
  const videoBytes = videos.reduce(
    (sum, item) => sum + (item.type === "video" ? item.video.bytes : 0),
    0
  );
  if (videoBytes > TELEGRAM_ALBUM_VIDEO_BYTES) {
    skips.push("album:over_byte_budget");
    console.warn(`telegram album skipped for ${story.id}: over byte budget`);
    return null;
  }
  return { method: "sendMediaGroup", items };
}

export function buildVideoAlbumMedia(
  items: VideoItem[],
  caption: string
): Array<Record<string, unknown>> {
  return items.map((item, index) => {
    const base =
      item.type === "video"
        ? {
            type: "video",
            media: item.video.url,
            duration: item.video.durationSeconds,
            supports_streaming: true,
          }
        : { type: "photo", media: item.url };
    return index === 0 ? { ...base, caption, parse_mode: "HTML" } : base;
  });
}

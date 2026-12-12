import { SITE_URL } from "../../src/lib/site.js";
import { isPrivateHostname } from "../media.js";

export type TelegramPostKind = "story" | "digest" | "day_video";

type MediaVerdict = { ok: true } | { ok: false; reason: string };

const OK: MediaVerdict = { ok: true };

const REJECTED_IMAGE_TYPES = new Set([
  "gif",
  "svg",
  "avif",
  "bmp",
  "tif",
  "tiff",
  "heic",
  "heif",
  "ico",
]);

interface InputMedia {
  type?: unknown;
  media?: unknown;
  thumbnail?: unknown;
}

const SITE_HOSTNAME = new URL(SITE_URL).hostname.replace(/^www\./, "");

function parsePublicUrl(raw: unknown): URL | null {
  if (typeof raw !== "string") return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return isPrivateHostname(url.hostname) ? null : url;
}

function parseHttps(raw: unknown): URL | null {
  const url = parsePublicUrl(raw);
  return url?.protocol === "https:" ? url : null;
}

function isFirstPartyHost(url: URL): boolean {
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  return hostname === SITE_HOSTNAME || hostname === `www.${SITE_HOSTNAME}`;
}

function isFirstPartyStoryCard(raw: unknown): boolean {
  const url = parsePublicUrl(raw);
  return (
    url !== null &&
    isFirstPartyHost(url) &&
    /^\/api\/og\/[^/]+\/?$/i.test(url.pathname)
  );
}

function declaredImageType(url: URL): string | undefined {
  const path = url.pathname.replace(/\/+$/, "");
  const ext = path.match(/\.([a-z0-9]{2,5})$/i)?.[1];
  return (ext ?? url.searchParams.get("format") ?? undefined)?.toLowerCase();
}

export function imageVerdict(
  kind: TelegramPostKind,
  raw: unknown
): MediaVerdict {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: false, reason: "image:missing" };
  }
  const url = parseHttps(raw);
  if (!url) return { ok: false, reason: "image:unsafe_url" };
  if (kind !== "digest" && isFirstPartyStoryCard(url.toString())) {
    return { ok: false, reason: "image:first_party_card" };
  }
  const type = declaredImageType(url);
  if (type && REJECTED_IMAGE_TYPES.has(type)) {
    return { ok: false, reason: `image:unsupported_type:${type}` };
  }
  return OK;
}

function videoVerdict(raw: unknown): MediaVerdict {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: false, reason: "video:missing" };
  }
  return parseHttps(raw) ? OK : { ok: false, reason: "video:unsafe_url" };
}

function inputMediaVerdict(
  kind: TelegramPostKind,
  item: InputMedia | undefined
): MediaVerdict {
  if (item?.type !== "video") return imageVerdict(kind, item?.media);
  const video = videoVerdict(item.media);
  if (!video.ok || item.thumbnail === undefined) return video;
  return imageVerdict(kind, item.thumbnail);
}

export function previewVerdict(
  kind: TelegramPostKind,
  options: unknown
): MediaVerdict {
  const preview = options as
    | { url?: unknown; is_disabled?: unknown }
    | undefined;
  if (kind === "story" && preview?.is_disabled === true) return OK;
  if (!preview || preview.is_disabled === true || !preview.url) {
    return { ok: false, reason: "text:no_preview" };
  }
  const url = parsePublicUrl(preview.url);
  if (!url) return { ok: false, reason: "text:unsafe_url" };
  if (kind === "digest") return OK;
  if (isFirstPartyStoryCard(url.toString())) {
    return { ok: false, reason: "image:first_party_card" };
  }
  return kind === "story" && isFirstPartyHost(url)
    ? { ok: false, reason: "text:first_party_preview" }
    : OK;
}

export function checkTelegramMedia(
  kind: TelegramPostKind,
  method: string,
  body: Record<string, unknown>
): MediaVerdict {
  switch (method) {
    case "sendPhoto":
      return imageVerdict(kind, body.photo);
    case "sendVideo":
      return inputMediaVerdict(kind, {
        type: "video",
        media: body.video,
        thumbnail: body.thumbnail,
      });
    case "editMessageMedia":
      return inputMediaVerdict(kind, body.media as InputMedia | undefined);
    case "sendMediaGroup": {
      const media = Array.isArray(body.media)
        ? (body.media as InputMedia[])
        : [];
      if (media.length === 0) return { ok: false, reason: "album:empty" };
      for (const item of media) {
        const verdict = inputMediaVerdict(kind, item);
        if (!verdict.ok) return verdict;
      }
      return OK;
    }
    case "sendMessage":
    case "editMessageText":
      return previewVerdict(kind, body.link_preview_options);
    default:
      return OK;
  }
}

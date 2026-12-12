export type StoryOgMime =
  | "image/png"
  | "image/jpeg"
  | "image/gif"
  | "image/webp";

export type RasterFormat = "png" | "jpeg" | "gif" | "webp";

export interface RasterContainer {
  format: RasterFormat;
  mimeType: StoryOgMime;
  width: number;
  height: number;
}

export const MAX_STORY_OG_IMAGE_SIDE = 4096;
export const MAX_STORY_OG_IMAGE_PIXELS = 4_000_000;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const PNG_IHDR_TYPE = [0x49, 0x48, 0x44, 0x52];
const PNG_IEND_TAIL = [0x49, 0x45, 0x4e, 0x44];

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function matchesAt(bytes: Uint8Array, offset: number, expected: number[]) {
  if (offset < 0 || offset + expected.length > bytes.length) return false;
  for (let i = 0; i < expected.length; i += 1) {
    if (bytes[offset + i] !== expected[i]) return false;
  }
  return true;
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > bytes.length) return "";
  let out = "";
  for (let i = 0; i < length; i += 1)
    out += String.fromCharCode(bytes[offset + i]);
  return out;
}

function be16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function le16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function le24(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function le32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function be32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

export function detectRasterFormat(bytes: Uint8Array): RasterFormat | null {
  if (matchesAt(bytes, 0, PNG_SIGNATURE)) return "png";
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "jpeg";
  }
  if (asciiAt(bytes, 0, 6) === "GIF87a" || asciiAt(bytes, 0, 6) === "GIF89a") {
    return "gif";
  }
  if (asciiAt(bytes, 0, 4) === "RIFF" && asciiAt(bytes, 8, 4) === "WEBP") {
    return "webp";
  }
  return null;
}

function readPng(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 8 + 4 + 4 + 13 + 4) return null;
  if (be32(bytes, 8) !== 13) return null;
  if (!matchesAt(bytes, 12, PNG_IHDR_TYPE)) return null;
  if (bytes.length < 12) return null;
  const tail = bytes.length - 8;
  if (!matchesAt(bytes, tail, PNG_IEND_TAIL)) return null;
  if (
    bytes[tail - 4] !== 0 ||
    bytes[tail - 3] !== 0 ||
    bytes[tail - 2] !== 0 ||
    bytes[tail - 1] !== 0
  ) {
    return null;
  }
  return { width: be32(bytes, 16), height: be32(bytes, 20) };
}

function readJpeg(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4) return null;
  if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) {
    return null;
  }
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    let markerAt = offset;
    while (markerAt < bytes.length && bytes[markerAt] === 0xff) markerAt += 1;
    if (markerAt >= bytes.length) return null;
    const marker = bytes[markerAt];
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      offset = markerAt + 1;
      continue;
    }
    if (marker === 0xd9) return null;
    if (marker === 0xda) return null;
    const segment = markerAt + 1;
    if (segment + 2 > bytes.length) return null;
    const length = be16(bytes, segment);
    if (length < 2) return null;
    if (JPEG_SOF_MARKERS.has(marker)) {
      if (segment + 7 > bytes.length) return null;
      return {
        width: be16(bytes, segment + 5),
        height: be16(bytes, segment + 3),
      };
    }
    offset = segment + length;
  }
  return null;
}

function readGif(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 13) return null;
  if (bytes[bytes.length - 1] !== 0x3b) return null;
  return { width: le16(bytes, 6), height: le16(bytes, 8) };
}

function firstChunkPayloadLength(bytes: Uint8Array): number | null {
  const size = le32(bytes, 16);
  const padded = size + (size & 1);
  if (12 + 8 + padded > bytes.length) return null;
  return size;
}

function readWebp(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 30) return null;
  if (le32(bytes, 4) + 8 !== bytes.length) return null;
  const payload = firstChunkPayloadLength(bytes);
  if (payload === null) return null;
  const chunk = asciiAt(bytes, 12, 4);
  if (chunk === "VP8 ") {
    if (payload < 10) return null;
    if (!matchesAt(bytes, 23, [0x9d, 0x01, 0x2a])) return null;
    return {
      width: le16(bytes, 26) & 0x3fff,
      height: le16(bytes, 28) & 0x3fff,
    };
  }
  if (chunk === "VP8L") {
    if (payload < 5) return null;
    if (bytes[20] !== 0x2f) return null;
    const width = (le16(bytes, 21) & 0x3fff) + 1;
    const height =
      ((bytes[22] >> 6) | (bytes[23] << 2) | ((bytes[24] & 0x0f) << 10)) + 1;
    return { width, height };
  }
  if (chunk === "VP8X") {
    if (payload < 10) return null;
    return { width: le24(bytes, 24) + 1, height: le24(bytes, 27) + 1 };
  }
  return null;
}

export function readRasterContainer(bytes: Uint8Array): RasterContainer | null {
  const format = detectRasterFormat(bytes);
  if (!format) return null;
  const size =
    format === "png"
      ? readPng(bytes)
      : format === "jpeg"
        ? readJpeg(bytes)
        : format === "gif"
          ? readGif(bytes)
          : readWebp(bytes);
  if (!size) return null;
  const { width, height } = size;
  if (!Number.isInteger(width) || !Number.isInteger(height)) return null;
  if (width <= 0 || height <= 0) return null;
  if (width > MAX_STORY_OG_IMAGE_SIDE || height > MAX_STORY_OG_IMAGE_SIDE) {
    return null;
  }
  if (width * height > MAX_STORY_OG_IMAGE_PIXELS) return null;
  return {
    format,
    mimeType: `image/${format}` as StoryOgMime,
    width,
    height,
  };
}

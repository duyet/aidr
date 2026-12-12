import sharp from "sharp";
import { THUMB_QUALITY, THUMB_SIDE } from "./story-thumb";

const MAX_SOURCE_PIXELS = 40_000_000;

export async function resizeStoryThumb(
  bytes: Uint8Array
): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const input = sharp(bytes, { limitInputPixels: MAX_SOURCE_PIXELS });
    if ((await input.metadata()).format === "svg") return null;
    return new Uint8Array(
      await input
        .rotate()
        .resize(THUMB_SIDE, THUMB_SIDE, { fit: "cover" })
        .webp({ quality: THUMB_QUALITY })
        .toBuffer()
    );
  } catch {
    return null;
  }
}

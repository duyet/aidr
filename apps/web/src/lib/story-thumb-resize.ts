/**
 * The sharp resize of the thumbnail render job. Node only: nothing the Worker
 * bundles may import this module.
 */
import sharp from "sharp";
import { THUMB_QUALITY, THUMB_SIDE } from "./story-thumb";

/** A decoded RGBA pixel is 4 bytes, so this bounds a decode at 160 MB. */
const MAX_SOURCE_PIXELS = 40_000_000;

export async function resizeStoryThumb(
  bytes: Uint8Array
): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const input = sharp(bytes, { limitInputPixels: MAX_SOURCE_PIXELS });
    // The publisher's content type is not proof: sharp reads the bytes, and
    // it would rasterize an SVG served as a PNG.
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

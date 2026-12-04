// The blurred ground behind a picture that does not fill its box (every 9:16 picture, a wide 16:9 one).
// A CSS `filter: blur()` on a 4K page is repainted by software Chrome on every captured frame: ~1.5 s per frame
// on a 2160x3840 page, which tripled the daily render (#962). So the blur is baked once per image: shrunk to
// ~96 px and blurred, which the browser scales back up smoothly. The page only references the file.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** Edition-relative path of an image's baked fill. Depends on `src` alone, so the page is the same with or without ffmpeg. */
export const fillOf = (src) => `assets/fill/${basename(src)}.jpg`;

/** sigma 4 on 96 px is the old `blur(64px)` on a ~1500 px ground; saturation matches the old `saturate(1.4)`. */
const VF = "scale=96:-2:flags=area,gblur=sigma=4,eq=saturation=1.4";

/**
 * Bakes the fill of each image file under `dir` that has none yet. Returns the sources it could not bake, with why;
 * the caller prints them and render.mjs refuses to render a page that references a missing fill.
 */
export function bakeFills(dir, srcs) {
  const failed = [];
  for (const src of new Set(srcs)) {
    const out = join(dir, fillOf(src));
    if (existsSync(out)) continue;
    try {
      mkdirSync(dirname(out), { recursive: true });
      execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-y",
          "-i",
          join(dir, src),
          "-vf",
          VF,
          "-frames:v",
          "1",
          "-q:v",
          "3",
          out,
        ],
        { stdio: ["ignore", "ignore", "pipe"] }
      );
    } catch (e) {
      failed.push({
        src,
        why: String(e.stderr || e.message)
          .trim()
          .split("\n")[0],
      });
    }
  }
  return failed;
}

/** Fill files a built page references that are not next to it. */
export function missingFills(pageDir) {
  const html = readFileSync(join(pageDir, "index.html"), "utf8");
  return [...new Set(html.match(/assets\/fill\/[^"&)\s]+/g) ?? [])].filter(
    (f) => !existsSync(join(pageDir, f))
  );
}

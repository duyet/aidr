import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

export const fillOf = (src) => `assets/fill/${basename(src)}.jpg`;

const VF = "scale=96:-2:flags=area,gblur=sigma=4,eq=saturation=1.4";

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

export function missingFills(pageDir) {
  const html = readFileSync(join(pageDir, "index.html"), "utf8");
  return [...new Set(html.match(/assets\/fill\/[^"&)\s]+/g) ?? [])].filter(
    (f) => !existsSync(join(pageDir, f))
  );
}

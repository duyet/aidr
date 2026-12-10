/**
 * Screenshot history for /changelog. Pictures live in
 * public/media/changelog/<product>/v<version>/<screen>-<lang>.webp. A version
 * folder is written once and never replaced.
 *
 *   changelog:screenshots sync
 *       Rebuild src/content/changelog/screenshots.json from the folder and
 *       check the size budget.
 *   changelog:screenshots import-ios --version 0.1.29 --dir <artifact>
 *       <artifact> is the downloaded appstore-screenshots artifact of the
 *       ios-screenshots workflow (6.9/ or 6.3/ with <lang>-NN-<slug>.png).
 *       Writes 600 px WebP, the same size and names as public/media/ios.
 *   changelog:screenshots capture-web --version 0.1.24 [--base https://aidr.today]
 *       Headless Chrome (CHROME_BIN, default google-chrome) on the home page,
 *       light theme, computer and phone, English and Vietnamese.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildScreenshotManifest,
  SCREENSHOT_BUDGET,
  SCREENSHOT_PATH,
  webpSize,
} from "../src/lib/changelog/screenshots";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const FOLDER = join(WEB, "public/media/changelog");
const MANIFEST = join(WEB, "src/content/changelog/screenshots.json");

/** App Store shot slug to the screen name used on the site. */
const IOS_SCREENS: Record<string, string> = {
  today: "today",
  feed: "brief",
  story: "story",
  share: "share",
  calendar: "calendar",
  customize: "customize",
};

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

function sync(): void {
  let total = 0;
  const files = walk(FOLDER)
    .sort()
    .map((file) => {
      const path = relative(FOLDER, file);
      if (!SCREENSHOT_PATH.test(path)) {
        throw new Error(`unexpected file in the screenshot folder: ${path}`);
      }
      const bytes = statSync(file).size;
      if (bytes > SCREENSHOT_BUDGET.fileBytes) {
        throw new Error(`${path} is ${bytes} bytes, over the file budget`);
      }
      total += bytes;
      const size = webpSize(readFileSync(file));
      if (!size) throw new Error(`${path} is not a WebP file`);
      return { path, ...size };
    });
  if (total > SCREENSHOT_BUDGET.totalBytes) {
    throw new Error(`screenshot folder is ${total} bytes, over the budget`);
  }
  writeFileSync(
    MANIFEST,
    `${JSON.stringify(buildScreenshotManifest(files), null, 2)}\n`
  );
  console.log(`${files.length} screenshots, ${total} bytes`);
}

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

function newVersionFolder(product: string): string {
  const version = flag("version");
  if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error("--version X.Y.Z is required");
  }
  const dir = join(FOLDER, product, `v${version}`);
  if (existsSync(dir)) {
    throw new Error(
      `${dir} exists: a version's screenshots are never replaced`
    );
  }
  return dir;
}

async function toWebp(png: string, out: string, width: number): Promise<void> {
  const { default: sharp } = await import("sharp");
  await sharp(png)
    .flatten({ background: "#ffffff" })
    .resize({ width })
    .webp({ quality: 82, effort: 6 })
    .toFile(out);
}

async function importIos(): Promise<void> {
  const root = flag("dir");
  if (!root) throw new Error("--dir <artifact folder> is required");
  const src = ["6.9", "6.3", "screenshots/6.9", "screenshots/6.3"]
    .map((size) => join(root, size))
    .find((dir) => existsSync(dir));
  if (!src) throw new Error(`no 6.9 or 6.3 folder under ${root}`);
  const shots = readdirSync(src).flatMap((file) => {
    const m = file.match(/^(en|vi)-\d\d-([a-z0-9-]+)\.png$/);
    const screen = m ? IOS_SCREENS[m[2]] : undefined;
    return m && screen ? [{ file, lang: m[1], screen }] : [];
  });
  if (shots.length === 0) throw new Error(`no store screenshots in ${src}`);
  const dir = newVersionFolder("ios");
  mkdirSync(dir, { recursive: true });
  for (const shot of shots) {
    await toWebp(
      join(src, shot.file),
      join(dir, `${shot.screen}-${shot.lang}.webp`),
      600
    );
  }
}

const WEB_SHOTS = [
  { name: "home-desktop", window: "1440,900", width: 1200 },
  { name: "home-phone", window: "390,844", width: 390 },
];

async function captureWeb(): Promise<void> {
  const base = flag("base") ?? "https://aidr.today";
  const chrome = process.env.CHROME_BIN ?? "google-chrome";
  const dir = newVersionFolder("website");
  const tmp = mkdtempSync(join(tmpdir(), "changelog-shots-"));
  mkdirSync(dir, { recursive: true });
  for (const shot of WEB_SHOTS) {
    for (const lang of ["en", "vi"]) {
      const png = join(tmp, `${shot.name}-${lang}.png`);
      execFileSync(
        chrome,
        [
          "--headless=new",
          "--no-sandbox",
          "--hide-scrollbars",
          `--window-size=${shot.window}`,
          `--screenshot=${png}`,
          `${base}/?lang=${lang}`,
        ],
        { stdio: "inherit", timeout: 120_000 }
      );
      await toWebp(png, join(dir, `${shot.name}-${lang}.webp`), shot.width);
    }
  }
}

const command = process.argv[2];
if (command === "import-ios") await importIos();
else if (command === "capture-web") await captureWeb();
else if (command !== "sync") {
  throw new Error(
    "usage: changelog-screenshots.ts sync | import-ios | capture-web"
  );
}
sync();

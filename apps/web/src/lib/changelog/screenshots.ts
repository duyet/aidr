/**
 * Screenshot history for the changelog. Files live under
 * public/media/changelog/<product>/v<version>/<screen>-<lang>.webp and are
 * never replaced: a new version gets a new folder. The manifest
 * (src/content/changelog/screenshots.json) is rebuilt from the folder by
 * scripts/changelog-screenshots.ts, and screenshots.test.ts holds the folder
 * to a size budget.
 */
import type { Bilingual } from "../releases/types";
import type { ChangelogImage, ChangelogProduct } from "./types";

export const SCREENSHOT_URL_ROOT = "/media/changelog";

/** Path below the root. */
export const SCREENSHOT_PATH =
  /^(ios|website|extension)\/v(\d+\.\d+\.\d+)\/([a-z0-9-]+)-(en|vi)\.webp$/;

export const SCREENSHOT_BUDGET = {
  /** One picture. A 600 px phone screen is about 100 KB. */
  fileBytes: 250_000,
  /** The whole folder, which ships with every deploy. */
  totalBytes: 16_000_000,
};

export interface ScreenshotScreen {
  name: string;
  en?: string;
  vi?: string;
  width: number;
  height: number;
}

/** Keyed "<product>@<version>", e.g. "ios@0.1.28". */
export type ScreenshotManifest = Record<string, ScreenshotScreen[]>;

/** Screens in the order they are shown; an unknown screen goes last. */
const SCREENS: { name: string; label: Bilingual }[] = [
  { name: "today", label: { en: "Today", vi: "Hôm nay" } },
  { name: "brief", label: { en: "Feed", vi: "Feed" } },
  { name: "story", label: { en: "Story", vi: "Trang tin" } },
  { name: "share", label: { en: "Share card", vi: "Thẻ chia sẻ" } },
  { name: "customize", label: { en: "Reading settings", vi: "Tùy chỉnh đọc" } },
  { name: "calendar", label: { en: "Archive", vi: "Lưu trữ" } },
  {
    name: "home-desktop",
    label: { en: "Home page on a computer", vi: "Trang chủ trên máy tính" },
  },
  {
    name: "home-phone",
    label: { en: "Home page on a phone", vi: "Trang chủ trên điện thoại" },
  },
];

const SCREENSHOT: Bilingual = { en: "Screenshot", vi: "Ảnh chụp màn hình" };

const SHOWN_IN: Record<string, Bilingual> = {
  ios: { en: "iPhone app", vi: "ứng dụng iPhone" },
  website: { en: "website", vi: "trang web" },
  extension: { en: "Chrome extension", vi: "tiện ích Chrome" },
};

function screenRank(name: string): number {
  const i = SCREENS.findIndex((screen) => screen.name === name);
  return i === -1 ? SCREENS.length : i;
}

export function buildScreenshotManifest(
  files: { path: string; width: number; height: number }[]
): ScreenshotManifest {
  const byKey = new Map<string, Map<string, ScreenshotScreen>>();
  for (const file of files) {
    const m = file.path.match(SCREENSHOT_PATH);
    if (!m) throw new Error(`not a changelog screenshot path: ${file.path}`);
    const [, product, version, name, lang] = m;
    const key = `${product}@${version}`;
    const screens = byKey.get(key) ?? new Map<string, ScreenshotScreen>();
    const screen = screens.get(name) ?? {
      name,
      width: file.width,
      height: file.height,
    };
    screen[lang as "en" | "vi"] = `${SCREENSHOT_URL_ROOT}/${file.path}`;
    screens.set(name, screen);
    byKey.set(key, screens);
  }
  const manifest: ScreenshotManifest = {};
  for (const key of [...byKey.keys()].sort()) {
    manifest[key] = [...(byKey.get(key)?.values() ?? [])].sort(
      (a, b) =>
        screenRank(a.name) - screenRank(b.name) || a.name.localeCompare(b.name)
    );
  }
  return manifest;
}

export function screenshotImages(
  manifest: ScreenshotManifest,
  product: ChangelogProduct,
  version: string
): ChangelogImage[] {
  const where = SHOWN_IN[product];
  if (!where) return [];
  return (manifest[`${product}@${version}`] ?? [])
    .filter((screen) => screen.en)
    .map((screen) => {
      const label =
        SCREENS.find((known) => known.name === screen.name)?.label ??
        SCREENSHOT;
      return {
        en: screen.en as string,
        vi: screen.vi,
        width: screen.width,
        height: screen.height,
        alt: {
          en: `${label.en}, ${where.en} ${version}`,
          vi: `${label.vi}, ${where.vi} ${version}`,
        },
      };
    });
}

/** Pixel size from a WebP header (VP8, VP8L or VP8X), or null. */
export function webpSize(
  bytes: Uint8Array
): { width: number; height: number } | null {
  const tag = (at: number) =>
    String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (bytes.length < 30 || tag(0) !== "RIFF" || tag(8) !== "WEBP") return null;
  const chunk = tag(12);
  if (chunk === "VP8 ") {
    return {
      width: (bytes[26] | (bytes[27] << 8)) & 0x3fff,
      height: (bytes[28] | (bytes[29] << 8)) & 0x3fff,
    };
  }
  if (chunk === "VP8L") {
    return {
      width: 1 + (bytes[21] | ((bytes[22] & 0x3f) << 8)),
      height:
        1 + ((bytes[22] >> 6) | (bytes[23] << 2) | ((bytes[24] & 0x0f) << 10)),
    };
  }
  if (chunk === "VP8X") {
    return {
      width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
      height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
    };
  }
  return null;
}

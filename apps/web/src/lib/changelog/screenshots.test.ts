/**
 * The screenshot history ships with every deploy and only grows, so the
 * folder has a size budget, and the manifest must match the folder exactly:
 * a picture that is not listed is dead weight, and a listed one that is
 * missing is a broken image.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import manifest from "../../content/changelog/screenshots.json";
import {
  buildScreenshotManifest,
  SCREENSHOT_BUDGET,
  SCREENSHOT_PATH,
  screenshotImages,
  webpSize,
} from "./screenshots";

const FOLDER = fileURLToPath(
  new URL("../../../public/media/changelog", import.meta.url)
);

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

const files = walk(FOLDER).sort();

describe("changelog screenshots", () => {
  it("holds only versioned WebP files", () => {
    for (const file of files) {
      expect(relative(FOLDER, file)).toMatch(SCREENSHOT_PATH);
    }
  });

  it("stays inside the size budget", () => {
    const sizes = files.map((file) => statSync(file).size);
    for (const [i, bytes] of sizes.entries()) {
      expect(bytes, files[i]).toBeLessThanOrEqual(SCREENSHOT_BUDGET.fileBytes);
    }
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(
      SCREENSHOT_BUDGET.totalBytes
    );
  });

  it("matches the committed manifest (run changelog:screenshots sync)", () => {
    const built = buildScreenshotManifest(
      files.map((file) => {
        const size = webpSize(readFileSync(file));
        expect(size, file).not.toBeNull();
        return {
          path: relative(FOLDER, file),
          ...(size ?? { width: 0, height: 0 }),
        };
      })
    );
    expect(built).toEqual(manifest);
  });

  it("keeps the first iPhone captures from git history", () => {
    expect(Object.keys(manifest)).toContain("ios@0.1.8");
    expect(Object.keys(manifest)).toContain("ios@0.1.28");
  });
});

describe("screenshotImages", () => {
  const sample = {
    "ios@0.1.2": [
      {
        name: "today",
        en: "/a-en.webp",
        vi: "/a-vi.webp",
        width: 600,
        height: 1304,
      },
      { name: "story", vi: "/b-vi.webp", width: 600, height: 1304 },
    ],
  };

  it("labels a screen in both languages and skips one with no English file", () => {
    expect(screenshotImages(sample, "ios", "0.1.2")).toEqual([
      {
        en: "/a-en.webp",
        vi: "/a-vi.webp",
        width: 600,
        height: 1304,
        alt: {
          en: "Today, iPhone app 0.1.2",
          vi: "Hôm nay, ứng dụng iPhone 0.1.2",
        },
      },
    ]);
    expect(screenshotImages(sample, "ios", "0.1.3")).toEqual([]);
  });
});

describe("buildScreenshotManifest", () => {
  it("rejects a file outside the versioned layout", () => {
    expect(() =>
      buildScreenshotManifest([
        { path: "ios/today-en.webp", width: 1, height: 1 },
      ])
    ).toThrow();
  });
});

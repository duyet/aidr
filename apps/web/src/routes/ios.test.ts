import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../components/ios/IosScreens";
import {
  iosOgImagePath,
  iosOgImageUrl,
  iosSmartBannerMeta,
} from "../lib/ios-app";
import type { HeadTags } from "../lib/seo";
import { IOS_APP_STORE_ID, IOS_APP_STORE_URL } from "../lib/site";
import { SITEMAP_STATIC_PATHS } from "../lib/sitemap";
import { FEATURES, Route } from "./ios";

const publicDir = join(__dirname, "../../public");

function jpegSize(bytes: Buffer): [number, number] | null {
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    if (marker === 0xc0 || marker === 0xc2) {
      return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)];
    }
    i += 2 + bytes.readUInt16BE(i + 2);
  }
  return null;
}

function headFor(lang: "en" | "vi"): HeadTags {
  const head = Route.options.head;
  if (!head) throw new Error("/ios has no head");
  return head({
    match: { context: { lang }, pathname: "/ios", status: "success" },
  } as never) as HeadTags;
}

function metaContent(tags: HeadTags, key: string): string | undefined {
  const hit = tags.meta.find(
    (t) =>
      ("name" in t && t.name === key) || ("property" in t && t.property === key)
  );
  return hit && "content" in hit ? hit.content : undefined;
}

describe("iPhone app page", () => {
  it("links the country-neutral App Store listing, so every storefront resolves", () => {
    expect(IOS_APP_STORE_URL).toBe(
      `https://apps.apple.com/app/id${IOS_APP_STORE_ID}`
    );
  });

  it("asks Safari for the install banner with the live app id", () => {
    expect(iosSmartBannerMeta()).toEqual([
      { name: "apple-itunes-app", content: "app-id=6840882766" },
    ]);
  });

  it("passes the page URL so the banner Open button can land in the app", () => {
    expect(iosSmartBannerMeta("https://aidr.today/a1b2c3d4")).toEqual([
      {
        name: "apple-itunes-app",
        content: "app-id=6840882766, app-argument=https://aidr.today/a1b2c3d4",
      },
    ]);
  });

  it("lists the 0.1.22 and 0.1.23 features in both languages", () => {
    const names = FEATURES.map((f) => f.en[0]);
    expect(names).toEqual(
      expect.arrayContaining(["Story video", "Hashtags", "Story preview"])
    );
    for (const f of FEATURES) {
      expect(f.vi[0] && f.vi[1]).toBeTruthy();
    }
  });

  it("describes the four tabs, with search in its own tab and not on Today", () => {
    const text = new Map(FEATURES.map((f) => [f.en[0], f.en[1]]));
    for (const tab of ["Today", "Feed", "Archive", "Search"]) {
      expect(text.has(tab)).toBe(true);
    }
    expect(text.get("Today")).not.toMatch(/search|filter/i);
  });

  it("names every notification kind and the display settings, in both languages", () => {
    const find = (name: string) => FEATURES.find((f) => f.en[0] === name);
    const notify = find("Notifications");
    expect(notify?.en[1]).toMatch(/daily edition.*trending.*weekly/i);
    expect(notify?.vi[1]).toMatch(/hằng ngày.*Trending.*tuần/);
    expect(find("Display and text")?.vi[0]).toBe("Hiển thị và chữ");
  });

  it("is listed in the sitemap", () => {
    expect(SITEMAP_STATIC_PATHS).toContain("/ios");
  });

  it.each(["en", "vi"] as const)(
    "shares the %s card made from real screenshots, not the site card",
    (lang) => {
      const head = headFor(lang);
      expect(metaContent(head, "og:image")).toBe(iosOgImageUrl(lang));
      expect(metaContent(head, "twitter:image")).toBe(iosOgImageUrl(lang));
      expect(metaContent(head, "og:image:width")).toBe("1200");
      expect(metaContent(head, "og:image:height")).toBe("630");

      const path = join(publicDir, iosOgImagePath(lang));
      expect(existsSync(path), `${path} missing`).toBe(true);
      const bytes = readFileSync(path);
      expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xd8]);
      expect(jpegSize(bytes)).toEqual([1200, 630]);
      expect(bytes.length).toBeLessThan(300_000);
    }
  );

  it("gives the share cards a long cache rule, keyed by the file name", () => {
    const headers = readFileSync(join(publicDir, "_headers"), "utf8");
    for (const lang of ["en", "vi"] as const) {
      expect(headers).toContain(
        `${iosOgImagePath(lang)}\n  Cache-Control: public, max-age=2592000`
      );
    }
  });

  it("frames a real screenshot per screen in both languages, with notes in both", () => {
    for (const shot of SHOTS) {
      for (const lang of ["en", "vi"]) {
        expect(
          existsSync(join(publicDir, `media/ios/${shot.key}-${lang}.webp`))
        ).toBe(true);
      }
      expect(shot.callouts.length).toBeGreaterThan(0);
      for (const c of shot.callouts) {
        expect(c.en && c.vi).toBeTruthy();
        expect(c.top).toBeGreaterThanOrEqual(0);
        expect(c.top).toBeLessThanOrEqual(100);
        expect(c.left).toBeGreaterThanOrEqual(0);
        expect(c.left).toBeLessThanOrEqual(100);
      }
    }
  });

  it("names no feature the shipped app lacks", () => {
    const copy = SHOTS.flatMap((s) => [
      s.en,
      ...s.callouts.map((c) => c.en),
    ]).join(" ");
    expect(copy).not.toMatch(/\b(ask|explain|answer|push|logo)/i);
  });
});

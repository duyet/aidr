import { describe, expect, it } from "vitest";
import { iosSmartBannerMeta } from "../lib/ios-app";
import { IOS_APP_STORE_ID, IOS_APP_STORE_URL } from "../lib/site";
import { SITEMAP_STATIC_PATHS } from "../lib/sitemap";
import { FEATURES } from "./ios";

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
});

import { describe, expect, it } from "vitest";
import { iosSmartBannerMeta } from "../lib/ios-app";
import { IOS_APP_STORE_ID, IOS_APP_STORE_URL } from "../lib/site";
import { SITEMAP_STATIC_PATHS } from "../lib/sitemap";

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

  it("is listed in the sitemap", () => {
    expect(SITEMAP_STATIC_PATHS).toContain("/ios");
  });
});

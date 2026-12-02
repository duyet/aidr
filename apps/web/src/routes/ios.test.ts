import { describe, expect, it } from "vitest";
import { iosInstallLabel, iosSmartBannerMeta } from "../lib/ios-app";
import {
  IOS_APP_STORE_LIVE,
  IOS_APP_STORE_URL,
  IOS_INSTALL_URL,
  IOS_TESTFLIGHT_URL,
} from "../lib/site";
import { SITEMAP_STATIC_PATHS } from "../lib/sitemap";

describe("iPhone app page", () => {
  it("points at the install route that is actually live", () => {
    expect(IOS_INSTALL_URL).toBe(
      IOS_APP_STORE_LIVE ? IOS_APP_STORE_URL : IOS_TESTFLIGHT_URL
    );
  });

  it("makes no App Store claim or smart banner while the listing is not live", () => {
    if (IOS_APP_STORE_LIVE) return;
    expect(iosInstallLabel("en")).toMatch(/TestFlight/);
    expect(iosInstallLabel("vi")).toMatch(/TestFlight/);
    expect(iosSmartBannerMeta()).toEqual([]);
  });

  it("is listed in the sitemap", () => {
    expect(SITEMAP_STATIC_PATHS).toContain("/ios");
  });
});

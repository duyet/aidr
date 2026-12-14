import { describe, expect, it } from "vitest";
import { clerkProxyUrlForMode, isPinnedClerkAsset } from "./clerk-proxy-config";

const CANONICAL = "https://aidr.today/__clerk";

describe("clerkProxyUrlForMode", () => {
  it("builds with wrangler.toml's URL when nothing overrides it", () => {
    expect(clerkProxyUrlForMode("production", undefined, CANONICAL)).toBe(
      CANONICAL
    );
  });

  it("refuses a build whose proxy differs from wrangler.toml", () => {
    for (const configured of [
      "https://staging.aidr.today/__clerk",
      "http://localhost:3014/__clerk",
    ]) {
      expect(() =>
        clerkProxyUrlForMode("production", configured, CANONICAL)
      ).toThrow("must match wrangler.toml");
    }
  });

  it("never sends local dev to the production proxy", () => {
    expect(
      clerkProxyUrlForMode("development", undefined, CANONICAL)
    ).toBeUndefined();
    expect(
      clerkProxyUrlForMode("development", CANONICAL, CANONICAL)
    ).toBeUndefined();
  });

  it("keeps an explicit loopback proxy in development", () => {
    expect(
      clerkProxyUrlForMode(
        "development",
        "http://localhost:3014/__clerk",
        CANONICAL
      )
    ).toBe("http://localhost:3014/__clerk");
  });

  it("rejects an untrusted proxy URL in development", () => {
    expect(() =>
      clerkProxyUrlForMode(
        "development",
        "http://example.com/__clerk",
        CANONICAL
      )
    ).toThrow("explicit trusted absolute URL");
  });
});

describe("isPinnedClerkAsset", () => {
  it("matches a script at an exact version", () => {
    for (const path of [
      "/__clerk/npm/@clerk/clerk-js@6.50.1/dist/clerk.browser.js",
      "/__clerk/npm/@clerk/ui@1.47.2/dist/vendors_ui_10e788_1.47.2.js",
      "/__clerk/npm/@clerk/ui@2.0.0-beta.3/dist/ui.browser.js",
    ]) {
      expect(isPinnedClerkAsset(path)).toBe(true);
    }
  });

  it("leaves a floating version, the API and a bare package alone", () => {
    for (const path of [
      "/__clerk/npm/@clerk/clerk-js@6/dist/clerk.browser.js",
      "/__clerk/npm/@clerk/ui@1/dist/ui.browser.js",
      "/__clerk/npm/@clerk/clerk-js@latest/dist/clerk.browser.js",
      "/__clerk/npm/@clerk/clerk-js@6.50.1/",
      "/__clerk/npm/@clerk/clerk-js@6.50.1",
      "/__clerk/v1/client",
      "/__clerk/v1/environment",
      "/npm/@clerk/clerk-js@6.50.1/dist/clerk.browser.js",
    ]) {
      expect(isPinnedClerkAsset(path)).toBe(false);
    }
  });
});

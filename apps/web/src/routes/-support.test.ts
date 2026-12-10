import { describe, expect, it } from "vitest";
import { SECTIONS } from "./support";

// The App Store Support URL points here, and a Vietnamese reader gets
// Vietnamese navigation, so the page body must not fall back to English.
describe("support page", () => {
  it("has a Vietnamese section for every English one", () => {
    expect(SECTIONS.vi).toHaveLength(SECTIONS.en.length);
  });

  it("keeps the account deletion path and the install page in both languages", () => {
    for (const lang of ["en", "vi"] as const) {
      const text = SECTIONS[lang].map(([, body]) => body).join(" ");
      expect(text).toContain("aidr.today/account");
      expect(text).toContain("aidr.today/ios");
    }
  });

  it("points iPhone readers at the settings button the app has, not the old Aa one", () => {
    for (const [lang, notifications] of [
      ["en", "Notifications"],
      ["vi", "Thông báo"],
    ] as const) {
      const text = SECTIONS[lang].map(([, body]) => body).join(" ");
      expect(text).not.toMatch(/\bAa\b/);
      expect(text).toContain(notifications);
    }
  });

  it("does not describe the app as a beta (App Review 2.2 reads the Support URL)", () => {
    for (const lang of ["en", "vi"] as const) {
      const text = SECTIONS[lang].flat().join(" ");
      expect(text).not.toMatch(/\bbeta\b|TestFlight/i);
    }
  });
});

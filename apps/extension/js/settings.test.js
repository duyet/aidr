import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allowCustomApiBase,
  clampFontSize,
  DEFAULT_API_BASE,
  DEFAULT_SETTINGS,
  DENSITIES,
  isDarkAppearance,
  normalizeApiBase,
  normalizeSettings,
  resolveFeedView,
  safeHttpUrl,
} from "./settings.js";

test("normalizeSettings clamps size, count, and unknown enums", () => {
  const settings = normalizeSettings({
    theme: "neon",
    font: "comic",
    fontSize: 99,
    language: "fr",
    density: "huge",
    bg: "neon",
    storyCount: 0,
    apiBase: "ftp://evil",
    sections: { tldr: false },
  });

  assert.equal(settings.theme, "light");
  assert.equal(settings.font, "sans");
  assert.equal(settings.fontSize, 1.25);
  assert.equal(settings.bg, "default");
  assert.equal(settings.language, "vi");
  assert.equal(settings.density, "medium");
  assert.equal(settings.storyCount, 1);
  assert.equal(settings.tldrCount, 8);
  assert.equal(settings.apiBase, DEFAULT_API_BASE);
  assert.equal(settings.sections.tldr, false);
  assert.equal(settings.sections.days, true);
  assert.equal(settings.showFooter, false);
});

test("normalizeSettings keeps a known skin and falls back on junk", () => {
  assert.equal(DEFAULT_SETTINGS.skin, "aidr");
  assert.equal(normalizeSettings({}).skin, "aidr");
  assert.equal(normalizeSettings({ skin: "newspaper" }).skin, "newspaper");
  assert.equal(normalizeSettings({ skin: "neon" }).skin, "aidr");
});

test("normalizeSettings migrates legacy fonts and px sizes", () => {
  const settings = normalizeSettings({
    font: "editorial",
    fontSize: 16,
    bg: "cream",
  });
  assert.equal(settings.font, "sans");
  assert.equal(settings.fontSize, 1);
  assert.equal(settings.bg, "cream");
  assert.equal(clampFontSize(20), 1.25);
  assert.equal(clampFontSize(0.9), 0.9);
});

test("isDarkAppearance respects bg swatches over theme", () => {
  assert.equal(isDarkAppearance({ theme: "light", bg: "dark" }), true);
  assert.equal(isDarkAppearance({ theme: "dark", bg: "cream" }), false);
  assert.equal(isDarkAppearance({ theme: "dark", bg: "default" }), true);
  assert.equal(isDarkAppearance({ theme: "light", bg: "default" }), false);
});

test("normalizeApiBase keeps host and rejects junk", () => {
  assert.equal(
    normalizeApiBase("https://aidr.today/extra"),
    "https://aidr.today"
  );
  assert.equal(normalizeApiBase("not a url"), DEFAULT_API_BASE);
  assert.equal(
    normalizeApiBase("http://localhost:3014"),
    "http://localhost:3014"
  );
  assert.equal(normalizeApiBase("http://example.com"), DEFAULT_API_BASE);
});

test("allowCustomApiBase follows optional localhost hosts", () => {
  assert.equal(allowCustomApiBase(null), true);
  assert.equal(
    allowCustomApiBase({
      optional_host_permissions: ["http://localhost/*", "http://127.0.0.1/*"],
    }),
    true
  );
  assert.equal(allowCustomApiBase({}), false);
  assert.equal(allowCustomApiBase({ optional_host_permissions: [] }), false);
});

test("safeHttpUrl allows https and loopback http only", () => {
  assert.equal(
    safeHttpUrl("https://aidr.today/ai/x"),
    "https://aidr.today/ai/x"
  );
  assert.equal(
    safeHttpUrl("http://127.0.0.1:3014/x"),
    "http://127.0.0.1:3014/x"
  );
  assert.equal(safeHttpUrl("http://localhost/x"), "http://localhost/x");
  assert.equal(safeHttpUrl("javascript:alert(1)", "fb"), "fb");
  assert.equal(safeHttpUrl("data:text/html,hi", "fb"), "fb");
  assert.equal(safeHttpUrl("http://evil.example/", "fb"), "fb");
  assert.equal(safeHttpUrl("", "fb"), "fb");
  assert.equal(safeHttpUrl(null, "fb"), "fb");
});

test("DEFAULT_SETTINGS matches website PrefsPanel shape", () => {
  assert.equal(DEFAULT_SETTINGS.font, "sans");
  assert.equal(DEFAULT_SETTINGS.fontSize, 1);
  assert.equal(DEFAULT_SETTINGS.bg, "default");
  assert.equal(DEFAULT_SETTINGS.density, "medium");
  assert.equal(DEFAULT_SETTINGS.layout, "compact");
  assert.equal(DEFAULT_SETTINGS.accent, "yellow");
  assert.equal(DEFAULT_SETTINGS.highlight, "topic");
  assert.equal(DEFAULT_SETTINGS.theme, "light");
  assert.equal(DEFAULT_SETTINGS.tldrView, "rows2");
  assert.equal(DEFAULT_SETTINGS.tldrCols, 2);
  assert.equal(DEFAULT_SETTINGS.thumbs, true);
  assert.equal(DEFAULT_SETTINGS.summaries, false);
  assert.equal(DEFAULT_SETTINGS.votes, false);
  assert.equal(DEFAULT_SETTINGS.rail, true);
  assert.equal(DEFAULT_SETTINGS.feedDays, 1);
});

test("a list or grid choice is kept, and until then newspaper stays a list", () => {
  assert.equal("feedView" in normalizeSettings({}), false);
  assert.equal("feedView" in normalizeSettings({ layout: "newspaper" }), false);
  assert.equal("feedView" in normalizeSettings({ feedView: "cards" }), false);
  assert.equal(normalizeSettings({ feedView: "list" }).feedView, "list");
  assert.equal(
    normalizeSettings({ layout: "newspaper", feedView: "grid" }).feedView,
    "grid"
  );
  assert.equal(resolveFeedView(undefined, "compact"), "grid");
  assert.equal(resolveFeedView(undefined, "newspaper"), "list");
  assert.equal(resolveFeedView("list", "compact"), "list");
});

test("normalizeSettings keeps every density step, including pre-0.1.21 values", () => {
  for (const density of DENSITIES) {
    assert.equal(normalizeSettings({ density }).density, density);
  }
  assert.deepEqual(DENSITIES, [
    "dense",
    "compact",
    "medium",
    "comfortable",
    "relaxed",
    "spacious",
    "airy",
  ]);
});

test("normalizeSettings normalizes sectionOrder", () => {
  const settings = normalizeSettings({
    sectionOrder: ["tldr", "days"],
  });
  assert.deepEqual(settings.sectionOrder, [
    "tldr",
    "days",
    ...DEFAULT_SETTINGS.sectionOrder.filter(
      (k) => !["tldr", "days"].includes(k)
    ),
  ]);
  assert.equal(
    normalizeSettings({ sectionOrder: "junk" }).sectionOrder[0],
    "categories"
  );
});

test("tldrCount keeps a saved 12 or 16 so each new tab shows that many rows", () => {
  assert.equal(normalizeSettings({ tldrCount: 12 }).tldrCount, 12);
  assert.equal(normalizeSettings({ tldrCount: 16 }).tldrCount, 16);
  assert.equal(normalizeSettings({ tldrCount: 5 }).tldrCount, 8);
  assert.equal(DEFAULT_SETTINGS.tldrCount, 8);
});

test("an old saved tldrView of text opens on 2 rows; rows3 and image survive", () => {
  assert.equal(normalizeSettings({ tldrView: "text" }).tldrView, "rows2");
  assert.equal(normalizeSettings({ tldrView: "rows3" }).tldrView, "rows3");
  assert.equal(normalizeSettings({ tldrView: "image" }).tldrView, "image");
});

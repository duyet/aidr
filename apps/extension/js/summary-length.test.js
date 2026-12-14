import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { enrichDigest, normalizeDigest } from "./api.js";
import { displayStory, summaryRows } from "./display-story.js";
import { DEFAULT_SETTINGS, normalizeSettings } from "./settings.js";
import { pickSummary } from "./shared/summary-length.js";
import { reportHref } from "./story-dialog.js";

const cases = JSON.parse(
  readFileSync(
    new URL(
      "../../web/src/lib/fixtures/summary-length-cases.json",
      import.meta.url
    ),
    "utf8"
  )
);

test("pickSummary follows the website's shared cases", () => {
  for (const c of cases.pick) {
    assert.deepEqual(pickSummary(c.versions, c.wanted), c.expect, c.name);
  }
});

test("the saved length defaults to short and drops an unknown value", () => {
  assert.equal(DEFAULT_SETTINGS.summaryLength, "short");
  assert.equal(normalizeSettings({}).summaryLength, "short");
  assert.equal(
    normalizeSettings({ summaryLength: "huge" }).summaryLength,
    "short"
  );
  for (const length of ["very_short", "short", "medium"]) {
    assert.equal(
      normalizeSettings({ summaryLength: length }).summaryLength,
      length
    );
  }
});

const story = {
  title: "A faster model",
  title_vi: "Một model nhanh hơn",
  summary: "Short EN.",
  summary_vi: "Ngắn VI.",
  summary_very_short: "Tiny EN.",
  summary_very_short_vi: "Rất ngắn VI.",
  summary_medium: "A much longer EN summary.",
  summary_medium_vi: null,
};
const en = { language: "en", bilingual: false };
const vi = { language: "vi", bilingual: false };

test("rows show very short when picked, and short for medium", () => {
  assert.deepEqual(summaryRows(story, { ...en, summaryLength: "very_short" }), [
    { lang: "en", text: "Tiny EN." },
  ]);
  assert.deepEqual(summaryRows(story, { ...en, summaryLength: "medium" }), [
    { lang: "en", text: "Short EN." },
  ]);
  assert.deepEqual(summaryRows(story, en), [{ lang: "en", text: "Short EN." }]);
});

test("a Vietnamese row never falls back to the English version", () => {
  const noVi = { ...story, summary_very_short_vi: null, summary_vi: null };
  assert.deepEqual(
    summaryRows(noVi, { ...vi, summaryLength: "very_short" }),
    []
  );
  assert.equal(
    displayStory(story, { ...vi, summaryLength: "very_short" }).summary.text,
    "Rất ngắn VI."
  );
});

test("the digest keeps the new versions and the feature flag", () => {
  const raw = {
    features: { summaryLengths: true },
    days: [
      {
        date: "2026-12-12",
        items: [{ ...story, id: "abc", url: "https://x.test" }],
      },
    ],
  };
  const digest = normalizeDigest(raw);
  assert.equal(digest.features.summaryLengths, true);
  assert.equal(digest.stories[0].summary_very_short, "Tiny EN.");
  assert.equal(digest.stories[0].summary_medium_vi, null);
  assert.equal(normalizeDigest({}).features.summaryLengths, false);
  assert.equal(
    enrichDigest(normalizeDigest({}), raw).features.summaryLengths,
    true
  );
});

test("the Report link opens the story page with the report sheet", () => {
  assert.equal(
    reportHref("https://aidr.today/abc12345?lang=vi"),
    "https://aidr.today/abc12345?lang=vi&report=1"
  );
});

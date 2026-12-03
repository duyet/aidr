import assert from "node:assert/strict";
import { test } from "node:test";
import { displayStory, summaryRows, titleRows } from "./display-story.js";

const vi = { language: "vi", bilingual: false };
const en = { language: "en", bilingual: false };
const both = { language: "vi", bilingual: true, bilingualFirst: "vi" };
const bothEn = { language: "vi", bilingual: true, bilingualFirst: "en" };

const translated = {
  title: "OpenAI ships a model",
  title_vi: "  OpenAI ra mắt mô hình ",
  summary: "English summary",
  summary_vi: "Tóm tắt tiếng Việt",
};

test("single language shows only its own column", () => {
  assert.deepEqual(titleRows(translated, vi), [
    { lang: "vi", text: "OpenAI ra mắt mô hình", fallback: false },
  ]);
  assert.deepEqual(titleRows(translated, en), [
    { lang: "en", text: "OpenAI ships a model", fallback: false },
  ]);
  assert.deepEqual(summaryRows(translated, vi), [
    { lang: "vi", text: "Tóm tắt tiếng Việt" },
  ]);
  assert.deepEqual(summaryRows(translated, en), [
    { lang: "en", text: "English summary" },
  ]);
});

test("VI without a translation keeps the English title, flagged as a fallback", () => {
  const story = { title: "Plain English title", title_vi: null };
  assert.deepEqual(titleRows(story, vi), [
    { lang: "en", text: "Plain English title", fallback: true },
  ]);
});

test("a Vietnamese-looking title with no title_vi counts as the VI title", () => {
  const story = { title: "Mô hình mới ra mắt", title_vi: "" };
  assert.deepEqual(titleRows(story, vi), [
    { lang: "vi", text: "Mô hình mới ra mắt", fallback: false },
  ]);
  assert.deepEqual(titleRows(story, both), [
    { lang: "vi", text: "Mô hình mới ra mắt", fallback: false },
  ]);
});

test("VI summary never falls back to the English one, nor the reverse", () => {
  assert.deepEqual(summaryRows({ summary: "Only English" }, vi), []);
  assert.deepEqual(summaryRows({ summary_vi: "Chỉ tiếng Việt" }, en), []);
});

test("bilingual orders rows by the leading language and drops a missing one", () => {
  assert.deepEqual(
    titleRows(translated, both).map((r) => r.lang),
    ["vi", "en"]
  );
  assert.deepEqual(
    titleRows(translated, bothEn).map((r) => r.lang),
    ["en", "vi"]
  );
  assert.deepEqual(summaryRows(translated, bothEn), [
    { lang: "en", text: "English summary" },
    { lang: "vi", text: "Tóm tắt tiếng Việt" },
  ]);
  assert.deepEqual(titleRows({ title: "Plain English title" }, both), [
    { lang: "en", text: "Plain English title", fallback: false },
  ]);
});

test("the legacy both language is bilingual", () => {
  assert.equal(titleRows(translated, { language: "both" }).length, 2);
});

test("a display story carries the chosen language and no raw language columns", () => {
  const view = displayStory({ id: "a1", ...translated, tags: ["x"] }, bothEn);
  assert.equal(view.lang, "en");
  assert.deepEqual(view.title, {
    lang: "en",
    text: "OpenAI ships a model",
    fallback: false,
  });
  assert.equal(view.secondTitle.lang, "vi");
  assert.equal(view.summary.text, "English summary");
  assert.equal(view.secondSummary.text, "Tóm tắt tiếng Việt");
  assert.equal("title_vi" in view, false);
  assert.equal("summary_vi" in view, false);
});

test("a single-language display story has no second rows and defaults lists", () => {
  const view = displayStory({ title: "Only English" }, en);
  assert.equal(view.secondTitle, null);
  assert.equal(view.summary, null);
  assert.deepEqual([view.tags, view.sources], [[], []]);
});

test("the tag highlight still sees both language titles", () => {
  const view = displayStory(translated, en);
  assert.deepEqual(view.searchText, [
    "openai ships a model",
    "  openai ra mắt mô hình ",
  ]);
});

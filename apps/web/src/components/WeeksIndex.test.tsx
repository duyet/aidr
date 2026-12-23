import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { WeekSummary } from "../lib/week-model";
import { WeeklySignupPanel } from "./WeeklySubscribeCta";
import { LatestIssue, PastIssueRow, pastIssueHeadline } from "./WeeksIndex";

const WEEK: WeekSummary = {
  week: "2026-W51",
  issue: 12,
  start_date: "2026-12-14",
  end_date: "2026-12-20",
  intro_en: "English intro",
  intro_vi: null,
  stories: 10,
  image_url: "https://cdn.example/a.png",
  lead_id: "abc123",
  lead_tags: [],
  lead_title: "Lead title",
  lead_title_vi: null,
  top: [
    { rank: 1, title: "One", title_vi: "Một", text_en: "a", text_vi: "a" },
    { rank: 2, title: "Two", title_vi: null, text_en: "b", text_vi: null },
    { rank: 3, title: "Three", title_vi: null, text_en: "c", text_vi: "c3" },
    { rank: 4, title: "Four", title_vi: "Bốn", text_en: "d", text_vi: "d" },
  ],
};

describe("LatestIssue", () => {
  it("shows the full picture, the issue line, top three and the link", () => {
    const html = renderToStaticMarkup(<LatestIssue week={WEEK} lang="en" />);
    expect(html).not.toContain("/api/thumb/");
    expect(html).toContain("aspect-video");
    expect(html).toContain("Issue 12 · Dec 14 – 20, 2026");
    expect(html).toContain("One");
    expect(html).toContain("Three");
    expect(html).not.toContain("Four");
    expect(html).toContain("Read all 10 stories");
    expect(html).toContain('href="/week/2026-W51?lang=en"');
  });

  it("never puts English in a Vietnamese headline", () => {
    const html = renderToStaticMarkup(<LatestIssue week={WEEK} lang="vi" />);
    expect(html).toContain("Một");
    expect(html).toContain("c3");
    expect(html).toContain("Bốn");
    expect(html).not.toContain(">Two<");
    expect(html).not.toContain("Three");
    expect(html).toContain("Đọc cả 10 tin");
  });
});

describe("past issues", () => {
  it("uses the lead title, and no English intro for Vietnamese", () => {
    expect(pastIssueHeadline(WEEK, "en")).toBe("Lead title");
    expect(pastIssueHeadline(WEEK, "vi")).toBeNull();
    const html = renderToStaticMarkup(<PastIssueRow week={WEEK} lang="vi" />);
    expect(html).toContain("Số 12");
    expect(html).not.toContain("Lead title");
  });
});

describe("WeeklySignupPanel", () => {
  it("carries the experiment slot and the subscribe link", () => {
    const html = renderToStaticMarkup(<WeeklySignupPanel lang="en" />);
    expect(html).toContain('data-x-slot="weekly-signup"');
    expect(html).toContain("Get it every Monday");
    expect(html).toContain("freq=weekly");
  });
});

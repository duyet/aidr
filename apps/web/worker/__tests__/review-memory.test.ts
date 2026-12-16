import { describe, expect, it } from "vitest";
import {
  docRules,
  lessonsFromReport,
  standingLessons,
  withStandingRules,
} from "../review-agent/memory";

describe("review memory", () => {
  it("reads only the Lessons list and stops at the next section", () => {
    const report = [
      "Checked 20 stories.",
      "Lessons",
      "- A pbs.twimg.com credit is the X post, not the CDN.",
      "- DOC: say open-weights, not mã nguồn mở, for weights.",
      "",
      "Notes",
      "- ignore this",
    ].join("\n");
    expect(lessonsFromReport(report)).toEqual([
      "A pbs.twimg.com credit is the X post, not the CDN.",
      "DOC: say open-weights, not mã nguồn mở, for weights.",
    ]);
  });

  it("keeps the newest copy of a repeated lesson and caps the list", () => {
    const older = "Lessons\n- Drop mạnh mẽ.\n- Check thumbnails.";
    const newer = "Lessons\n- Drop mạnh mẽ.\n- Credit the X post.";
    expect(standingLessons([newer, older])).toEqual([
      "Drop mạnh mẽ.",
      "Credit the X post.",
      "Check thumbnails.",
    ]);
    expect(lessonsFromReport("no heading")).toEqual([]);
  });

  it("copies a DOC lesson into the notes once", () => {
    const rules = docRules([
      "Credit the X post.",
      "DOC: say open-weights, not mã nguồn mở, for weights.",
      "DOC: say open-weights, not mã nguồn mở, for weights.",
    ]);
    expect(rules).toEqual(["say open-weights, not mã nguồn mở, for weights."]);
    const once = withStandingRules("# Notes\n", rules);
    expect(once).toContain("## Standing rules from reviews");
    expect(once).toContain("- say open-weights, not mã nguồn mở, for weights.");
    expect(withStandingRules(once, rules)).toBe(once);
  });
});

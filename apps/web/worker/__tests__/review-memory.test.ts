import { describe, expect, it } from "vitest";
import { lessonsFromReport, standingLessons } from "../review-agent/memory";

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
});

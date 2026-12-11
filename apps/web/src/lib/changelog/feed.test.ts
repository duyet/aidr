/**
 * Feed readers key on <id> and follow <link>. The feed is English only, and
 * keeps the ids and anchor links the English feed always had.
 */
import { describe, expect, it } from "vitest";
import { CHANGELOG_ENTRIES } from "./entries";
import {
  buildChangelogAtom,
  CHANGELOG_FEED_LIMIT,
  changelogFeedResponse,
} from "./feed";

describe("changelog Atom feed", () => {
  it("lists the newest entries with anchors, in English", async () => {
    const response = changelogFeedResponse();
    expect(response.headers.get("Content-Language")).toBe("en");
    const xml = await response.text();
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('xml:lang="en"');
    expect(xml).toContain("/changelog.xml?lang=en");
    expect(xml.match(/<entry>/g)?.length).toBe(
      Math.min(CHANGELOG_ENTRIES.length, CHANGELOG_FEED_LIMIT)
    );
    const first = CHANGELOG_ENTRIES[0];
    expect(xml).toContain(`/changelog?lang=en#${first.id}`);
    expect(xml).toContain(
      `<id>https://aidr.today/changelog/en/${first.id}</id>`
    );
  });

  it("escapes text", () => {
    const xml = buildChangelogAtom([
      {
        id: "a",
        date: "2026-12",
        product: "ios",
        stage: "new",
        title: "A & B <c>",
        text: "",
        items: [{ stage: "new", en: "Only line." }],
        images: [],
        topics: [],
        models: [],
      },
    ]);
    expect(xml).toContain("A &amp; B &lt;c&gt;");
    expect(xml).toContain("<updated>2026-12-01T00:00:00Z</updated>");
    expect(xml).toContain("<summary>Only line.</summary>");
  });
});

/**
 * Feed readers key on <id> and follow <link>, so each language gets its own
 * ids and links to the entry's anchor on that language's page.
 */
import { describe, expect, it } from "vitest";
import { CHANGELOG_ENTRIES } from "./entries";
import { buildChangelogAtom, CHANGELOG_FEED_LIMIT } from "./feed";

describe("changelog Atom feed", () => {
  it("lists the newest entries with anchors, per language", () => {
    for (const lang of ["en", "vi"] as const) {
      const xml = buildChangelogAtom(lang);
      expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(
        true
      );
      expect(xml).toContain(`xml:lang="${lang}"`);
      expect(xml).toContain(`/changelog.xml?lang=${lang}`);
      expect(xml.match(/<entry>/g)?.length).toBe(
        Math.min(CHANGELOG_ENTRIES.length, CHANGELOG_FEED_LIMIT)
      );
      const first = CHANGELOG_ENTRIES[0];
      expect(xml).toContain(`/changelog?lang=${lang}#${first.id}`);
    }
  });

  it("escapes text and never puts an English item in the Vietnamese feed", () => {
    const xml = buildChangelogAtom("vi", [
      {
        id: "a",
        date: "2026-12",
        product: "ios",
        stage: "new",
        title: { en: "A & B", vi: "A & B <vi>" },
        text: { en: "English text.", vi: "Chữ Việt." },
        items: [{ stage: "new", en: "Only English." }],
        images: [],
        topics: [],
        models: [],
      },
    ]);
    expect(xml).toContain("A &amp; B &lt;vi&gt;");
    expect(xml).toContain("<updated>2026-12-01T00:00:00Z</updated>");
    expect(xml).not.toContain("Only English");
    expect(xml).not.toContain("English text");
  });
});

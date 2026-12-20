import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  generateEntries,
  isReaderFacing,
  parseReleasePleaseChangelog,
  productOf,
  readerWording,
  sortGenerated,
  withIosNotes,
} from "./generate";
import type { GeneratedEntry } from "./types";

const HOST = "https://github.com/duyet/aidr";
const link = (sha: string) => `([${sha}](${HOST}/commit/${sha}))`;

const IOS = [
  "# Changelog",
  "",
  `## [0.1.2](${HOST}/compare/ios-v0.1.1...ios-v0.1.2) (2026-12-02)`,
  "",
  "### ✨ Features",
  "",
  "* **ios:** swipe between stories ([#12](" +
    HOST +
    "/issues/12)) " +
    link("abc1234"),
  `* **ios:** write the App Store listing from the repo ${link("abc1235")}`,
  `* **web:** show thumbs on the home page ${link("abc1236")}`,
  "",
  "### 🐛 Bug Fixes",
  "",
  `* **ios:** keep the word Trending in Vietnamese ${link("abc1237")}`,
  `* **ci:** clear the lint errors ${link("abc1238")}`,
  `* **ios:** own AppState in RootHost ${link("abc1239")}`,
  "",
  "### ♻️ Refactoring",
  "",
  `* **ios:** split the topic sheet into smaller views ${link("abc1240")}`,
  "",
  `## [0.1.1](${HOST}/compare/ios-v0.1.0...ios-v0.1.1) (2026-11-30)`,
  "",
  "### ⚡ Performance",
  "",
  `* **ios:** open a story from the saved copy ${link("abc1241")}`,
  "",
  "## 0.1.0 (2026-11-29)",
  "",
  "### 🐛 Bug Fixes",
  "",
  `* **deps:** update all non-major dependencies ${link("abc1242")}`,
].join("\n");

describe("parseReleasePleaseChangelog", () => {
  it("reads versions, dates, sections and scopes", () => {
    const releases = parseReleasePleaseChangelog(IOS);
    expect(releases.map((r) => [r.version, r.date])).toEqual([
      ["0.1.2", "2026-12-02"],
      ["0.1.1", "2026-11-30"],
      ["0.1.0", "2026-11-29"],
    ]);
    expect(releases[0].items[0]).toMatchObject({
      section: "✨ Features",
      scope: "ios",
    });
  });
});

describe("generateEntries", () => {
  const entries = generateEntries("ios", IOS);

  it("keeps features, fixes and speed work and nothing else", () => {
    expect(entries.map((e) => e.id)).toEqual(["ios-0.1.2", "ios-0.1.1"]);
    expect(entries[0].items).toEqual([
      { stage: "new", en: "Swipe between stories." },
      { stage: "fixed", en: "Keep the word Trending in Vietnamese." },
    ]);
    expect(entries[1].items).toEqual([
      { stage: "improved", en: "Open a story from the saved copy." },
    ]);
  });

  it("gives a release with only chores no entry", () => {
    expect(entries.some((e) => e.version === "0.1.0")).toBe(false);
  });

  it("is the same on a second run", () => {
    expect(generateEntries("ios", IOS)).toEqual(entries);
  });

  it("files website lines under API and MCP only for those scopes", () => {
    expect(productOf("web", "mcp")).toBe("api");
    expect(productOf("web", "cli")).toBe("cli");
    expect(productOf("web", "web")).toBeNull();
    expect(productOf("web", "llm")).toBeNull();
    expect(productOf("extension", "web")).toBeNull();
    expect(productOf("email", null)).toBe("channels");
  });
});

describe("reader wording", () => {
  it("cuts the pull request and commit links", () => {
    expect(
      readerWording("add ~~x~~ [the docs](http://x) page ([#1](u)) ([abc](u))")
    ).toBe("Add ~~x~~ the docs page.");
  });

  it("cuts a closes tail and its stray punctuation", () => {
    expect(
      readerWording(
        `do less work while the Feed pages ([#1333](${HOST}/issues/1333)) ${link("2716150")}, closes [#1315](${HOST}/issues/1315)`
      )
    ).toBe("Do less work while the Feed pages.");
  });

  it("cuts a bare ticket number and bold marks", () => {
    expect(readerWording("**keep** the tab readable (#1325)")).toBe(
      "Keep the tab readable."
    );
  });

  it("cuts a commit hash before a trailing refs link", () => {
    expect(
      readerWording(
        `keep numbers whole in the short paper abstract ${link("e7434b5")}, refs [#1496](${HOST}/issues/1496)`
      )
    ).toBe("Keep numbers whole in the short paper abstract.");
  });

  it("cuts a bare refs tail after a parenthetical commit hash", () => {
    expect(readerWording("keep numbers whole (e7434b5), refs #1496")).toBe(
      "Keep numbers whole."
    );
  });

  it("leaves no link, ticket number or markup in the published entries", () => {
    const text = readFileSync(
      new URL("../../content/changelog/generated.json", import.meta.url),
      "utf8"
    );
    for (const entry of JSON.parse(text) as GeneratedEntry[]) {
      for (const item of entry.items) {
        expect(item.en, item.en).not.toMatch(
          /\]\(|https?:|(^|\s)#\d|\(#\d|\*\*|`/
        );
      }
    }
  });

  it("leaves out lines about code and tooling", () => {
    for (const line of [
      "Import signAppStoreJwt in testflight-notes.",
      "Row thumbnails via /api/thumb.",
      "Serve a bundled fixture with -AIDR_FIXTURE appstore.",
      "Make the analytics code compile.",
      "Send ?lang= on feed.",
    ]) {
      expect(isReaderFacing(line), line).toBe(false);
    }
    for (const line of [
      "Steady the language test.",
      "Fit the calendar test to a new month.",
      "Write TestFlight notes as plain text a tester can act on.",
      "The kit learns a reader's taste on the phone.",
    ]) {
      expect(isReaderFacing(line), line).toBe(false);
    }
    for (const line of [
      "A taste test, and the app learns from likes, hides and opens.",
      "Open the original article in one tap.",
      "Match iPhone text size toggle.",
      "Open a ticket when TestFlight reports a crash.",
    ]) {
      expect(isReaderFacing(line), line).toBe(true);
    }
  });
});

describe("withIosNotes", () => {
  const entries = generateEntries("ios", IOS);
  const note = [{ stage: "new" as const, en: "Swipe between stories." }];

  it("swaps the lines of a version that has a note and no other", () => {
    const out = withIosNotes(entries, { "0.1.1": note });
    expect(out.find((e) => e.version === "0.1.1")?.items).toEqual(note);
    expect(out.find((e) => e.version === "0.1.2")).toEqual(entries[0]);
  });

  it("keeps a note for a release that has not landed until it does", () => {
    expect(withIosNotes(entries, { "0.9.9": note })).toEqual(entries);
  });

  it("leaves another component alone", () => {
    const extension = generateEntries(
      "extension",
      IOS.replaceAll("**ios:**", "**extension:**")
    );
    expect(withIosNotes(extension, { "0.1.1": note })).toEqual(extension);
  });
});

describe("sortGenerated", () => {
  it("orders by date, then version, whatever the input order", () => {
    const entries = [
      ...generateEntries("ios", IOS),
      ...generateEntries(
        "extension",
        IOS.replaceAll("**ios:**", "**extension:**")
      ),
    ];
    const ids = sortGenerated(entries).map((e) => e.id);
    expect(ids).toEqual(sortGenerated([...entries].reverse()).map((e) => e.id));
    expect(ids.indexOf("ios-0.1.2")).toBeLessThan(ids.indexOf("ios-0.1.1"));
  });
});

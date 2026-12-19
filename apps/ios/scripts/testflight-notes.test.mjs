import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  externalReviewCanWait,
  formatReleaseNotes,
  handWrittenNotes,
  isTesterFacing,
  marketingVersion,
  notesFromSubjects,
  plainText,
  reviewReady,
  signAppStoreJwt,
  versionFromTag,
} from "./testflight-notes.mjs";

// The 0.1.33 release-please entry as it stands in apps/ios/CHANGELOG.md.
const RELEASE_0_1_33 = `## [0.1.33](https://github.com/duyet/aidr/compare/ios-v0.1.32...ios-v0.1.33) (2026-12-12)


### ✨ Features

* **ios:** frame the App Store screenshots and add the 6.5 inch set ([158e960](https://github.com/duyet/aidr/commit/158e960bbaf070edd826d85eb4c24e71b7922d9a))
* **ios:** logo menu switches Today's timeline; topics multi-select everywhere ([596924d](https://github.com/duyet/aidr/commit/596924d31d84486010b042149643cd5e152a214a))


### 🐛 Bug Fixes

* **ios:** keep Settings in Today's bar at large text; tabs test closes the topic sheet ([cc0726a](https://github.com/duyet/aidr/commit/cc0726ab5d9e4f61a7914f05e9a99a6153583b69))
* **ios:** keep Settings in Today's bar in Vietnamese at large text ([9da3d3a](https://github.com/duyet/aidr/commit/9da3d3a00eaeb4b8dff5d94111f50665b483dda9))
* **ios:** topics move up, "Only my topics" filters, brief untouched ([#1325](https://github.com/duyet/aidr/issues/1325)) ([a75ad60](https://github.com/duyet/aidr/commit/a75ad60029f91d82d13990870780ae7c7f7489f8))
`;

const BODY = `## [0.1.1](https://github.com/duyet/aidr/compare/ios-v0.1.0...ios-v0.1.1) (2026-11-30)

### ✨ Features

* **ios:** compact Today, stories start higher ([04c044f](https://github.com/duyet/aidr/commit/04c044fab71c))
* **ios:** share image gets built-in photos ([0d9e019](https://github.com/duyet/aidr/commit/0d9e019e6446))

### 🐛 Bug Fixes

* **ios:** keep the selected tab readable on dark artwork pages ([afeed40](https://github.com/duyet/aidr/commit/afeed407d5e1))
`;

test("recent commits become What to Test when there is no release", () => {
  const notes = notesFromSubjects(
    [
      "feat(ios): swipe between stories",
      "fix(ios): keep the tab readable",
      "chore(deps): bump hono",
      "Merge branch 'x'",
      "",
    ],
    "0.1.2"
  );
  assert.match(notes, /AI;DR 0\.1\.2/);
  assert.match(notes, /Features\n- Swipe between stories/);
  assert.match(notes, /Bug Fixes\n- Keep the tab readable/);
  assert.doesNotMatch(notes, /Merge branch|hono/);
});

test("marketing version is read from the Xcode spec", () => {
  assert.equal(
    marketingVersion(
      "settings:\n  MARKETING_VERSION: 0.1.1 # x-release-please-version\n"
    ),
    "0.1.1"
  );
});

test("external review needs a phone with a country code", () => {
  assert.equal(reviewReady("+84901234567"), true);
  assert.equal(reviewReady("0901234567"), false);
  assert.equal(reviewReady(""), false);
});

test("version comes from the ios tag", () => {
  assert.equal(versionFromTag("ios-v0.1.1"), "0.1.1");
  assert.throws(() => versionFromTag("web-v0.1.1"), /ios-v0\.1\.1/);
});

test("changelog becomes plain What to Test text", () => {
  const notes = formatReleaseNotes(BODY, "0.1.1");
  assert.match(notes, /^AI;DR 0\.1\.1\n/);
  assert.match(
    notes,
    /Features\n- Compact Today, stories start higher\n- Share image gets built-in photos/
  );
  assert.match(
    notes,
    /Bug Fixes\n- Keep the selected tab readable on dark artwork pages/
  );
  assert.doesNotMatch(notes, /github.com|\*\*ios\*\*|04c044f/);
});

test("notes stay inside the App Store limit", () => {
  const huge = `### Features\n\n${"* **ios:** one long line of release text\n".repeat(200)}`;
  const notes = formatReleaseNotes(huge, "0.1.2", 400);
  assert.ok(notes.length <= 400);
  assert.match(notes, /^AI;DR 0\.1\.2/);
});

test("the App Store token verifies with the same key", () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const token = signAppStoreJwt(pem, {
    keyId: "TESTKEY123",
    issuer: "00000000-0000-4000-8000-000000000000",
    now: 1_700_000_000,
  });
  const [header, payload, signature] = token.split(".");
  assert.equal(
    JSON.parse(Buffer.from(header, "base64url").toString()).kid,
    "TESTKEY123"
  );
  assert.equal(
    JSON.parse(Buffer.from(payload, "base64url").toString()).aud,
    "appstoreconnect-v1"
  );
  assert.equal(
    crypto.verify(
      "sha256",
      Buffer.from(`${header}.${payload}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url")
    ),
    true
  );
});

test("0.1.33 reads as plain text a tester can act on", () => {
  assert.equal(
    formatReleaseNotes(RELEASE_0_1_33, "0.1.33"),
    [
      "AI;DR 0.1.33",
      "",
      "Features",
      "- Logo menu switches Today's timeline",
      "- Topics multi-select everywhere",
      "",
      "Bug Fixes",
      "- Keep Settings in Today's bar at large text",
      "- Keep Settings in Today's bar in Vietnamese at large text",
      '- Topics move up, "Only my topics" filters, brief untouched',
    ].join("\n")
  );
});

test("no ticket, link, hash or markup reaches a tester, whatever the entry", () => {
  const changelog = readFileSync(
    new URL("../CHANGELOG.md", import.meta.url),
    "utf8"
  );
  const notes = formatReleaseNotes(changelog, "0.1.0", 1_000_000);
  assert.doesNotMatch(notes, /https?:|\]\(|#\d|\*\*|`|\b[0-9a-f]{7,40}\b/);
  assert.doesNotMatch(
    notes,
    /App Store|screenshot|TestFlight|\btests\b|\b(?:unit|ui|tabs?) tests?\b/i
  );
});

test("a line about the build, tests or listing is not told to testers", () => {
  const body = [
    "### ✨ Features",
    "",
    "* **ios:** write the App Store listing from the repo (abc1234)",
    "* **ios:** open the original in one tap (abc1235)",
    "* **web:** show thumbs on the home page (abc1236)",
    "* **ci:** speed up the runner (abc1237)",
    "",
    "### ♻️ Refactoring",
    "",
    "* **ios:** share one row type (abc1238)",
    "",
    "### 🐛 Bug Fixes",
    "",
    "* **ios:** sturdier tests; the tab bar stays put ([#9](https://github.com/duyet/aidr/issues/9))",
  ].join("\n");
  assert.equal(
    formatReleaseNotes(body, "0.1.5"),
    [
      "AI;DR 0.1.5",
      "",
      "Features",
      "- Open the original in one tap",
      "",
      "Bug Fixes",
      "- The tab bar stays put",
    ].join("\n")
  );
});

test("a release with nothing a tester can notice still says something", () => {
  const notes = formatReleaseNotes(
    "### 🐛 Bug Fixes\n\n* **ios:** tabs test closes the sheet (abc1234)\n",
    "0.1.6"
  );
  assert.equal(notes, "AI;DR 0.1.6\n\nSmall fixes and improvements.");
});

test("commit subjects drop web and tooling work and keep the app's", () => {
  const notes = notesFromSubjects(
    [
      "feat(ios): frame the App Store screenshots",
      "feat(web): draw the paper figure on /papers",
      "fix(ios): keep the tab readable (#12)",
    ],
    "0.1.7"
  );
  assert.equal(notes, "AI;DR 0.1.7\n\nBug Fixes\n- Keep the tab readable");
});

test("AI;DR is one name, not two parts", () => {
  const notes = formatReleaseNotes(
    "### ✨ Features\n\n* **ios:** show the AI;DR title; add a test (abc1234)\n",
    "0.1.8"
  );
  assert.equal(notes, "AI;DR 0.1.8\n\nFeatures\n- Show the AI;DR title");
});

test("plainText cuts links, numbers and marks", () => {
  assert.equal(
    plainText(
      "see [the page](https://aidr.today/x) and `code` **now** (#12) ([#13](https://x/13)) https://x.y/z"
    ),
    "see the page and code now"
  );
});

// Lines from the real ios-v0.1.34 release body.
const RELEASE_0_1_34 = `### ✨ Features

* **ios:** a taste test, and the app learns from likes, hides and opens ([c5801b3](https://github.com/duyet/aidr/commit/c5801b3b11c5c27b068989e5f9c10e64a9014b61))
* **ios:** script to replace the App Store header and search images ([686cc70](https://github.com/duyet/aidr/commit/686cc70f6b8812aa3dd8185b45fda384df8cd104))
* **ios:** logo menu switches Today's timeline; topics multi-select; only my topics ([#1334](https://github.com/duyet/aidr/issues/1334)) ([5b44737](https://github.com/duyet/aidr/commit/5b44737aad402f6b30c1c7aae36d23a56d44d76b))


### 🐛 Bug Fixes

* **ios:** do less work while the Feed pages ([#1333](https://github.com/duyet/aidr/issues/1333)) ([2716150](https://github.com/duyet/aidr/commit/27161503069750fdfbf556b58c26efa95370a11e)), closes [#1315](https://github.com/duyet/aidr/issues/1315)
* **ios:** frame each App Store shot only after its phone is placed ([4df3718](https://github.com/duyet/aidr/commit/4df371898b61426c04687d3ee741e8e4fbc60889))
* **ios:** tabs test matches stories, not labels that carry age and rank marks ([6c39809](https://github.com/duyet/aidr/commit/6c39809f8ac8a800dd1b291af52493c94caaa190))
* **ios:** the taste journey scrolls to its own section, not the last row of Interests ([9c415d2](https://github.com/duyet/aidr/commit/9c415d2ae294d16e59aa95b6840e03713aefd43a))
* **ios:** write TestFlight notes as plain text a tester can act on ([e32a5e3](https://github.com/duyet/aidr/commit/e32a5e3313e14819ad937089f4d61c5d9751d2e0))
`;

test("0.1.34 notes keep the taste test feature and drop tooling lines", () => {
  assert.equal(
    formatReleaseNotes(RELEASE_0_1_34, "0.1.34"),
    [
      "AI;DR 0.1.34",
      "",
      "Features",
      "- A taste test, and the app learns from likes, hides and opens",
      "- Logo menu switches Today's timeline",
      "- Topics multi-select",
      "- Only my topics",
      "",
      "Bug Fixes",
      "- Do less work while the Feed pages",
    ].join("\n")
  );
});

test("a closes tail and its stray punctuation never reach a tester", () => {
  assert.equal(
    plainText(
      "do less work ([#1333](https://x/1333)) ([2716150](https://x/c)), closes [#1315](https://x/1315)"
    ),
    "do less work"
  );
  assert.equal(plainText("fixes the crash, fixes #12"), "fixes the crash");
});

test("test, TestFlight and kit lines are tooling; the taste test is a feature", () => {
  for (const line of [
    "Steady the language test",
    "Fit the calendar test to a new month",
    "Write TestFlight notes as plain text a tester can act on",
    "The kit learns a reader's taste on the phone",
  ]) {
    assert.equal(isTesterFacing(line), false, line);
  }
  assert.equal(
    isTesterFacing("A taste test, and the app learns from likes"),
    true
  );
});

test("a hand-written note keeps its bullets and fails on links, dashes or length", () => {
  const note = "AI;DR 0.1.34\n\nNew look\n- New app icon: the semicolon.\n";
  assert.equal(handWrittenNotes(note), note.trim());
  for (const bad of [
    "See https://aidr.today/ios",
    "Fixed #1325 today",
    "A **bold** claim",
    "Two things \u2014 one dash",
    "",
  ]) {
    assert.throws(() => handWrittenNotes(bad), undefined, bad);
  }
  assert.throws(() => handWrittenNotes("x".repeat(4001)), /limit/);
});

test("a full external-review queue does not fail an upload that already reached both groups", () => {
  assert.equal(
    externalReviewCanWait({ status: 409, message: "already exists" }),
    true
  );
  assert.equal(
    externalReviewCanWait({
      status: 422,
      message:
        "POST /v1/betaAppReviewSubmissions -> 422 Submission limit has been reached.",
    }),
    true
  );
  assert.equal(
    externalReviewCanWait({ status: 422, message: "contact phone is invalid" }),
    false
  );
  assert.equal(
    externalReviewCanWait({
      status: 500,
      message: "Submission limit has been reached.",
    }),
    false
  );
});

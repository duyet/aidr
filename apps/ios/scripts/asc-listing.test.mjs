import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  ageRating,
  deleteBeforeUpload,
  desiredListing,
  diff,
  displayType,
  marketingVersion,
  NOTES_BYTES,
  plainListingText,
  readRepoFiles,
  redact,
  reviewNotes,
  sameShots,
  screenshotPlan,
  sections,
  signAppStoreJwt,
  trimBytes,
} from "./asc-listing.mjs";

/** A file that is a PNG as far as the header goes: signature and IHDR size. */
function fakePng(width, height) {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "latin1");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

test("the listing comes from the repo files, one locale per metadata file", () => {
  const want = desiredListing(readRepoFiles());
  assert.deepEqual(Object.keys(want.locales), ["en-US", "vi"]);
  for (const loc of Object.values(want.locales)) {
    assert.ok(loc.info.name && loc.info.name.length <= 30, "name within 30");
    assert.ok(
      loc.info.subtitle && loc.info.subtitle.length <= 30,
      "subtitle within 30"
    );
    assert.ok(
      Buffer.byteLength(loc.version.keywords) <= 100,
      "keywords within 100 bytes"
    );
    assert.match(loc.version.supportUrl, /^https:\/\//);
    // The privacy URL is shared: it is set in metadata.en.md only.
    assert.equal(
      loc.info.privacyPolicyUrl,
      want.locales["en-US"].info.privacyPolicyUrl
    );
  }
  // Vietnamese text is its own, never the English copy.
  assert.notEqual(
    want.locales.vi.version.description,
    want.locales["en-US"].version.description
  );
  assert.equal(want.primaryCategory, "NEWS");
  assert.equal(want.secondaryCategory, null);
  assert.match(want.versionString, /^\d+\.\d+\.\d+$/);
  assert.ok(Buffer.byteLength(want.notes) <= NOTES_BYTES);
});

test("age rating answers are read from the review-notes table", () => {
  const rating = ageRating(readRepoFiles()["review-notes.md"]);
  // The two "Infrequent" rows are what makes the app 13+.
  assert.equal(rating.violenceRealistic, "INFREQUENT_OR_MILD");
  assert.equal(rating.matureOrSuggestiveThemes, "INFREQUENT_OR_MILD");
  // A combined row sets each item it names, and a longer label never sets a shorter one.
  assert.equal(rating.violenceRealisticProlongedGraphicOrSadistic, "NONE");
  assert.equal(rating.gambling, false);
  assert.equal(rating.gamblingSimulated, "NONE");
  assert.equal(rating.unrestrictedWebAccess, false);
  assert.equal(rating.userGeneratedContent, false);
  // "Not applicable" answers are left to App Store Connect.
  assert.equal("socialMediaAgeRestricted" in rating, false);
});

test("an age-rating row the script cannot map fails loudly", () => {
  const md =
    "## Age rating answers\n\n| Section | Item | Answer | Reason |\n|---|---|---|---|\n| X | Space Travel | None | |\n";
  assert.throws(() => ageRating(md), /unknown item/);
  const bad =
    "## Age rating answers\n\n| Section | Item | Answer | Reason |\n|---|---|---|---|\n| X | Realistic Violence | Sometimes | |\n";
  assert.throws(() => ageRating(bad), /answer/);
});

test("review notes are the text block, cut on a line under 4000 bytes", () => {
  const md =
    "## App Review Information: Notes\n\nPaste it.\n\n```text\nline one\nline two\n```\n\n## Next\n";
  assert.equal(reviewNotes(md), "line one\nline two");
  const long = Array.from(
    { length: 300 },
    (_, i) => `Bước ${i} kiểm tra thông báo`
  ).join("\n");
  const cut = trimBytes(long);
  assert.ok(Buffer.byteLength(cut) <= NOTES_BYTES);
  assert.ok(
    long.startsWith(cut) && cut.endsWith("kiểm tra thông báo"),
    "cut on a whole line"
  );
});

test("sections and version follow the files' own format", () => {
  assert.deepEqual(sections("intro\n## Name\nAI;DR\n\n## Subtitle\nRanked\n"), {
    Name: "AI;DR",
    Subtitle: "Ranked",
  });
  assert.equal(
    marketingVersion("  MARKETING_VERSION: 0.1.10 # x-release-please-version"),
    "0.1.10"
  );
});

test("screenshot sizes map to the App Store Connect display types", () => {
  assert.equal(displayType(1320, 2868), "APP_IPHONE_67");
  assert.equal(displayType(1284, 2778), "APP_IPHONE_65");
  assert.equal(displayType(1206, 2622), "APP_IPHONE_61");
  assert.equal(displayType(2064, 2752), "APP_IPAD_PRO_3GEN_129");
  assert.equal(displayType(1000, 1000), null);
});

test("a screenshot folder becomes one ordered set per locale and display type", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "asc-shots-"));
  mkdirSync(path.join(dir, "6.9"));
  mkdirSync(path.join(dir, "13"));
  writeFileSync(path.join(dir, "6.9", "en-02-today.png"), fakePng(1320, 2868));
  writeFileSync(path.join(dir, "6.9", "en-01-feed.png"), fakePng(1320, 2868));
  writeFileSync(path.join(dir, "6.9", "vi-01-feed.png"), fakePng(1320, 2868));
  writeFileSync(path.join(dir, "13", "en-01-feed.png"), fakePng(2064, 2752));
  const plan = screenshotPlan(dir);
  const en67 = plan.find(
    (g) => g.locale === "en-US" && g.displayType === "APP_IPHONE_67"
  );
  assert.deepEqual(
    en67.shots.map((s) => s.fileName),
    ["en-01-feed.png", "en-02-today.png"]
  );
  assert.ok(
    plan.some((g) => g.locale === "vi" && g.displayType === "APP_IPHONE_67")
  );
  assert.ok(plan.some((g) => g.displayType === "APP_IPAD_PRO_3GEN_129"));
  assert.match(en67.shots[0].checksum, /^[0-9a-f]{32}$/);
  writeFileSync(path.join(dir, "6.9", "en-03-wrong.png"), fakePng(800, 600));
  assert.throws(() => screenshotPlan(dir), /fits no display type/);
});

test("a rerun with the same files changes nothing", () => {
  const wanted = [
    { fileName: "en-01-feed.png", checksum: "a" },
    { fileName: "en-02-today.png", checksum: "b" },
  ];
  assert.equal(
    sameShots(
      wanted.map((s) => ({ ...s, id: "x" })),
      wanted
    ),
    true
  );
  assert.equal(
    sameShots([...wanted].reverse(), wanted),
    false,
    "order matters: it is the listing order"
  );
  assert.equal(
    sameShots(
      [{ fileName: "en-01-feed.png", checksum: "old" }, wanted[1]],
      wanted
    ),
    false
  );
  assert.deepEqual(
    diff(
      { name: "A", subtitle: "B" },
      { name: "A", subtitle: "C", promo: undefined }
    ),
    [{ field: "subtitle", from: "B", to: "C" }]
  );
});

test("phone numbers never reach the log", () => {
  assert.equal(
    redact("PATCH failed for +84 912 345 678"),
    "PATCH failed for +[redacted]"
  );
});

test("the JWT is ES256 and verifies with the key's public half", () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const token = signAppStoreJwt(pem, {
    keyId: "KEY",
    issuer: "ISS",
    now: 1000,
  });
  const [h, p, s] = token.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), {
    alg: "ES256",
    kid: "KEY",
    typ: "JWT",
  });
  assert.equal(
    JSON.parse(Buffer.from(p, "base64url")).aud,
    "appstoreconnect-v1"
  );
  const ok = crypto.verify(
    "sha256",
    Buffer.from(`${h}.${p}`),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(s, "base64url")
  );
  assert.equal(ok, true);
});

test("old screenshots are deleted after the upload unless the set would overflow", () => {
  const old = (n) => Array.from({ length: n }, (_, i) => ({ id: `o${i}` }));
  assert.deepEqual(deleteBeforeUpload(old(3), 3), { early: [], late: old(3) });
  const full = deleteBeforeUpload(old(10), 4);
  assert.deepEqual(full.early, old(4));
  assert.equal(full.late.length, 6);
  assert.equal(full.late.length + 4 <= 10, true);
});

test("What's New with a link, a ticket number or markdown fails the run", () => {
  assert.equal(
    plainListingText("What's New", "Make it yours."),
    "Make it yours."
  );
  for (const bad of [
    "Fixed ([#1325](https://github.com/duyet/aidr/issues/1325)).",
    "See https://aidr.today/release.",
    "Fixed #1325 today.",
    "A **bold** claim.",
    "- first\n- second",
    "Two things \u2014 one dash.",
    "Pages 3\u20135.",
  ]) {
    assert.throws(() => plainListingText("What's New", bad), /plain text/, bad);
  }
});

test("What's New is a few short lines, in both languages, each its own", () => {
  const { locales } = desiredListing(readRepoFiles());
  const en = locales["en-US"].version.whatsNew;
  const vi = locales.vi.version.whatsNew;
  const lines = (text) => text.split("\n").filter((l) => l.trim());
  assert.ok(lines(en).length >= 3 && lines(en).length <= 10, "3 to 10 lines");
  assert.equal(
    lines(vi).length,
    lines(en).length,
    "one Vietnamese line per English line"
  );
  assert.notEqual(vi, en, "Vietnamese is not the English copy");
  assert.ok(en.length <= 1200, "short enough to read at a glance");
});

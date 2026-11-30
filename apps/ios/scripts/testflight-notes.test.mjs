import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  formatReleaseNotes,
  marketingVersion,
  notesFromSubjects,
  reviewReady,
  signAppStoreJwt,
  versionFromTag,
} from "./testflight-notes.mjs";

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

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  APP_CAPABILITIES,
  bundleIdBody,
  exportOptionsPlist,
  profileIncludesEntitlements,
  SHARE_CAPABILITIES,
  signingTargets,
} from "./ci-signing.mjs";

const targets = signingTargets();
const share = targets.find((t) => t.bundleId === "oneni.aidr.app.share");
const app = targets.find((t) => t.bundleId === "oneni.aidr.app");

test("the extension is a second App Store profile and asks for no capabilities", () => {
  assert.equal(share.createIfMissing, true);
  assert.deepEqual(share.capabilities, []);
  assert.equal(share.profileName, "AIDR Share App Store CI");
  assert.deepEqual(SHARE_CAPABILITIES, []);
  for (const type of [
    "PUSH_NOTIFICATIONS",
    "APPLE_ID_AUTH",
    "ASSOCIATED_DOMAINS",
  ]) {
    assert.equal(
      share.capabilities.some((c) => c.type === type),
      false,
      type
    );
  }
  assert.deepEqual(
    app.capabilities.map((c) => c.type),
    APP_CAPABILITIES.map((c) => c.type)
  );
  assert.equal(app.createIfMissing, false);
});

test("an empty capability list does not demand the app entitlements", () => {
  const bare = "<plist><dict></dict></plist>";
  assert.equal(profileIncludesEntitlements(bare, SHARE_CAPABILITIES), true);
  assert.equal(profileIncludesEntitlements(bare, APP_CAPABILITIES), false);
  const full = APP_CAPABILITIES.map((c) => `<key>${c.entitlement}</key>`).join(
    ""
  );
  assert.equal(profileIncludesEntitlements(full, APP_CAPABILITIES), true);
});

test("export options name both provisioning profiles", () => {
  const plist = exportOptionsPlist("TEAMID", targets);
  assert.match(plist, /<string>app-store-connect<\/string>/);
  assert.match(plist, /<string>manual<\/string>/);
  assert.match(plist, /<key>teamID<\/key><string>TEAMID<\/string>/);
  assert.match(
    plist,
    /<key>oneni\.aidr\.app<\/key><string>AIDR App Store CI<\/string>/
  );
  assert.match(
    plist,
    /<key>oneni\.aidr\.app\.share<\/key><string>AIDR Share App Store CI<\/string>/
  );
  assert.doesNotMatch(plist, /aps-environment/);
});

test("the extension App ID is plain iOS, with no capability payload", () => {
  const body = bundleIdBody("oneni.aidr.app.share", "AIDR Share");
  assert.equal(body.data.type, "bundleIds");
  assert.deepEqual(body.data.attributes, {
    identifier: "oneni.aidr.app.share",
    name: "AIDR Share",
    platform: "IOS",
  });
  assert.equal("capabilities" in body.data.attributes, false);
});

test("the project and the archive pass the extension profile through", () => {
  const project = readFileSync(
    new URL("../project.yml", import.meta.url),
    "utf8"
  );
  const start = project.indexOf("  AIDRShare:");
  const block = project.slice(start, project.indexOf("\n  AIDRKitTests:"));
  assert.match(block, /PRODUCT_BUNDLE_IDENTIFIER: oneni\.aidr\.app\.share/);
  assert.match(
    block,
    /PROVISIONING_PROFILE_SPECIFIER: \$\(AIDR_SHARE_PROFILE\)/
  );
  assert.match(block, /CFBundleDisplayName: "Contribute to AI;DR"/);
  assert.match(block, /com\.apple\.share-services/);
  assert.doesNotMatch(block, /CODE_SIGN_ENTITLEMENTS/);
  assert.doesNotMatch(block, /aps-environment/);
  assert.doesNotMatch(block, /associated-domains/);
  assert.doesNotMatch(block, /applesignin/);
  assert.match(
    project,
    /target: AIDRShare\n {8}embed: true\n {8}codeSign: true\n {8}link: false/
  );
  assert.match(project, /\$\(AIDR_PROFILE\)/);

  const workflow = readFileSync(
    new URL("../../../.github/workflows/ios.yml", import.meta.url),
    "utf8"
  );
  assert.match(
    workflow,
    /AIDR_SHARE_PROFILE="\$\{\{ steps\.signing\.outputs\.share_profile \}\}"/
  );
});

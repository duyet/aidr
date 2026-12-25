import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  ACTION_CAPABILITIES,
  APP_CAPABILITIES,
  APP_GROUP_ID,
  bundleIdBody,
  exportOptionsPlist,
  profileIncludesEntitlements,
  SHARE_CAPABILITIES,
  signingTargets,
  WIDGET_CAPABILITIES,
} from "./ci-signing.mjs";

const targets = signingTargets();
const share = targets.find((t) => t.bundleId === "oneni.aidr.app.share");
const action = targets.find((t) => t.bundleId === "oneni.aidr.app.action");
const app = targets.find((t) => t.bundleId === "oneni.aidr.app");
const widget = targets.find((t) => t.bundleId === "oneni.aidr.app.widget");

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
  assert.equal(
    app.capabilities.filter((c) => c.type === "APP_GROUPS").length,
    1
  );
  assert.equal(
    app.capabilities.find((c) => c.type === "APP_GROUPS")?.group,
    APP_GROUP_ID
  );
});

test("the action extension is another plain App Store profile", () => {
  assert.equal(action.createIfMissing, true);
  assert.deepEqual(action.capabilities, []);
  assert.equal(action.profileName, "AIDR Action App Store CI");
  assert.equal(action.bundleName, "AIDR Action");
  assert.deepEqual(ACTION_CAPABILITIES, []);
});

test("the widget is a third App Store profile and asks only for the app group", () => {
  assert.equal(widget.createIfMissing, true);
  assert.equal(widget.profileName, "AIDR Widget App Store CI");
  assert.equal(widget.bundleName, "AIDR Widget");
  assert.deepEqual(widget.capabilities, WIDGET_CAPABILITIES);
  assert.equal(widget.capabilities[0]?.type, "APP_GROUPS");
  assert.equal(widget.capabilities[0]?.group, APP_GROUP_ID);
  assert.equal(
    widget.capabilities[0]?.group,
    app.capabilities.find((c) => c.group)?.group
  );
  for (const type of [
    "PUSH_NOTIFICATIONS",
    "APPLE_ID_AUTH",
    "ASSOCIATED_DOMAINS",
  ]) {
    assert.equal(
      widget.capabilities.some((c) => c.type === type),
      false,
      type
    );
  }
});

test("an empty capability list does not demand the app entitlements", () => {
  const bare = "<plist><dict></dict></plist>";
  assert.equal(profileIncludesEntitlements(bare, SHARE_CAPABILITIES), true);
  assert.equal(profileIncludesEntitlements(bare, APP_CAPABILITIES), false);
  const full = APP_CAPABILITIES.map((c) => {
    const group = c.group ? `<string>${c.group}</string>` : "";
    return `<key>${c.entitlement}</key>${group}`;
  }).join("");
  assert.equal(profileIncludesEntitlements(full, APP_CAPABILITIES), true);
  const keyOnly = APP_CAPABILITIES.map(
    (c) => `<key>${c.entitlement}</key>`
  ).join("");
  assert.equal(profileIncludesEntitlements(keyOnly, APP_CAPABILITIES), false);
  assert.equal(profileIncludesEntitlements(full, WIDGET_CAPABILITIES), true);
});

test("export options name every provisioning profile", () => {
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
  assert.match(
    plist,
    /<key>oneni\.aidr\.app\.action<\/key><string>AIDR Action App Store CI<\/string>/
  );
  assert.match(
    plist,
    /<key>oneni\.aidr\.app\.widget<\/key><string>AIDR Widget App Store CI<\/string>/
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
  const block = project.slice(start, project.indexOf("\n  AIDRAction:"));
  assert.match(block, /PRODUCT_BUNDLE_IDENTIFIER: oneni\.aidr\.app\.share/);
  assert.match(
    block,
    /PROVISIONING_PROFILE_SPECIFIER: \$\(AIDR_SHARE_PROFILE\)/
  );
  assert.match(block, /CFBundleDisplayName: "Send to AI;DR"/);
  // The icon row is share-services. Edit Actions is the action target.
  assert.match(block, /com\.apple\.share-services/);
  assert.doesNotMatch(block, /com\.apple\.ui-services/);
  assert.match(block, /NSExtensionActivationDictionaryVersion: 2/);
  assert.match(block, /NSExtensionActivationSupportsText: true/);
  assert.match(block, /NSExtensionActivationSupportsWebURLWithMaxCount: 32/);
  assert.doesNotMatch(
    block,
    /NSExtensionActivationSupportsWebURLWithMaxCount: 1\b/
  );
  const actionStart = project.indexOf("  AIDRAction:");
  const actionBlock = project.slice(
    actionStart,
    project.indexOf("\n  AIDRWidget:")
  );
  assert.match(
    actionBlock,
    /PRODUCT_BUNDLE_IDENTIFIER: oneni\.aidr\.app\.action/
  );
  assert.match(
    actionBlock,
    /PROVISIONING_PROFILE_SPECIFIER: \$\(AIDR_ACTION_PROFILE\)/
  );
  assert.match(actionBlock, /PRODUCT_MODULE_NAME: AIDRAction/);
  assert.match(actionBlock, /com\.apple\.ui-services/);
  assert.doesNotMatch(actionBlock, /com\.apple\.share-services/);
  assert.match(
    actionBlock,
    /NSExtensionPrincipalClass: AIDRAction\.ShareViewController/
  );
  assert.match(actionBlock, /NSExtensionActivationDictionaryVersion: 2/);
  assert.doesNotMatch(actionBlock, /CODE_SIGN_ENTITLEMENTS/);
  assert.doesNotMatch(block, /CODE_SIGN_ENTITLEMENTS/);
  assert.doesNotMatch(block, /aps-environment/);
  assert.doesNotMatch(block, /associated-domains/);
  assert.doesNotMatch(block, /applesignin/);
  assert.match(
    project,
    /target: AIDRShare\n {8}embed: true\n {8}codeSign: true\n {8}link: false/
  );
  assert.match(
    project,
    /target: AIDRAction\n {8}embed: true\n {8}codeSign: true\n {8}link: false/
  );
  assert.match(
    project,
    /target: AIDRWidget\n {8}embed: true\n {8}codeSign: true\n {8}link: false/
  );
  assert.match(project, /\$\(AIDR_PROFILE\)/);

  const widgetStart = project.indexOf("  AIDRWidget:");
  const widgetBlock = project.slice(
    widgetStart,
    project.indexOf("\n  AIDRKitTests:")
  );
  assert.match(
    widgetBlock,
    /PRODUCT_BUNDLE_IDENTIFIER: oneni\.aidr\.app\.widget/
  );
  assert.match(widgetBlock, /PRODUCT_MODULE_NAME: AIDRWidget/);
  assert.match(widgetBlock, /APPLICATION_EXTENSION_API_ONLY: YES/);
  assert.match(widgetBlock, /com\.apple\.widgetkit-extension/);
  assert.match(widgetBlock, /CFBundleDisplayName: "AI;DR"/);
  assert.match(
    widgetBlock,
    /PROVISIONING_PROFILE_SPECIFIER: \$\(AIDR_WIDGET_PROFILE\)/
  );
  assert.match(
    widgetBlock,
    /CODE_SIGN_ENTITLEMENTS: AIDRWidget\/AIDRWidget\.entitlements/
  );
  assert.doesNotMatch(widgetBlock, /aps-environment/);
  assert.doesNotMatch(widgetBlock, /associated-domains/);
  assert.doesNotMatch(widgetBlock, /applesignin/);

  const appEntitlements = readFileSync(
    new URL("../AIDR/AIDR.entitlements", import.meta.url),
    "utf8"
  );
  const widgetEntitlements = readFileSync(
    new URL("../AIDRWidget/AIDRWidget.entitlements", import.meta.url),
    "utf8"
  );
  for (const file of [appEntitlements, widgetEntitlements]) {
    assert.match(file, /com\.apple\.security\.application-groups/);
    assert.equal(file.split(APP_GROUP_ID).length - 1, 1);
  }
  assert.match(appEntitlements, /com\.apple\.developer\.associated-domains/);
  assert.match(appEntitlements, /applinks:aidr\.today/);
  assert.doesNotMatch(widgetEntitlements, /aps-environment/);
  assert.doesNotMatch(widgetEntitlements, /associated-domains/);
  assert.doesNotMatch(widgetEntitlements, /applesignin/);

  const workflow = readFileSync(
    new URL("../../../.github/workflows/ios.yml", import.meta.url),
    "utf8"
  );
  assert.match(
    workflow,
    /AIDR_SHARE_PROFILE="\$\{\{ steps\.signing\.outputs\.share_profile \}\}"/
  );
  assert.match(
    workflow,
    /AIDR_ACTION_PROFILE="\$\{\{ steps\.signing\.outputs\.action_profile \}\}"/
  );
  assert.match(
    workflow,
    /AIDR_WIDGET_PROFILE="\$\{\{ steps\.signing\.outputs\.widget_profile \}\}"/
  );
});

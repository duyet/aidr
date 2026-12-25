// TestFlight signing that reuses one certificate.
//
// A certificate's private key lives only in the keychain that made it, and
// every Actions runner starts empty, so automatic signing asked Apple for a
// new Apple Development certificate on every run until the team hit its
// limit. The team now has one Apple Distribution certificate, kept as the
// IOS_DIST_P12 and IOS_DIST_P12_PASSWORD secrets and shared by its apps.
// `setup` imports it into a temporary keychain, finds this app's App Store
// profile by name (or makes it once, with that certificate), installs the
// profile and writes the export options. `cleanup` removes the keychain.
// Nothing new is created on Apple's side after the first run.
//
// The App ID needs a capability for each entitlement in AIDR.entitlements, and
// a profile embeds the entitlements its App ID had when it was made. So
// `setup` first turns on any missing capability, then replaces a profile that
// lacks one of their entitlements. `capabilities` runs only the first step
// (it needs the three ASC_* variables, nothing else).
//
// The share extension (oneni.aidr.app.share), the action extension
// (oneni.aidr.app.action) and the widget extension (oneni.aidr.app.widget) are
// more bundles in the same archive. Each App ID is created once if it is
// missing. The share and action extensions get no push, associated domains,
// Sign in with Apple, or App Group. The app and the widget get App Groups.
// Export options name every profile.
//
// The App Store Connect API can turn APP_GROUPS on. It cannot register the
// group identifier. Register group.oneni.aidr.app once in the developer portal
// (Identifiers, App Groups) and assign it to oneni.aidr.app and
// oneni.aidr.app.widget. Until that group is on the App ID, the profile has no
// com.apple.security.application-groups entry for it and setup replaces the
// profile every run. The signed archive then fails entitlement matching.
//
//   node scripts/ci-signing.mjs setup     (sets the "profile" step output)
//   node scripts/ci-signing.mjs capabilities
//   node scripts/ci-signing.mjs cleanup
//
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, APPLE_TEAM_ID, IOS_DIST_P12
// (base64), IOS_DIST_P12_PASSWORD. BUNDLE_ID and PROFILE_NAME default to AIDR's.
// SHARE_BUNDLE_ID and SHARE_PROFILE_NAME default to the share extension's.
// ACTION_BUNDLE_ID and ACTION_PROFILE_NAME default to the action extension's.
// WIDGET_BUNDLE_ID and WIDGET_PROFILE_NAME default to the widget's.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ascClient, signAppStoreJwt } from "./asc-client.mjs";

export const APP_BUNDLE_ID = "oneni.aidr.app";
export const APP_PROFILE_NAME = "AIDR App Store CI";
export const SHARE_BUNDLE_ID = "oneni.aidr.app.share";
export const SHARE_BUNDLE_NAME = "AIDR Share";
export const SHARE_PROFILE_NAME = "AIDR Share App Store CI";
export const ACTION_BUNDLE_ID = "oneni.aidr.app.action";
export const ACTION_BUNDLE_NAME = "AIDR Action";
export const ACTION_PROFILE_NAME = "AIDR Action App Store CI";
export const WIDGET_BUNDLE_ID = "oneni.aidr.app.widget";
export const WIDGET_BUNDLE_NAME = "AIDR Widget";
export const WIDGET_PROFILE_NAME = "AIDR Widget App Store CI";
export const APP_GROUP_ID = "group.oneni.aidr.app";

const WWDR = "https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer";
const TEMP = process.env.RUNNER_TEMP || "build";
const KEYCHAIN = join(TEMP, "ci-sign.keychain-db");
/**
 * App Groups. `type` is what App Store Connect accepts on bundleIdCapabilities.
 * `group` is not posted: the API has no setting for the identifier. A profile
 * is reused only when it already contains that group id.
 */
export const APP_GROUP_CAPABILITY = {
  type: "APP_GROUPS",
  entitlement: "com.apple.security.application-groups",
  group: APP_GROUP_ID,
};

/** Each App ID capability the Release entitlements need, and the key it puts in a profile. */
export const APP_CAPABILITIES = [
  { type: "PUSH_NOTIFICATIONS", entitlement: "aps-environment" },
  {
    type: "APPLE_ID_AUTH",
    entitlement: "com.apple.developer.applesignin",
    settings: [
      {
        key: "APPLE_ID_AUTH_APP_CONSENT",
        options: [{ key: "PRIMARY_APP_CONSENT" }],
      },
    ],
  },
  {
    type: "ASSOCIATED_DOMAINS",
    entitlement: "com.apple.developer.associated-domains",
  },
  APP_GROUP_CAPABILITY,
];
/** The share extension asks for none of those. */
export const SHARE_CAPABILITIES = [];
/** The action extension asks for none of those either. */
export const ACTION_CAPABILITIES = [];
/** The widget shares the app group and nothing else. */
export const WIDGET_CAPABILITIES = [APP_GROUP_CAPABILITY];

/**
 * The bundles a signed archive must provision. The app id already exists.
 * The share, action and widget ids are created on the first run.
 */
export function signingTargets({
  appBundleId = APP_BUNDLE_ID,
  appProfileName = APP_PROFILE_NAME,
  shareBundleId = SHARE_BUNDLE_ID,
  shareProfileName = SHARE_PROFILE_NAME,
  actionBundleId = ACTION_BUNDLE_ID,
  actionProfileName = ACTION_PROFILE_NAME,
  widgetBundleId = WIDGET_BUNDLE_ID,
  widgetProfileName = WIDGET_PROFILE_NAME,
} = {}) {
  return [
    {
      role: "app",
      bundleId: appBundleId,
      profileName: appProfileName,
      bundleName: "AIDR",
      capabilities: APP_CAPABILITIES,
      createIfMissing: false,
    },
    {
      role: "share",
      bundleId: shareBundleId,
      profileName: shareProfileName,
      bundleName: SHARE_BUNDLE_NAME,
      capabilities: SHARE_CAPABILITIES,
      createIfMissing: true,
    },
    {
      role: "action",
      bundleId: actionBundleId,
      profileName: actionProfileName,
      bundleName: ACTION_BUNDLE_NAME,
      capabilities: ACTION_CAPABILITIES,
      createIfMissing: true,
    },
    {
      role: "widget",
      bundleId: widgetBundleId,
      profileName: widgetProfileName,
      bundleName: WIDGET_BUNDLE_NAME,
      capabilities: WIDGET_CAPABILITIES,
      createIfMissing: true,
    },
  ];
}

export function bundleIdBody(identifier, name) {
  return {
    data: {
      type: "bundleIds",
      attributes: { identifier, name, platform: "IOS" },
    },
  };
}

/** True when the profile was made after every listed capability was on. An empty list passes. */
export function profileIncludesEntitlements(content, capabilities) {
  return capabilities.every((capability) => {
    if (!content.includes(`<key>${capability.entitlement}</key>`)) return false;
    if (
      capability.group &&
      !content.includes(`<string>${capability.group}</string>`)
    )
      return false;
    return true;
  });
}

export function exportOptionsPlist(teamId, targets) {
  const profiles = targets
    .map(
      ({ bundleId, profileName }) =>
        `    <key>${bundleId}</key><string>${profileName}</string>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Apple Distribution</string>
  <key>provisioningProfiles</key>
  <dict>
${profiles}
  </dict>
  <key>teamID</key><string>${teamId}</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
  <key>uploadSymbols</key><true/>
</dict>
</plist>
`;
}

function targetsFromEnv() {
  return signingTargets({
    appBundleId: process.env.BUNDLE_ID || APP_BUNDLE_ID,
    appProfileName: process.env.PROFILE_NAME || APP_PROFILE_NAME,
    shareBundleId: process.env.SHARE_BUNDLE_ID || SHARE_BUNDLE_ID,
    shareProfileName: process.env.SHARE_PROFILE_NAME || SHARE_PROFILE_NAME,
    actionBundleId: process.env.ACTION_BUNDLE_ID || ACTION_BUNDLE_ID,
    actionProfileName: process.env.ACTION_PROFILE_NAME || ACTION_PROFILE_NAME,
    widgetBundleId: process.env.WIDGET_BUNDLE_ID || WIDGET_BUNDLE_ID,
    widgetProfileName: process.env.WIDGET_PROFILE_NAME || WIDGET_PROFILE_NAME,
  });
}

const asc = ascClient(() =>
  signAppStoreJwt(readFileSync(process.env.ASC_KEY_PATH, "utf8"), {
    keyId: process.env.ASC_KEY_ID,
    issuer: process.env.ASC_ISSUER_ID,
  })
);

function sh(cmd, args, env) {
  return execFileSync(cmd, args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...env },
  });
}

function summary(line) {
  if (process.env.GITHUB_STEP_SUMMARY)
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`, { flag: "a" });
  console.log(line);
}

/** The Apple certificate record whose content matches the one in the .p12. */
async function certificateId(p12, password) {
  // macOS ships LibreSSL; OpenSSL 3 reads the same file only with -legacy.
  const read = (extra) =>
    sh(
      "/usr/bin/openssl",
      [
        "pkcs12",
        ...extra,
        "-in",
        p12,
        "-clcerts",
        "-nokeys",
        "-passin",
        "env:P12_PASS",
      ],
      {
        P12_PASS: password,
      }
    );
  let pem;
  try {
    pem = read([]);
  } catch {
    pem = read(["-legacy"]);
  }
  const pemFile = join(TEMP, "ci-sign.pem");
  writeFileSync(pemFile, pem);
  const der = sh("/usr/bin/openssl", [
    "x509",
    "-in",
    pemFile,
    "-outform",
    "DER",
  ]).toString("base64");
  const { data } = await asc(
    "GET",
    "/v1/certificates?filter[certificateType]=DISTRIBUTION&limit=200"
  );
  const match = data.find((cert) => cert.attributes.certificateContent === der);
  if (!match)
    throw new Error(
      "IOS_DIST_P12 holds no Apple Distribution certificate this team still has. It was revoked or expired: make a new one."
    );
  return match.id;
}

async function findBundle(identifier) {
  const bundles = await asc(
    "GET",
    `/v1/bundleIds?filter[identifier]=${encodeURIComponent(identifier)}&limit=20`
  );
  return (
    bundles.data.find((b) => b.attributes.identifier === identifier) ?? null
  );
}

async function bundleRecord(identifier) {
  const bundle = await findBundle(identifier);
  if (!bundle)
    throw new Error(`No bundle id ${identifier} in App Store Connect`);
  return bundle;
}

async function ensureBundle(identifier, name) {
  const existing = await findBundle(identifier);
  if (existing) return existing;
  try {
    const made = await asc(
      "POST",
      "/v1/bundleIds",
      bundleIdBody(identifier, name)
    );
    summary(`Registered App ID ${identifier}.`);
    return made.data;
  } catch (error) {
    const again = await findBundle(identifier);
    if (again) return again;
    throw error;
  }
}

/** Turns on each capability the App ID lacks. Reads first, so a second run changes nothing. */
async function ensureCapabilities(bundle, capabilities) {
  if (capabilities.length === 0) return;
  const { data } = await asc(
    "GET",
    `/v1/bundleIds/${bundle.id}/bundleIdCapabilities`
  );
  const enabled = new Set(data.map((c) => c.attributes.capabilityType));
  for (const { type, settings } of capabilities) {
    if (enabled.has(type)) continue;
    await asc("POST", "/v1/bundleIdCapabilities", {
      data: {
        type: "bundleIdCapabilities",
        attributes: { capabilityType: type, ...(settings && { settings }) },
        relationships: {
          bundleId: { data: { type: "bundleIds", id: bundle.id } },
        },
      },
    });
    summary(`Enabled ${type} on ${bundle.attributes.identifier}.`);
  }
  console.log(
    `${bundle.attributes.identifier} has ${capabilities.map((c) => c.type).join(" and ")}.`
  );
}

function profileContent(p) {
  return Buffer.from(p.attributes.profileContent, "base64").toString("latin1");
}

function sameBundle(p, bundle) {
  const id = p.relationships?.bundleId?.data?.id;
  return !id || id === bundle.id;
}

/** This bundle's App Store profile with that certificate, made once and reused. */
async function ensureProfile(certId, bundle, name, capabilities) {
  const found = await asc(
    "GET",
    `/v1/profiles?filter[name]=${encodeURIComponent(name)}&include=certificates,bundleId&limit=20`
  );
  for (const p of found.data.filter((p) => p.attributes.name === name)) {
    const certs = p.relationships?.certificates?.data?.map((c) => c.id) ?? [];
    if (
      p.attributes.profileState === "ACTIVE" &&
      certs.includes(certId) &&
      sameBundle(p, bundle) &&
      profileIncludesEntitlements(profileContent(p), capabilities)
    )
      return p;
    // Expired, invalid, made for another certificate or bundle, or older than a capability: replace it.
    await asc("DELETE", `/v1/profiles/${p.id}`);
  }
  const made = await asc("POST", "/v1/profiles", {
    data: {
      type: "profiles",
      attributes: { name, profileType: "IOS_APP_STORE" },
      relationships: {
        bundleId: { data: { type: "bundleIds", id: bundle.id } },
        certificates: { data: [{ type: "certificates", id: certId }] },
      },
    },
  });
  summary(
    `Made the App Store profile "${name}" (first run, or the old one was replaced).`
  );
  return made.data;
}

function installProvision(p) {
  const content = Buffer.from(p.attributes.profileContent, "base64");
  for (const folder of [
    join(homedir(), "Library/MobileDevice/Provisioning Profiles"),
    join(homedir(), "Library/Developer/Xcode/UserData/Provisioning Profiles"),
  ]) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, `${p.attributes.uuid}.mobileprovision`),
      content
    );
  }
}

async function provision(certId, target) {
  const bundle = target.createIfMissing
    ? await ensureBundle(target.bundleId, target.bundleName)
    : await bundleRecord(target.bundleId);
  await ensureCapabilities(bundle, target.capabilities);
  return ensureProfile(certId, bundle, target.profileName, target.capabilities);
}

async function setup() {
  mkdirSync("build", { recursive: true });
  const password = process.env.IOS_DIST_P12_PASSWORD;
  const p12 = join(TEMP, "ci-sign.p12");
  writeFileSync(p12, Buffer.from(process.env.IOS_DIST_P12, "base64"));
  const targets = targetsFromEnv();
  const certId = await certificateId(p12, password);
  const profiles = [];
  for (const target of targets) profiles.push(await provision(certId, target));
  for (const p of profiles) installProvision(p);

  const keychainPassword = randomBytes(18).toString("base64url");
  if (process.env.GITHUB_ACTIONS)
    console.log(`::add-mask::${keychainPassword}`);
  sh("security", ["create-keychain", "-p", keychainPassword, KEYCHAIN]);
  sh("security", ["set-keychain-settings", "-lut", "21600", KEYCHAIN]);
  sh("security", ["unlock-keychain", "-p", keychainPassword, KEYCHAIN]);
  const wwdr = join(TEMP, "AppleWWDRCAG3.cer");
  sh("curl", ["-fsSL", "-o", wwdr, WWDR]);
  sh("security", ["import", wwdr, "-k", KEYCHAIN, "-T", "/usr/bin/codesign"]);
  sh("security", [
    "import",
    p12,
    "-k",
    KEYCHAIN,
    "-P",
    password,
    "-T",
    "/usr/bin/codesign",
    "-T",
    "/usr/bin/security",
  ]);
  sh("security", [
    "set-key-partition-list",
    "-S",
    "apple-tool:,apple:,codesign:",
    "-s",
    "-k",
    keychainPassword,
    KEYCHAIN,
  ]);
  const existing = sh("security", ["list-keychains", "-d", "user"])
    .toString()
    .split("\n")
    .map((line) => line.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
  sh("security", ["list-keychains", "-d", "user", "-s", KEYCHAIN, ...existing]);
  rmSync(p12);

  writeFileSync(
    "build/ExportOptions.plist",
    exportOptionsPlist(process.env.APPLE_TEAM_ID, targets)
  );
  const app = targets.find((target) => target.role === "app");
  const share = targets.find((target) => target.role === "share");
  const action = targets.find((target) => target.role === "action");
  const widget = targets.find((target) => target.role === "widget");
  if (!app || !share || !action || !widget)
    throw new Error(
      "signing targets are missing the app, share, action, or widget"
    );
  if (process.env.GITHUB_OUTPUT)
    writeFileSync(
      process.env.GITHUB_OUTPUT,
      `profile=${app.profileName}\nshare_profile=${share.profileName}\naction_profile=${action.profileName}\nwidget_profile=${widget.profileName}\n`,
      { flag: "a" }
    );
  summary(
    `Signing with the team's Apple Distribution certificate and the profiles "${app.profileName}", "${share.profileName}", "${action.profileName}" and "${widget.profileName}".`
  );
}

function cleanup() {
  if (existsSync(KEYCHAIN)) {
    try {
      sh("security", ["delete-keychain", KEYCHAIN]);
    } catch {}
  }
}

/** Turns on capabilities for bundles that already exist. Does not register a new App ID. */
async function enableExistingCapabilities() {
  for (const target of targetsFromEnv()) {
    const bundle = target.createIfMissing
      ? await findBundle(target.bundleId)
      : await bundleRecord(target.bundleId);
    if (!bundle) continue;
    await ensureCapabilities(bundle, target.capabilities);
  }
}

async function main() {
  const command = process.argv[2];
  if (command === "setup") await setup();
  else if (command === "capabilities") await enableExistingCapabilities();
  else if (command === "cleanup") cleanup();
  else {
    console.error("usage: ci-signing.mjs setup|capabilities|cleanup");
    process.exit(2);
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) await main();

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
//   node scripts/ci-signing.mjs setup     (sets the "profile" step output)
//   node scripts/ci-signing.mjs capabilities
//   node scripts/ci-signing.mjs cleanup
//
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, APPLE_TEAM_ID, IOS_DIST_P12
// (base64), IOS_DIST_P12_PASSWORD. BUNDLE_ID and PROFILE_NAME default to AIDR's.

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
import { ascClient, signAppStoreJwt } from "./asc-client.mjs";

const BUNDLE_ID = process.env.BUNDLE_ID || "oneni.aidr.app";
const PROFILE_NAME = process.env.PROFILE_NAME || "AIDR App Store CI";
const WWDR = "https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer";
const TEMP = process.env.RUNNER_TEMP || "build";
const KEYCHAIN = join(TEMP, "ci-sign.keychain-db");
/** Each App ID capability the Release entitlements need, and the key it puts in a profile. */
const CAPABILITIES = [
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
];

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

async function bundleRecord() {
  const bundles = await asc(
    "GET",
    `/v1/bundleIds?filter[identifier]=${BUNDLE_ID}&limit=20`
  );
  const bundle = bundles.data.find(
    (b) => b.attributes.identifier === BUNDLE_ID
  );
  if (!bundle)
    throw new Error(`No bundle id ${BUNDLE_ID} in App Store Connect`);
  return bundle;
}

/** Turns on each capability the App ID lacks. Reads first, so a second run changes nothing. */
async function ensureCapabilities(bundle) {
  const { data } = await asc(
    "GET",
    `/v1/bundleIds/${bundle.id}/bundleIdCapabilities`
  );
  const enabled = new Set(data.map((c) => c.attributes.capabilityType));
  for (const { type, settings } of CAPABILITIES) {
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
    summary(`Enabled ${type} on ${BUNDLE_ID}.`);
  }
  console.log(
    `${BUNDLE_ID} has ${CAPABILITIES.map((c) => c.type).join(" and ")}.`
  );
}

/** Whether the profile was made after every capability was on: its embedded entitlements name each one. */
function hasEntitlements(p) {
  const content = Buffer.from(p.attributes.profileContent, "base64").toString(
    "latin1"
  );
  return CAPABILITIES.every(({ entitlement }) =>
    content.includes(`<key>${entitlement}</key>`)
  );
}

/** This app's App Store profile with that certificate, made once and reused. */
async function profile(certId, bundle) {
  const found = await asc(
    "GET",
    `/v1/profiles?filter[name]=${encodeURIComponent(PROFILE_NAME)}&include=certificates,bundleId&limit=20`
  );
  for (const p of found.data.filter(
    (p) => p.attributes.name === PROFILE_NAME
  )) {
    const certs = p.relationships?.certificates?.data?.map((c) => c.id) ?? [];
    if (
      p.attributes.profileState === "ACTIVE" &&
      certs.includes(certId) &&
      hasEntitlements(p)
    )
      return p;
    // Expired, invalid, made for another certificate, or older than a capability: replace it.
    await asc("DELETE", `/v1/profiles/${p.id}`);
  }
  const made = await asc("POST", "/v1/profiles", {
    data: {
      type: "profiles",
      attributes: { name: PROFILE_NAME, profileType: "IOS_APP_STORE" },
      relationships: {
        bundleId: { data: { type: "bundleIds", id: bundle.id } },
        certificates: { data: [{ type: "certificates", id: certId }] },
      },
    },
  });
  summary(
    `Made the App Store profile "${PROFILE_NAME}" (first run, or the old one was replaced).`
  );
  return made.data;
}

async function setup() {
  mkdirSync("build", { recursive: true });
  const password = process.env.IOS_DIST_P12_PASSWORD;
  const p12 = join(TEMP, "ci-sign.p12");
  writeFileSync(p12, Buffer.from(process.env.IOS_DIST_P12, "base64"));

  const bundle = await bundleRecord();
  await ensureCapabilities(bundle);
  const certId = await certificateId(p12, password);
  const p = await profile(certId, bundle);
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
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Apple Distribution</string>
  <key>provisioningProfiles</key>
  <dict><key>${BUNDLE_ID}</key><string>${PROFILE_NAME}</string></dict>
  <key>teamID</key><string>${process.env.APPLE_TEAM_ID}</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
  <key>uploadSymbols</key><true/>
</dict>
</plist>
`
  );
  if (process.env.GITHUB_OUTPUT)
    writeFileSync(process.env.GITHUB_OUTPUT, `profile=${PROFILE_NAME}\n`, {
      flag: "a",
    });
  summary(
    `Signing with the team's Apple Distribution certificate and the profile "${PROFILE_NAME}".`
  );
}

function cleanup() {
  if (existsSync(KEYCHAIN)) {
    try {
      sh("security", ["delete-keychain", KEYCHAIN]);
    } catch {}
  }
}

const command = process.argv[2];
if (command === "setup") await setup();
else if (command === "capabilities")
  await ensureCapabilities(await bundleRecord());
else if (command === "cleanup") cleanup();
else {
  console.error("usage: ci-signing.mjs setup|capabilities|cleanup");
  process.exit(2);
}

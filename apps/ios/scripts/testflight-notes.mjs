// Turns a release-please changelog into TestFlight "What to Test" and writes
// it onto the build that ios.yml just uploaded. The marketing version stays
// 0.1.x (the ios-v tag). The build number is the Actions run number.

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ASC = "https://api.appstoreconnect.apple.com";
const BUNDLE_ID = "oneni.aidr.app";
const NOTE_LIMIT = 4000;

const SECTION = {
  feat: "Features",
  fix: "Bug Fixes",
  perf: "Performance",
};
const SKIPPED_TYPES = new Set([
  "chore",
  "ci",
  "docs",
  "test",
  "build",
  "style",
  "refactor",
]);

/** What to Test from recent commit subjects, when there is no release tag. */
export function notesFromSubjects(subjects, version) {
  const buckets = new Map();
  for (const raw of subjects) {
    const line = String(raw).trim();
    if (!line || line.startsWith("Merge ")) continue;
    const match = line.match(/^([a-z]+)(?:\([^)]+\))?!?:\s+(.+)$/i);
    if (!match) {
      pushNote(buckets, "Changes", line);
      continue;
    }
    const type = match[1].toLowerCase();
    if (SKIPPED_TYPES.has(type)) continue;
    pushNote(buckets, SECTION[type] || "Changes", match[2]);
  }
  const body = [];
  for (const [title, items] of buckets) {
    body.push(`### ${title}`, "", ...items.map((item) => `* ${item}`), "");
  }
  return formatReleaseNotes(body.join("\n"), version);
}

function pushNote(buckets, title, text) {
  const items = buckets.get(title) || [];
  items.push(text);
  buckets.set(title, items);
}

/** Marketing version from project.yml when the workflow does not pass one. */
export function marketingVersion(text) {
  const match = String(text).match(/MARKETING_VERSION:\s*(\d+\.\d+\.\d+)/);
  if (!match) throw new Error("MARKETING_VERSION is missing from project.yml");
  return match[1];
}

export function versionFromTag(tag) {
  const match = String(tag).match(/^ios-v(\d+\.\d+\.\d+)$/);
  if (!match)
    throw new Error(`release tag must look like ios-v0.1.1, got ${tag}`);
  return match[1];
}

/** Plain "What to Test" text. Drops commit links and the ios scope. */
export function formatReleaseNotes(body, version, limit = NOTE_LIMIT) {
  const sections = [];
  let current = null;
  for (const line of String(body || "")
    .replaceAll("\r\n", "\n")
    .split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("## ") || trimmed.startsWith(":robot:"))
      continue;
    const heading = trimmed.match(/^###\s+(.+)$/);
    if (heading) {
      const title =
        heading[1].replace(/^[^\p{L}\p{N}]+/u, "").trim() || "Changes";
      current = { title, items: [] };
      sections.push(current);
      continue;
    }
    if (!trimmed.startsWith("* ") && !trimmed.startsWith("- ")) continue;
    let text = trimmed.replace(/^[*-]\s+/, "");
    text = text.replace(/^\*\*[^*]+?\*\*:?\s*/, "");
    text = text.replace(/\s*\(\[[0-9a-f]{7,}\]\([^)]*\)\)\s*$/i, "");
    text = text.trim();
    if (!text) continue;
    text = text.charAt(0).toUpperCase() + text.slice(1);
    if (!current) {
      current = { title: "Changes", items: [] };
      sections.push(current);
    }
    current.items.push(text);
  }

  const header = `AI;DR ${version}`;
  const blocks = [header, ""];
  for (const section of sections) {
    if (section.items.length === 0) continue;
    blocks.push(section.title, ...section.items.map((item) => `- ${item}`), "");
  }
  let notes = `${blocks.join("\n").trim()}\n`;
  if (notes.trim() === header) notes = `${header}\n`;
  if (notes.length <= limit) return notes.trimEnd();
  const cut = notes.lastIndexOf("\n", limit);
  return (
    cut > header.length ? notes.slice(0, cut) : notes.slice(0, limit)
  ).trimEnd();
}

export function signAppStoreJwt(
  pem,
  { keyId, issuer, now = Math.floor(Date.now() / 1000) }
) {
  const header = Buffer.from(
    JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" })
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iss: issuer,
      iat: now,
      exp: now + 19 * 60,
      aud: "appstoreconnect-v1",
    })
  ).toString("base64url");
  const data = `${header}.${payload}`;
  const signature = crypto.sign("sha256", Buffer.from(data), {
    key: crypto.createPrivateKey(pem),
    dsaEncoding: "ieee-p1363",
  });
  return `${data}.${signature.toString("base64url")}`;
}

async function asc(token, method, path, body) {
  const response = await fetch(`${ASC}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!response.ok) {
    const detail =
      json?.errors
        ?.map((error) => error.detail || error.title)
        .filter(Boolean)
        .join("; ") || text.slice(0, 300);
    const error = new Error(
      redact(`${method} ${path} -> ${response.status} ${detail}`)
    );
    error.status = response.status;
    throw error;
  }
  return json;
}

function releaseBody(tag) {
  const raw = execFileSync("gh", ["release", "view", tag, "--json", "body"], {
    encoding: "utf8",
  });
  return JSON.parse(raw).body || "";
}

async function findBuild(token, appId, buildNumber) {
  const query = new URLSearchParams({
    "filter[app]": appId,
    "filter[version]": String(buildNumber),
    sort: "-uploadedDate",
    limit: "1",
  });
  const json = await asc(token, "GET", `/v1/builds?${query}`);
  return json.data?.[0] ?? null;
}

const FEEDBACK_EMAIL = "me@duyet.net";
const MARKETING_URL = "https://aidr.today";
const PRIVACY_URL = "https://aidr.today/privacy";
const BETA_DESCRIPTION =
  "AI;DR for iPhone. Today is the ranked list from aidr.today. Open a story and swipe for the next one. English and Vietnamese are separate editions.";
const REVIEW_NOTES =
  "No account. The app reads the public aidr.today edition. Pull to refresh on Today. Switch language in Settings.";

export function reviewReady(phone) {
  return (
    typeof phone === "string" && phone.startsWith("+") && phone.length >= 8
  );
}

function redact(text) {
  return String(text).replace(/\+[0-9][0-9\s()-]{6,}/g, "+[redacted]");
}

async function ensureGroup(token, appId, name, internal) {
  const listed = await asc(
    token,
    "GET",
    `/v1/apps/${appId}/betaGroups?limit=50`
  );
  const found = (listed.data || []).find(
    (row) => row.attributes?.name === name
  );
  if (found) return found.id;
  const created = await asc(token, "POST", "/v1/betaGroups", {
    data: {
      type: "betaGroups",
      attributes: { name, isInternalGroup: internal },
      relationships: { app: { data: { type: "apps", id: appId } } },
    },
  });
  return created.data.id;
}

async function addBuild(token, groupId, buildId) {
  try {
    await asc(token, "POST", `/v1/betaGroups/${groupId}/relationships/builds`, {
      data: [{ type: "builds", id: buildId }],
    });
  } catch (error) {
    if (error.status !== 409) throw error;
  }
}

async function fillTestInfo(token, appId) {
  const locales = await asc(
    token,
    "GET",
    `/v1/apps/${appId}/betaAppLocalizations`
  );
  const english = (locales.data || []).find(
    (row) => row.attributes?.locale === "en-US"
  );
  const attributes = {
    feedbackEmail: FEEDBACK_EMAIL,
    description: BETA_DESCRIPTION,
    marketingUrl: MARKETING_URL,
    privacyPolicyUrl: PRIVACY_URL,
  };
  if (english) {
    await asc(token, "PATCH", `/v1/betaAppLocalizations/${english.id}`, {
      data: { type: "betaAppLocalizations", id: english.id, attributes },
    });
    return;
  }
  await asc(token, "POST", "/v1/betaAppLocalizations", {
    data: {
      type: "betaAppLocalizations",
      attributes: { locale: "en-US", ...attributes },
      relationships: { app: { data: { type: "apps", id: appId } } },
    },
  });
}

function reviewAttributes(phone) {
  return {
    contactFirstName: process.env.ASC_CONTACT_FIRST || "Duyet",
    contactLastName: process.env.ASC_CONTACT_LAST || "Le",
    contactEmail: process.env.ASC_CONTACT_EMAIL || FEEDBACK_EMAIL,
    contactPhone: phone,
    demoAccountRequired: false,
    notes: REVIEW_NOTES,
  };
}

async function fillReviewContact(token, appId, phone) {
  const attributes = reviewAttributes(phone);
  let id = null;
  try {
    const detail = await asc(
      token,
      "GET",
      `/v1/apps/${appId}/betaAppReviewDetail`
    );
    id = detail.data?.id || null;
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  if (id) {
    await asc(token, "PATCH", `/v1/betaAppReviewDetails/${id}`, {
      data: { type: "betaAppReviewDetails", id, attributes },
    });
    return;
  }
  await asc(token, "POST", "/v1/betaAppReviewDetails", {
    data: {
      type: "betaAppReviewDetails",
      attributes,
      relationships: { app: { data: { type: "apps", id: appId } } },
    },
  });
}

async function submitExternalReview(token, buildId) {
  try {
    await asc(token, "POST", "/v1/betaAppReviewSubmissions", {
      data: {
        type: "betaAppReviewSubmissions",
        relationships: { build: { data: { type: "builds", id: buildId } } },
      },
    });
  } catch (error) {
    if (error.status !== 409) throw error;
  }
}

async function setWhatsNew(token, buildId, notes) {
  const existing = await asc(
    token,
    "GET",
    `/v1/builds/${buildId}/betaBuildLocalizations`
  );
  const english = (existing.data || []).find(
    (row) => row.attributes?.locale === "en-US"
  );
  if (english) {
    await asc(token, "PATCH", `/v1/betaBuildLocalizations/${english.id}`, {
      data: {
        type: "betaBuildLocalizations",
        id: english.id,
        attributes: { whatsNew: notes },
      },
    });
    return;
  }
  await asc(token, "POST", "/v1/betaBuildLocalizations", {
    data: {
      type: "betaBuildLocalizations",
      attributes: { locale: "en-US", whatsNew: notes },
      relationships: { build: { data: { type: "builds", id: buildId } } },
    },
  });
}

async function main() {
  const tag = process.env.RELEASE_TAG || "";
  const buildNumber = process.env.BUILD_NUMBER || "";
  const version = tag ? versionFromTag(tag) : marketingVersionForRun();
  if (!/^\d+$/.test(buildNumber))
    throw new Error(`BUILD_NUMBER must be digits, got ${buildNumber}`);
  const keyId = process.env.ASC_KEY_ID || "";
  const issuer = process.env.ASC_ISSUER_ID || "";
  const keyPath = process.env.ASC_KEY_PATH || "";
  if (!keyId || !issuer || !keyPath)
    throw new Error("ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_PATH are required");

  const notes = tag
    ? formatReleaseNotes(releaseBody(tag), version)
    : notesFromSubjects(gitSubjects(), version);
  console.log(`What to Test for ${tag} build ${buildNumber}:\n${notes}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `\n### What to Test\n\n\`\`\`\n${notes}\n\`\`\`\n`
    );
  }

  const token = signAppStoreJwt(readFileSync(keyPath, "utf8"), {
    keyId,
    issuer,
  });
  const apps = await asc(
    token,
    "GET",
    `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE_ID)}&limit=1`
  );
  const appId = apps.data?.[0]?.id;
  if (!appId) throw new Error(`No App Store Connect app for ${BUNDLE_ID}`);

  const deadline = Date.now() + 20 * 60 * 1000;
  let build = null;
  while (Date.now() < deadline) {
    try {
      build = await findBuild(token, appId, buildNumber);
    } catch (error) {
      if (error.status !== 404) throw error;
    }
    if (build) break;
    console.log(
      `Waiting for build ${buildNumber} to appear in App Store Connect`
    );
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
  if (!build)
    throw new Error(`Build ${buildNumber} did not appear within 20 minutes`);
  while (
    build.attributes?.processingState !== "VALID" &&
    Date.now() < deadline
  ) {
    console.log(
      `Build ${buildNumber} is ${build.attributes?.processingState || "processing"}`
    );
    await new Promise((resolve) => setTimeout(resolve, 30_000));
    build = (await findBuild(token, appId, buildNumber)) || build;
  }
  if (build.attributes?.processingState !== "VALID") {
    throw new Error(`Build ${buildNumber} did not finish processing`);
  }

  await setWhatsNew(token, build.id, notes);
  await fillTestInfo(token, appId);
  const internal = await ensureGroup(token, appId, "Internal", true);
  const external = await ensureGroup(token, appId, "External", false);
  await addBuild(token, internal, build.id);
  await addBuild(token, external, build.id);
  console.log(`Build ${buildNumber} is in Internal and External`);

  const phone = process.env.ASC_CONTACT_PHONE || "";
  if (!reviewReady(phone)) {
    console.log(
      "External review not submitted. Set ASC_CONTACT_PHONE (+country) to file the TestFlight form."
    );
    return;
  }
  await fillReviewContact(token, appId, phone);
  await submitExternalReview(token, build.id);
  console.log(`Submitted build ${buildNumber} for external TestFlight review`);
}

function marketingVersionForRun() {
  if (process.env.MARKETING_VERSION) return process.env.MARKETING_VERSION;
  return marketingVersion(readFileSync("project.yml", "utf8"));
}

function gitSubjects() {
  try {
    return execFileSync("git", ["log", "-8", "--pretty=%s"], {
      encoding: "utf8",
    }).split("\n");
  } catch {
    return [];
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(redact(error.message || error));
    process.exit(1);
  });
}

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
      `${method} ${path} -> ${response.status} ${detail}`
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
  const version = versionFromTag(tag);
  if (!/^\d+$/.test(buildNumber))
    throw new Error(`BUILD_NUMBER must be digits, got ${buildNumber}`);
  const keyId = process.env.ASC_KEY_ID || "";
  const issuer = process.env.ASC_ISSUER_ID || "";
  const keyPath = process.env.ASC_KEY_PATH || "";
  if (!keyId || !issuer || !keyPath)
    throw new Error("ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_PATH are required");

  const notes = formatReleaseNotes(releaseBody(tag), version);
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

  await setWhatsNew(token, build.id, notes);
  console.log(`Set What to Test on build ${buildNumber} (${build.id})`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

// After an upload, ask App Store Connect whether that build number exists.
// A missing or rejected build is a follow-up. PROCESSING and VALID are not.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { signAppStoreJwt } from "./testflight-notes.mjs";

const ASC = "https://api.appstoreconnect.apple.com";
const APP_ID = "6840882766";
const REPO = "duyet/aidr";
const BAD = new Set(["FAILED", "INVALID"]);

/** Apple creates the build record after the upload returns. Keep asking. */
export async function waitForBuild(lookup, pauses = 12, pause = () => {}) {
  let status = { found: false, processingState: "" };
  for (let attempt = 0; attempt < pauses; attempt++) {
    status = await lookup();
    if (!followUpNeeded(status)) return status;
    if (status.found && BAD.has(status.processingState)) return status;
    if (attempt < pauses - 1) await pause();
  }
  return status;
}

export function followUpNeeded({ found, processingState }) {
  if (!found) {
    return "Actions finished the upload step, and App Store Connect has no build with this number.";
  }
  if (BAD.has(processingState)) {
    return `Apple marked the build ${processingState}.`;
  }
  return null;
}

export function ticket({ runUrl, tag, build, reason, logExcerpt }) {
  const label = tag || "manual";
  const title = `[testflight-upload ${build}] ${label} did not land`.slice(
    0,
    240
  );
  const lines = [
    "An agent should pick this up and get the build onto TestFlight.",
    "",
    `**Run:** ${runUrl}`,
    `**Tag:** ${label}`,
    `**Build:** ${build}`,
    "",
    "## What happened",
    "",
    reason,
    "",
    "## What to do",
    "",
    "1. Read the run log. Do not copy secrets out of it.",
    "2. If the archive succeeded and the upload timed out, re-dispatch `gh workflow run ios.yml --ref <tag> -f upload_only=true`.",
    "3. If the log shows a compile or signing error, fix it on master and cut the next ios release.",
    "4. Confirm the build exists in App Store Connect and its processing state is PROCESSING or VALID.",
    "5. Close this issue when that build is there.",
  ];
  if (logExcerpt) {
    lines.push("", "## Log", "", "```", logExcerpt.slice(0, 2000), "```");
  }
  return { title, body: lines.join("\n"), key: String(build) };
}

export function logExcerpt(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /ITMS-|Upload failed|timed out|-19235|error:/.test(line))
    .slice(0, 8)
    .join("\n");
}

async function asc(token, path) {
  const response = await fetch(`${ASC}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${path} -> ${response.status} ${text.slice(0, 180)}`);
  }
  return text ? JSON.parse(text) : null;
}

function existingIssue(build) {
  const raw = execFileSync(
    "gh",
    [
      "issue",
      "list",
      "--repo",
      REPO,
      "--state",
      "open",
      "--limit",
      "20",
      "--search",
      `[testflight-upload ${build}] in:title`,
      "--json",
      "number,title",
    ],
    { encoding: "utf8" }
  );
  return JSON.parse(raw)[0] || null;
}

function comment(number, body) {
  const file = join(tmpdir(), `tf-follow-${number}.md`);
  writeFileSync(file, body);
  execFileSync(
    "gh",
    ["issue", "comment", String(number), "--repo", REPO, "--body-file", file],
    { stdio: "inherit" }
  );
}

function create(item) {
  const file = join(tmpdir(), `tf-follow-${item.key}.md`);
  writeFileSync(file, item.body);
  const url = execFileSync(
    "gh",
    [
      "issue",
      "create",
      "--repo",
      REPO,
      "--title",
      item.title,
      "--body-file",
      file,
    ],
    { encoding: "utf8" }
  ).trim();
  console.log(url);
}

async function lookup(build) {
  const keyId = process.env.ASC_KEY_ID || "";
  const issuer = process.env.ASC_ISSUER_ID || "";
  const keyPath = process.env.ASC_KEY_PATH || "";
  if (!keyId || !issuer || !keyPath) {
    throw new Error("ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_PATH are required");
  }
  const token = signAppStoreJwt(readFileSync(keyPath, "utf8"), {
    keyId,
    issuer,
  });
  const listed = await asc(
    token,
    `/v1/builds?filter[app]=${APP_ID}&filter[version]=${encodeURIComponent(build)}&limit=5&fields[builds]=version,processingState,uploadedDate`
  );
  const row = (listed?.data || []).find(
    (item) => item.attributes?.version === String(build)
  );
  return {
    found: Boolean(row),
    processingState: row?.attributes?.processingState || "",
  };
}

async function confirm() {
  const build = process.env.BUILD_NUMBER || "";
  if (!build) throw new Error("BUILD_NUMBER is required");
  const status = await waitForBuild(() => lookup(build), 12, () =>
    new Promise((resolve) => setTimeout(resolve, 15_000))
  );
  const reason = followUpNeeded(status);
  if (!reason) {
    console.log(`build ${build} is ${status.processingState || "present"}`);
    return;
  }
  console.error(reason);
  process.exitCode = 2;
}

function followUp() {
  const build = process.env.BUILD_NUMBER || "unknown";
  const item = ticket({
    runUrl: process.env.RUN_URL || "",
    tag: process.env.RELEASE_TAG || "",
    build,
    reason:
      process.env.FAILURE_REASON ||
      "The TestFlight job failed before a build was confirmed.",
    logExcerpt: logExcerpt(process.env.LOG_EXCERPT || ""),
  });
  const open = existingIssue(build);
  if (open) {
    comment(
      open.number,
      `${item.body}\n\nAnother run hit the same build number.`
    );
    console.log(`commented on #${open.number}`);
    return;
  }
  create(item);
}

const command = process.argv[2];
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const run = command === "follow-up" ? followUp : confirm;
  Promise.resolve(run()).catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

// Pulls TestFlight crash feedback and opens one GitHub issue per crash.
// Apple can also send a webhook. This job is the pull. The same crash
// frame does not open a second issue.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { signAppStoreJwt } from "./testflight-notes.mjs";

const ASC = "https://api.appstoreconnect.apple.com";
const APP_ID = "6840882766";
const REPO = "duyet/aidr";

export function redact(text) {
  return String(text)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\+[0-9][0-9\s()-]{6,}/g, "+[redacted]");
}

/** Lines that name our binary. Tester addresses never qualify as a frame. */
export function appFrames(log) {
  return String(log || "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /\bAIDR(Kit)?\b/.test(line) && !line.includes("@"))
    .slice(0, 12);
}

export function crashKey(frames, id) {
  if (!frames.length) return id;
  const stable = frames[0]
    .replace(/0x[0-9a-f]+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return createHash("sha256").update(stable).digest("hex").slice(0, 12);
}

export function ticket(submission, log) {
  const id = String(submission.id);
  const attr = submission.attributes || {};
  const frames = appFrames(log);
  const key = crashKey(frames, id);
  const where = [attr.deviceModel, attr.osVersion].filter(Boolean).join(", ");
  const headline = frames[0]
    ? frames[0].replace(/\s+/g, " ").trim().slice(0, 80)
    : `TestFlight crash${where ? ` on ${where}` : ""}`;
  const comment = redact(attr.comment || "").slice(0, 500);
  const lines = [
    `**Submission:** ${id}`,
    `**When:** ${attr.createdDate || "unknown"}`,
    where ? `**Device:** ${where}` : "",
    "",
    "## What happens",
    "",
    comment || "A tester sent a crash with no note.",
    "",
    "## Evidence",
    "",
    frames.length
      ? `\`\`\`\n${frames.join("\n")}\n\`\`\``
      : "The log had no AIDR frame.",
  ];
  return {
    key,
    submissionId: id,
    title: `[testflight-crash ${key}] ${headline}`.slice(0, 240),
    body: redact(lines.filter((line) => line !== undefined).join("\n")),
  };
}

export function unseen(existingTitles, tickets) {
  return tickets.filter(
    (item) =>
      !existingTitles.some((title) =>
        title.includes(`[testflight-crash ${item.key}]`)
      )
  );
}

async function asc(token, path) {
  const response = await fetch(`${ASC}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  const text = await response.text();
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(
      redact(`${path} -> ${response.status} ${text.slice(0, 180)}`)
    );
  }
  return text ? JSON.parse(text) : null;
}

function logText(json) {
  if (!json) return "";
  const attr = json.data?.attributes || {};
  for (const key of ["logText", "crashLog", "contents"]) {
    if (typeof attr[key] === "string") return attr[key];
  }
  return "";
}

function existingTitles() {
  const raw = execFileSync(
    "gh",
    [
      "issue",
      "list",
      "--repo",
      REPO,
      "--state",
      "all",
      "--limit",
      "100",
      "--search",
      "testflight-crash in:title",
      "--json",
      "title",
    ],
    { encoding: "utf8" }
  );
  return JSON.parse(raw).map((row) => row.title);
}

function fileIssue(item) {
  const bodyFile = join(tmpdir(), `crash-${item.submissionId}.md`);
  writeFileSync(bodyFile, item.body);
  return execFileSync(
    "gh",
    [
      "issue",
      "create",
      "--repo",
      REPO,
      "--title",
      item.title,
      "--body-file",
      bodyFile,
    ],
    { encoding: "utf8" }
  ).trim();
}

async function main() {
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
    `/v1/apps/${APP_ID}/betaFeedbackCrashSubmissions?limit=50&sort=-createdDate&fields[betaFeedbackCrashSubmissions]=createdDate,comment,deviceModel,osVersion`
  );
  const submissions = listed?.data || [];
  if (!submissions.length) {
    console.log("no TestFlight crash submissions");
    return;
  }
  const tickets = [];
  for (const submission of submissions) {
    const log = logText(
      await asc(
        token,
        `/v1/betaFeedbackCrashSubmissions/${submission.id}/crashLog`
      )
    );
    tickets.push(ticket(submission, log));
  }
  const fresh = unseen(existingTitles(), tickets);
  if (!fresh.length) {
    console.log("every crash already has a ticket");
    return;
  }
  for (const item of fresh) {
    if (process.env.DRY_RUN === "1") {
      console.log(`would file ${item.title}`);
      continue;
    }
    console.log(fileIssue(item));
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

// Turns TestFlight crash feedback into one ticket per crash frame. The
// issue-loop intake (.agents/skills/aidr-issue-loop) files them, so the
// same frame does not open a second issue.

import { createHash } from "node:crypto";

const ASC = "https://api.appstoreconnect.apple.com";
export const APP_ID = "6840882766";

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

export async function asc(token, path) {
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

/** The newest crash submissions as tickets, one per submission. */
export async function crashTickets(token) {
  const listed = await asc(
    token,
    `/v1/apps/${APP_ID}/betaFeedbackCrashSubmissions?limit=50&sort=-createdDate&fields[betaFeedbackCrashSubmissions]=createdDate,comment,deviceModel,osVersion`
  );
  const tickets = [];
  for (const submission of listed?.data || []) {
    const log = logText(
      await asc(
        token,
        `/v1/betaFeedbackCrashSubmissions/${submission.id}/crashLog`
      )
    );
    tickets.push(ticket(submission, log));
  }
  return tickets;
}

// After TestFlight, wait 30 minutes. No tester feedback in that window submits
// the build for App Store review. Feedback, or a version already with Apple,
// holds it. The workflow runs this every 15 minutes, so a quiet build is
// submitted between 30 and 45 minutes after the TestFlight run finishes.
//
// A manual run with REPLACE_WAITING=true may also withdraw a version that is
// still WAITING_FOR_REVIEW, submitted under 24 hours ago, and submit the newer
// quiet build in its place. The schedule never does.
//
//   node scripts/testflight-review-gate.mjs

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { ascClient, signAppStoreJwt } from "./asc-client.mjs";
import { Blocked, submitForReview } from "./asc-submit.mjs";

const APP_ID = "6840882766";
export const QUIET_MS = 30 * 60 * 1000;
export const REPLACE_WINDOW_MS = 24 * 60 * 60 * 1000;

// Same set asc-submit.mjs edits. A version Apple already has is never replaced.
const EDITABLE = new Set([
  "PREPARE_FOR_SUBMISSION",
  "DEVELOPER_REJECTED",
  "REJECTED",
  "METADATA_REJECTED",
  "INVALID_BINARY",
]);
const IN_FLIGHT = new Set(["WAITING_FOR_REVIEW", "IN_REVIEW"]);

/**
 * Newest build first. Testers have it only when processing is VALID and the
 * internal state is IN_BETA_TESTING. A newer build still processing waits.
 */
export function pickCandidate(builds) {
  const newest = builds[0];
  if (!newest) return { wait: "no TestFlight build yet" };
  if (newest.processing !== "VALID" || newest.internal !== "IN_BETA_TESTING") {
    return {
      wait: `newest build ${newest.version || "?"} (${newest.build}) is ${newest.processing}, internal ${newest.internal || "unset"}`,
    };
  }
  return { build: newest };
}

/** Completion time of the successful TestFlight dispatch for this version. */
export function doneAtFromRuns(runs, version) {
  const tag = `ios-v${version}`;
  const run = (runs || []).find(
    (row) =>
      row.conclusion === "success" &&
      (row.headBranch === tag || String(row.displayTitle || "").includes(tag))
  );
  return run?.updatedAt || null;
}

/** Notes and crashes created once testers had the build. The text is never read. */
export function countFeedbackSince(times, doneAt) {
  const start = new Date(doneAt).getTime();
  if (Number.isNaN(start)) return 0;
  return (times || []).filter((time) => new Date(time).getTime() >= start)
    .length;
}

export function reviewGateDecision({
  now,
  doneAt,
  quietMs = QUIET_MS,
  feedbackCount = 0,
  inFlight = false,
  editable = false,
  alreadySent = false,
  replace = null,
}) {
  if (!doneAt) return { action: "wait", reason: "TestFlight has not finished" };
  const ready = new Date(doneAt).getTime();
  if (Number.isNaN(ready))
    return { action: "wait", reason: "TestFlight time is missing" };
  const left = ready + quietMs - now.getTime();
  if (left > 0) {
    return {
      action: "wait",
      reason: `quiet period has ${Math.ceil(left / 60_000)}m left`,
    };
  }
  if (alreadySent) {
    return {
      action: "skip",
      reason: "this build is already in review or on the store",
    };
  }
  if (feedbackCount > 0) {
    return {
      action: "hold",
      reason: "tester feedback arrived after TestFlight finished",
    };
  }
  if (inFlight) {
    if (replace?.ok)
      return {
        action: "replace",
        reason: `withdraw the waiting submission and submit the newer build: ${replace.reason}`,
      };
    return {
      action: "wait",
      reason: replace
        ? `another version is already in review; not replacing it: ${replace.reason}`
        : "another version is already in review",
    };
  }
  if (!editable) {
    return {
      action: "prepare",
      reason: "no editable App Store version for this build yet",
    };
  }
  return {
    action: "submit",
    reason: "no tester feedback for 30 minutes after TestFlight",
  };
}

/**
 * May the version with Apple be withdrawn for a newer build? Only a manual run
 * with replace_waiting on, only WAITING_FOR_REVIEW, only under 24 hours after it
 * was submitted. Never IN_REVIEW or any later state, and never from the schedule.
 */
export function canReplace({
  enabled,
  event,
  now,
  inFlight,
  submittedAt,
  windowMs = REPLACE_WINDOW_MS,
}) {
  if (!enabled) return { ok: false, reason: "replace_waiting is off" };
  if (event !== "workflow_dispatch")
    return { ok: false, reason: "only a manual run may withdraw a submission" };
  if (inFlight.length !== 1)
    return {
      ok: false,
      reason: `expected one version with Apple, found ${inFlight.length}`,
    };
  const state = inFlight[0];
  if (state !== "WAITING_FOR_REVIEW")
    return { ok: false, reason: `the version is ${state}, not waiting` };
  const sent = new Date(submittedAt).getTime();
  if (!submittedAt || Number.isNaN(sent))
    return { ok: false, reason: "the submission time is unknown" };
  const age = now.getTime() - sent;
  if (age < 0) return { ok: false, reason: "the submission time is in the future" };
  if (age >= windowMs)
    return {
      ok: false,
      reason: `submitted ${Math.floor(age / 3_600_000)}h ago, over the 24h limit`,
    };
  return { ok: true, reason: `waiting, submitted ${Math.floor(age / 60_000)}m ago` };
}

/** One line for the log: version, App Store state, submitted time in UTC. No contact details. */
export function describeInFlight(versionString, state, submittedAt) {
  const time = submittedAt ? new Date(submittedAt).toISOString() : "unknown";
  return `with Apple: version ${versionString}, state ${state}, submitted ${time} (UTC)`;
}

/**
 * Withdraws one review submission (PATCH canceled: true), then waits until it
 * is no longer CANCELING. Throws when it does not settle in time.
 */
export async function withdrawSubmission(
  asc,
  id,
  { sleep = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 30, log = console.log } = {}
) {
  await asc("PATCH", `/v1/reviewSubmissions/${id}`, {
    data: { type: "reviewSubmissions", id, attributes: { canceled: true } },
  });
  for (let i = 0; i < tries; i += 1) {
    const state = (await asc("GET", `/v1/reviewSubmissions/${id}`)).data
      ?.attributes?.state;
    if (state !== "CANCELING" && state !== "WAITING_FOR_REVIEW") {
      log(`withdrawn: review submission ${id} is now ${state}`);
      return state;
    }
    await sleep(10_000);
  }
  throw new Error(`review submission ${id} did not finish withdrawing`);
}

function included(list, row, name) {
  const rel = row.relationships?.[name]?.data;
  if (!rel) return null;
  return (
    (list.included || []).find(
      (item) => item.type === rel.type && item.id === rel.id
    ) || null
  );
}

export function readBuilds(list) {
  return (list.data || []).map((row) => {
    const beta = included(list, row, "buildBetaDetail");
    const pre = included(list, row, "preReleaseVersion");
    return {
      id: row.id,
      build: row.attributes.version,
      version: pre?.attributes?.version || null,
      processing: row.attributes.processingState,
      internal: beta?.attributes?.internalBuildState || null,
      uploaded: row.attributes.uploadedDate,
    };
  });
}

function versionState(version) {
  return version.attributes.appVersionState || version.attributes.appStoreState;
}

function keyPem() {
  if (process.env.ASC_KEY_P8) return process.env.ASC_KEY_P8;
  const file = process.env.ASC_KEY_PATH || process.env.ASC_KEY_P8_PATH;
  if (file) return readFileSync(file, "utf8");
  throw new Error(
    "set ASC_KEY_P8, or ASC_KEY_PATH / ASC_KEY_P8_PATH to the .p8 file"
  );
}

function runsFromGitHub() {
  if (!process.env.GH_TOKEN && !process.env.GITHUB_TOKEN) return null;
  try {
    const out = execFileSync(
      "gh",
      [
        "run",
        "list",
        "--workflow",
        "ios.yml",
        "--event",
        "workflow_dispatch",
        "--limit",
        "15",
        "--json",
        "conclusion,headBranch,updatedAt,displayTitle",
      ],
      { encoding: "utf8" }
    );
    return JSON.parse(out);
  } catch {
    return null;
  }
}

function applyListing() {
  const script = join(
    dirname(fileURLToPath(import.meta.url)),
    "asc-listing.mjs"
  );
  execFileSync(process.execPath, [script, "--apply"], { stdio: "inherit" });
}

function finish(action, reason) {
  const line = `${action}: ${reason}`;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `action=${action}\nreason=${reason}\n`
    );
}

async function main() {
  const keyId = process.env.ASC_KEY_ID;
  const issuer = process.env.ASC_ISSUER_ID;
  if (!keyId || !issuer)
    throw new Error("ASC_KEY_ID and ASC_ISSUER_ID are required");
  const asc = ascClient(() => signAppStoreJwt(keyPem(), { keyId, issuer }));
  const list = await asc(
    "GET",
    `/v1/builds?filter[app]=${APP_ID}&sort=-uploadedDate&limit=6&include=buildBetaDetail,preReleaseVersion`
  );
  const picked = pickCandidate(readBuilds(list));
  if (picked.wait) return finish("wait", picked.wait);
  const build = picked.build;
  const runs = runsFromGitHub();
  const doneAt =
    (runs && doneAtFromRuns(runs, build.version)) || build.uploaded;
  const times = [];
  for (const path of [
    "betaFeedbackScreenshotSubmissions",
    "betaFeedbackCrashSubmissions",
  ]) {
    const page = await asc(
      "GET",
      `/v1/apps/${APP_ID}/${path}?limit=50&sort=-createdDate&fields[${path}]=createdDate`
    );
    for (const row of page.data || []) times.push(row.attributes.createdDate);
  }
  const versions =
    (
      await asc(
        "GET",
        `/v1/apps/${APP_ID}/appStoreVersions?filter[platform]=IOS&limit=20`
      )
    ).data || [];
  let inFlight = false;
  let editable = false;
  let alreadySent = false;
  const flight = [];
  for (const version of versions) {
    const state = versionState(version);
    if (IN_FLIGHT.has(state)) {
      inFlight = true;
      flight.push({ version, state });
    }
    if (
      EDITABLE.has(state) &&
      version.attributes.versionString === build.version
    )
      editable = true;
    const attached = (
      await asc("GET", `/v1/appStoreVersions/${version.id}/build`)
    ).data;
    if (attached?.id === build.id && !EDITABLE.has(state)) alreadySent = true;
  }
  const now = new Date();
  let replace = null;
  let waiting = null;
  if (inFlight) {
    // Which submission holds it, and when it went to Apple.
    const subs =
      (
        await asc(
          "GET",
          `/v1/reviewSubmissions?filter[app]=${APP_ID}&filter[platform]=IOS&filter[state]=WAITING_FOR_REVIEW,IN_REVIEW&limit=10`
        )
      ).data || [];
    if (subs.length === 1) {
      const items =
        (await asc("GET", `/v1/reviewSubmissions/${subs[0].id}/items?limit=20`))
          .data || [];
      // Withdrawing also pulls every other item in it, so it must hold this version alone.
      if (items.length === 1) waiting = subs[0];
    }
    const sent = waiting?.attributes?.submittedDate || subs[0]?.attributes?.submittedDate;
    for (const f of flight)
      console.log(
        describeInFlight(f.version.attributes.versionString, f.state, sent)
      );
    replace = canReplace({
      enabled: process.env.REPLACE_WAITING === "true",
      event: process.env.GITHUB_EVENT_NAME,
      now,
      inFlight: flight.map((f) => f.state),
      submittedAt: waiting ? sent : null,
    });
  }
  const decision = reviewGateDecision({
    replace,
    now,
    doneAt,
    feedbackCount: countFeedbackSince(times, doneAt),
    inFlight,
    editable,
    alreadySent,
  });
  console.log(
    `build ${build.version} (${build.build}) done ${doneAt || "unknown"}, feedback since then: ${countFeedbackSince(times, doneAt)}`
  );
  const newest = times.reduce(
    (a, b) => (!a || new Date(b) > new Date(a) ? b : a),
    ""
  );
  console.log(`newest feedback of any build: ${newest || "none"}`);
  if (decision.action === "replace") {
    await withdrawSubmission(asc, waiting.id);
    // From here a failure must be loud: the old submission is already gone.
    try {
      applyListing();
      await submitForReview(asc, {
        appId: APP_ID,
        versionString: build.version,
      });
    } catch (error) {
      throw new Error(
        `withdrew review submission ${waiting.id} but the new submission failed: ${error.message || error}`
      );
    }
    return finish("replace", decision.reason);
  }
  if (decision.action === "prepare") applyListing();
  if (decision.action === "prepare" || decision.action === "submit") {
    try {
      await submitForReview(asc, {
        appId: APP_ID,
        versionString: build.version,
      });
    } catch (error) {
      if (!(error instanceof Blocked)) throw error;
      return finish("wait", error.message);
    }
  }
  finish(decision.action, decision.reason);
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

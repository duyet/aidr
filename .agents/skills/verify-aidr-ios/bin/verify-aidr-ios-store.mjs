#!/usr/bin/env node
/**
 * App Store Connect and demo account checks for verify-aidr-ios, which calls
 * this as `appstore`, `feedback`, or `demo-signin`.
 *
 * `appstore` and `feedback` only send GET. `demo-signin` signs in once as the
 * App Review demo user, which creates a session on the live Clerk instance.
 * No command prints a key, a name, a password, or a tester's words.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(SKILL_DIR, "../../..");
const IOS_SCRIPTS = join(ROOT, "apps/ios/scripts");
const { ascClient, fetchWithTimeout, signAppStoreJwt } = await import(
  join(IOS_SCRIPTS, "asc-client.mjs")
);
const { APP_ID, redact } = await import(
  join(IOS_SCRIPTS, "testflight-crashes.mjs")
);

const RUN_ID = new Date()
  .toISOString()
  .replace(/[-:]/g, "")
  .replace(/\.\d+Z$/, "Z");
const OUT = join(
  process.env.VERIFY_IOS_EVIDENCE || join(SKILL_DIR, "evidence"),
  `store-${RUN_ID}`
);
const FAPI = "https://aidr.today/__clerk";
const BAPI = "https://api.clerk.com/v1";
const REJECTED = /REJECTED|INVALID_BINARY/;

/** `.env.local` here or in the main checkout. Its values win over the shell's. */
function loadEnv() {
  let main = ROOT;
  try {
    const list = execFileSync(
      "git",
      ["-C", ROOT, "worktree", "list", "--porcelain"],
      {
        encoding: "utf8",
      }
    );
    main = /^worktree (.+)$/m.exec(list)?.[1] || ROOT;
  } catch {
    // not a git checkout
  }
  const file = [
    process.env.VERIFY_AIDR_ENV_FILE,
    join(ROOT, ".env.local"),
    join(main, ".env.local"),
  ]
    .filter(Boolean)
    .find((p) => existsSync(p));
  const env = { ...process.env };
  if (!file) return env;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^(?:export )?([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return env;
}

function need(env, ...names) {
  const missing = names.filter((n) => !env[n]);
  if (missing.length)
    throw new Error(
      `missing ${missing.join(", ")} in the environment or .env.local`
    );
}

function appStore(env) {
  need(env, "ASC_KEY_ID", "ASC_ISSUER_ID");
  const keyPath = env.ASC_KEY_PATH || env.ASC_KEY_P8_PATH;
  if (!(env.ASC_KEY_P8 || keyPath))
    throw new Error("set ASC_KEY_P8 or ASC_KEY_PATH");
  const pem =
    env.ASC_KEY_P8 || readFileSync(keyPath.replace(/^~/, homedir()), "utf8");
  return ascClient(
    signAppStoreJwt(pem, { keyId: env.ASC_KEY_ID, issuer: env.ASC_ISSUER_ID })
  );
}

function related(json, row, name) {
  const id = row.relationships?.[name]?.data?.id;
  return (json.included || []).find((x) => x.id === id)?.attributes;
}

function report(name, out) {
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, `${name}.json`);
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify({ ...out, evidence: file }, null, 2)}\n`
  );
  if (!out.ok) process.exitCode = 1;
}

async function reviewDetail(asc, versionId) {
  const detail = await asc(
    "GET",
    `/v1/appStoreVersions/${versionId}/appStoreReviewDetail`,
    undefined,
    {
      nullOn404: true,
    }
  );
  return detail?.data?.attributes || {};
}

async function appstore(env) {
  const asc = appStore(env);
  const versions = await asc(
    "GET",
    `/v1/apps/${APP_ID}/appStoreVersions?limit=3&include=build`
  );
  const submissions = await asc(
    "GET",
    `/v1/reviewSubmissions?filter[app]=${APP_ID}&limit=5`
  );
  const builds = await asc(
    "GET",
    `/v1/builds?filter[app]=${APP_ID}&sort=-uploadedDate&limit=5&include=preReleaseVersion,buildBetaDetail`
  );
  const latest = versions.data?.[0];
  const detail = latest ? await reviewDetail(asc, latest.id) : {};
  const review = {
    demoAccountRequired: detail.demoAccountRequired ?? null,
    hasDemoName: Boolean(detail.demoAccountName),
    hasDemoPassword: Boolean(detail.demoAccountPassword),
    hasContact: Boolean(detail.contactEmail && detail.contactPhone),
    notesLength: (detail.notes || "").length,
  };
  const out = {
    ok: true,
    command: "appstore",
    versions: (versions.data || []).map((v) => ({
      version: v.attributes.versionString,
      state: v.attributes.appStoreState,
      build: related(versions, v, "build")?.version ?? null,
    })),
    submissions: (submissions.data || []).map((s) => ({
      state: s.attributes.state,
      submitted: s.attributes.submittedDate,
    })),
    builds: (builds.data || []).map((b) => ({
      build: b.attributes.version,
      version: related(builds, b, "preReleaseVersion")?.version ?? null,
      processing: b.attributes.processingState,
      internal:
        related(builds, b, "buildBetaDetail")?.internalBuildState ?? null,
      external:
        related(builds, b, "buildBetaDetail")?.externalBuildState ?? null,
    })),
    review,
  };
  const [version] = out.versions;
  const [build] = out.builds;
  out.problems = [
    REJECTED.test(version?.state || "") &&
      `version ${version.version} is ${version.state}`,
    out.submissions.some((s) => s.state === "UNRESOLVED_ISSUES") &&
      "a review submission has unresolved issues",
    build &&
      build.processing !== "VALID" &&
      `newest build is ${build.processing}`,
    review.demoAccountRequired &&
      !(review.hasDemoName && review.hasDemoPassword) &&
      "demo account is required and incomplete",
  ].filter(Boolean);
  out.ok = out.problems.length === 0;
  report("appstore", out);
}

/** Comments and screenshots go to the ignored evidence folder, never stdout. */
async function feedback(env) {
  const asc = appStore(env);
  const dir = join(OUT, "feedback");
  mkdirSync(dir, { recursive: true });
  const out = { ok: true, command: "feedback", screenshots: [], crashes: [] };
  const kinds = [
    ["screenshots", "betaFeedbackScreenshotSubmissions"],
    ["crashes", "betaFeedbackCrashSubmissions"],
  ];
  const notes = [];
  for (const [kind, path] of kinds) {
    const list = await asc(
      "GET",
      `/v1/apps/${APP_ID}/${path}?limit=50&sort=-createdDate&include=build`
    );
    for (const [index, row] of (list.data || []).entries()) {
      const a = row.attributes;
      const shots = a.screenshots || [];
      out[kind].push({
        id: row.id,
        created: a.createdDate,
        build: related(list, row, "build")?.version ?? null,
        device: a.deviceModel,
        os: a.osVersion,
        hasComment: Boolean(a.comment),
        shots: shots.length,
      });
      if (a.comment)
        notes.push(`## ${row.id} ${a.createdDate}\n\n${redact(a.comment)}\n`);
      if (index >= 4) continue;
      for (const [i, shot] of shots.entries()) {
        const res = await fetchWithTimeout(shot.url);
        if (res.ok)
          writeFileSync(
            join(dir, `${row.id}-${i}.png`),
            Buffer.from(await res.arrayBuffer())
          );
      }
    }
  }
  writeFileSync(join(dir, "comments.md"), notes.join("\n"));
  out.filesDir = dir;
  report("feedback", out);
}

/**
 * Signs in from a clean client, as a reviewer's new device does. Anything but
 * `complete` means App Review cannot get in.
 */
async function demoSignin(env) {
  need(env, "CLERK_SECRET_KEY");
  const asc = appStore(env);
  const versions = await asc(
    "GET",
    `/v1/apps/${APP_ID}/appStoreVersions?limit=1`
  );
  const { demoAccountName: name, demoAccountPassword: password } =
    await reviewDetail(asc, versions.data[0].id);
  if (!(name && password))
    throw new Error(
      "the newest version has no demo account in its review detail"
    );

  const field = name.includes("@") ? "email_address" : "username";
  const lookup = await fetchWithTimeout(
    `${BAPI}/users?${field}=${encodeURIComponent(name)}`,
    {
      headers: {
        Authorization: `Bearer ${env.CLERK_SECRET_KEY}`,
        "User-Agent": "aidr-ops",
      },
    }
  );
  const user = lookup.ok ? (await lookup.json())[0] : null;
  const out = {
    ok: false,
    command: "demo-signin",
    userFound: Boolean(user),
    lookupStatus: lookup.status,
  };
  if (!user) {
    out.hint = "check that CLERK_SECRET_KEY belongs to the live instance";
    return report("demo-signin", out);
  }
  Object.assign(out, {
    passwordEnabled: user.password_enabled,
    twoFactor: user.two_factor_enabled,
    banned: user.banned,
    locked: user.locked,
    bypassClientTrust: user.bypass_client_trust,
  });
  // A failed attempt counts toward a lock on the account Apple uses.
  if (user.locked || user.banned) return report("demo-signin", out);

  const res = await fetchWithTimeout(
    `${FAPI}/v1/client/sign_ins?_is_native=1`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "aidr-ops",
      },
      body: new URLSearchParams({
        identifier: name,
        password,
        strategy: "password",
      }),
    }
  );
  const json = await res.json().catch(() => null);
  out.httpStatus = res.status;
  out.signInStatus = json?.response?.status ?? null;
  out.secondFactors =
    json?.response?.supported_second_factors?.map((f) => f.strategy) ?? null;
  out.errorCodes = json?.errors?.map((e) => e.code) ?? [];
  out.ok = out.signInStatus === "complete";
  report("demo-signin", out);
}

const COMMANDS = { appstore, feedback, "demo-signin": demoSignin };
const command = COMMANDS[process.argv[2]];
if (!command) {
  process.stderr.write(
    `usage: verify-aidr-ios-store.mjs ${Object.keys(COMMANDS).join("|")}\n`
  );
  process.exit(2);
}
try {
  await command(loadEnv());
} catch (error) {
  process.stdout.write(
    `${JSON.stringify({ ok: false, error: redact(error.message) })}\n`
  );
  process.exit(1);
}

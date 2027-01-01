// node --test videos/daily-news/scripts/youtube-preflight.test.mjs
// Sign-in is checked before render, and the daily check opens, updates, or closes one issue.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  ownerLine,
  probeYoutubeSignIn,
} from "../../../.agents/skills/aidr-youtube-upload/bin/yt-signin.mjs";
import {
  ISSUE_TITLE,
  issueDecision,
  ownIssue,
  runTokenCheck,
} from "./youtube-token-check.mjs";

const REPO = resolve(import.meta.dirname, "../../..");
const UPLOADER = resolve(
  REPO,
  ".agents/skills/aidr-youtube-upload/bin/yt-upload-api.mjs"
);
const SIGNIN = resolve(
  REPO,
  ".agents/skills/aidr-youtube-upload/bin/yt-signin.mjs"
);
const BACKFILL = resolve(import.meta.dirname, "backfill-youtube.mjs");
const DAILY = resolve(import.meta.dirname, "..");
const SENTINEL = "refresh-sentinel";
const SECRET = "secret-sentinel";
const BROKER_SECRET = "broker-sentinel";
const ACCESS = "ya29-sentinel";
const TRACKED_TITLE =
  "[bugsink AIDR-27] Daily video missing on YouTube for several days (AIDR-24, AIDR-27)";

const directEnv = {
  YOUTUBE_CLIENT_ID: "cid",
  YOUTUBE_CLIENT_SECRET: SECRET,
  YOUTUBE_REFRESH_TOKEN: SENTINEL,
};
const brokerEnv = {
  ...directEnv,
  YOUTUBE_BROKER_URL: "https://broker.test/youtube-token",
  YOUTUBE_BROKER_SECRET: BROKER_SECRET,
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

function memoryIssues(open = []) {
  const issues = open.map((issue) => ({ ...issue }));
  const calls = [];
  return {
    issues,
    calls,
    async list() {
      return issues.filter((issue) => issue.state !== "closed");
    },
    async create({ title, body }) {
      calls.push("create");
      issues.push({
        number: 500 + issues.length,
        title,
        body,
        state: "open",
      });
    },
    async update({ number, body }) {
      calls.push(["update", number]);
      const issue = issues.find((item) => item.number === number);
      issue.body = body;
    },
    async close({ number }) {
      calls.push(["close", number]);
      issues.find((item) => item.number === number).state = "closed";
    },
  };
}

const deadBody = {
  error: "invalid_grant",
  error_description: `Token has been expired or revoked. ${SENTINEL}`,
  refresh_token: SENTINEL,
  access_token: ACCESS,
};

test("uploads ask the broker when it is set, otherwise the refresh token", async () => {
  const calls = [];
  const broker = await probeYoutubeSignIn(brokerEnv, async (url, init) => {
    calls.push(String(url));
    assert.equal(init.headers.authorization, `Bearer ${BROKER_SECRET}`);
    return json({ access_token: ACCESS });
  });
  assert.equal(broker.outcome, "ok");
  assert.equal(broker.mode, "broker");
  assert.deepEqual(calls, [brokerEnv.YOUTUBE_BROKER_URL]);
  assert.doesNotMatch(ownerLine(broker), new RegExp(ACCESS));

  calls.length = 0;
  const direct = await probeYoutubeSignIn(directEnv, async (url, init) => {
    calls.push(String(url));
    const params = new URLSearchParams(init.body);
    assert.equal(params.get("grant_type"), "refresh_token");
    assert.equal(params.get("refresh_token"), SENTINEL);
    return json(deadBody, 400);
  });
  assert.equal(direct.outcome, "dead");
  assert.equal(direct.mode, "direct");
  assert.equal(direct.code, "invalid_grant");
  assert.deepEqual(calls, ["https://oauth2.googleapis.com/token"]);
  const line = ownerLine(direct);
  assert.match(line, /HTTP 400 invalid_grant/);
  assert.match(line, /yt-oauth\.mjs/);
  assert.doesNotMatch(line, new RegExp(`${SENTINEL}|${SECRET}|${ACCESS}`));
  assert.doesNotMatch(line, /error_description|expired or revoked/);
});

test("a missing sign-in is not treated as success", async () => {
  let called = false;
  const sign = await probeYoutubeSignIn({}, async () => {
    called = true;
    return json({});
  });
  assert.equal(called, false);
  assert.equal(sign.outcome, "unconfigured");
  assert.match(ownerLine(sign), /not set up/);
});

test("backfill workflow checks sign-in before install, ffmpeg, or the render", () => {
  const yml = readFileSync(
    join(REPO, ".github/workflows/youtube-backfill.yml"),
    "utf8"
  );
  const at = (label) => {
    const index = yml.indexOf(label);
    assert.ok(index > 0, label);
    return index;
  };
  const signIn = at("- name: YouTube sign-in");
  const install = at("pnpm/action-setup");
  const ffmpeg = at("- name: Install ffmpeg and fonts");
  const render = at("node scripts/backfill-youtube.mjs");
  assert.ok(signIn < install);
  assert.ok(install < ffmpeg);
  assert.ok(ffmpeg < render);
  assert.match(
    yml,
    /- name: YouTube sign-in\n\s+if: \$\{\{ !inputs\.dry_run \}\}/
  );
});

test("backfill --live stops before render or voice when sign-in is dead", () => {
  const work = mkdtempSync(join(tmpdir(), "yt-preflight-"));
  const stub = join(work, "stub.mjs");
  const log = join(work, "calls.log");
  writeFileSync(
    stub,
    `import { appendFileSync } from "node:fs";
globalThis.fetch = async (url) => {
  appendFileSync(process.env.STUB_LOG, String(url).split("?")[0] + "\\n");
  return new Response(JSON.stringify({
    error: "invalid_grant",
    error_description: "revoked ${SENTINEL}",
    refresh_token: "${SENTINEL}",
  }), { status: 400 });
};
`
  );
  try {
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        pathToFileURL(stub).href,
        BACKFILL,
        "--live",
        "--date",
        "2020-01-01",
      ],
      {
        cwd: DAILY,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          STUB_LOG: log,
          ...directEnv,
        },
      }
    );
    const text = `${result.stdout}${result.stderr}`;
    const calls = readFileSync(log, "utf8").trim().split("\n");
    assert.equal(result.status, 1);
    assert.match(text, /YouTube sign-in is dead \(HTTP 400 invalid_grant\)/);
    assert.doesNotMatch(text, new RegExp(SENTINEL));
    assert.doesNotMatch(
      text,
      /auto-script|publish\.mjs|eleven|ffmpeg|edition\.json/i
    );
    assert.deepEqual(calls, ["https://oauth2.googleapis.com/token"]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("the upload signs in through the same probe and does not print the token", () => {
  const work = mkdtempSync(join(tmpdir(), "yt-upload-sign-"));
  const stub = join(work, "stub.mjs");
  const log = join(work, "calls.log");
  const meta = join(work, "meta.json");
  const mp4 = join(work, "cut.mp4");
  writeFileSync(meta, JSON.stringify({ title: "T", desc: "D", tags: "a,b" }));
  writeFileSync(mp4, "video");
  writeFileSync(
    stub,
    `import { appendFileSync } from "node:fs";
globalThis.fetch = async (url) => {
  const u = String(url);
  appendFileSync(process.env.STUB_LOG, u.split("?")[0] + "\\n");
  if (u.includes("broker.test")) {
    return new Response(JSON.stringify({
      error: "${SENTINEL}-broker-body",
      access_token: "${ACCESS}",
    }), { status: 401 });
  }
  return new Response(JSON.stringify({
    error: "invalid_grant",
    error_description: "revoked ${SENTINEL}",
    refresh_token: "${SENTINEL}",
    access_token: "${ACCESS}",
  }), { status: 400 });
};
`
  );
  const run = (env) => {
    writeFileSync(log, "");
    return spawnSync(
      process.execPath,
      [
        "--import",
        pathToFileURL(stub).href,
        UPLOADER,
        mp4,
        "--meta",
        meta,
        "--lang",
        "en",
        "--kind",
        "long",
      ],
      {
        encoding: "utf8",
        env: { PATH: process.env.PATH, STUB_LOG: log, ...env },
      }
    );
  };
  try {
    const direct = run(directEnv);
    const directText = `${direct.stdout}${direct.stderr}`;
    assert.equal(direct.status, 1);
    assert.match(direct.stdout, /FAIL: token \(HTTP 400: invalid_grant\)/);
    assert.doesNotMatch(
      directText,
      new RegExp(`${SENTINEL}|${SECRET}|${ACCESS}`)
    );
    assert.match(readFileSync(log, "utf8"), /oauth2\.googleapis\.com/);

    const broker = run(brokerEnv);
    const brokerText = `${broker.stdout}${broker.stderr}`;
    assert.equal(broker.status, 1);
    assert.match(broker.stdout, /FAIL: token \(HTTP 401\)/);
    assert.doesNotMatch(
      brokerText,
      new RegExp(`${SENTINEL}|${BROKER_SECRET}|${ACCESS}`)
    );
    const calls = readFileSync(log, "utf8");
    assert.match(calls, /broker\.test/);
    assert.doesNotMatch(calls, /oauth2\.googleapis\.com/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("the sign-in command is the same line the workflow runs", () => {
  const work = mkdtempSync(join(tmpdir(), "yt-signin-cli-"));
  const stub = join(work, "stub.mjs");
  writeFileSync(
    stub,
    `globalThis.fetch = async () => new Response(JSON.stringify({
      error: "invalid_grant",
      error_description: "${SENTINEL}",
    }), { status: 400 });
`
  );
  try {
    const result = spawnSync(
      process.execPath,
      ["--import", pathToFileURL(stub).href, SIGNIN],
      { encoding: "utf8", env: { PATH: process.env.PATH, ...directEnv } }
    );
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /YouTube sign-in is dead \(HTTP 400 invalid_grant\)/
    );
    assert.doesNotMatch(
      `${result.stdout}${result.stderr}`,
      new RegExp(SENTINEL)
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("a dead sign-in opens one issue, updates it the next time, and closes it when sign-in works", async () => {
  const store = memoryIssues();
  const fetched = [];
  const deadFetch = async (url) => {
    fetched.push(String(url));
    return json(deadBody, 400);
  };
  const opened = await runTokenCheck({
    env: directEnv,
    fetch: deadFetch,
    repo: "duyet/aidr",
    issues: store,
  });
  assert.equal(opened.exitCode, 1);
  assert.equal(opened.decision.action, "open");
  assert.equal(store.calls.length, 1);
  assert.equal(store.issues.length, 1);
  assert.equal(store.issues[0].title, ISSUE_TITLE);
  assert.match(store.issues[0].body, /direct token/);
  assert.doesNotMatch(store.issues[0].body, new RegExp(SENTINEL));
  assert.doesNotMatch(opened.line, new RegExp(SENTINEL));

  const again = await runTokenCheck({
    env: directEnv,
    fetch: deadFetch,
    repo: "duyet/aidr",
    issues: store,
  });
  assert.equal(again.exitCode, 1);
  assert.deepEqual(again.decision, {
    action: "update",
    number: store.issues[0].number,
  });
  assert.equal(
    store.issues.filter((issue) => issue.title === ISSUE_TITLE).length,
    1
  );
  assert.equal(store.calls.filter((call) => call === "create").length, 1);

  const fixed = await runTokenCheck({
    env: brokerEnv,
    fetch: async (url) => {
      fetched.push(String(url));
      return json({ access_token: ACCESS });
    },
    repo: "duyet/aidr",
    issues: store,
  });
  assert.equal(fixed.exitCode, 0);
  assert.equal(fixed.decision.action, "close");
  assert.match(fixed.line, /ok \(broker\)/);
  assert.doesNotMatch(fixed.line, new RegExp(ACCESS));
  assert.equal(store.issues[0].state, "closed");
  assert.deepEqual(fetched, [
    "https://oauth2.googleapis.com/token",
    "https://oauth2.googleapis.com/token",
    brokerEnv.YOUTUBE_BROKER_URL,
  ]);
});

test("issue 962 is not opened twice, updated, or closed", async () => {
  const tracked = {
    number: 962,
    title: TRACKED_TITLE,
    body: "keep this body",
    state: "open",
  };
  assert.equal(ownIssue([tracked]), null);
  assert.deepEqual(issueDecision([tracked], true), { action: "open" });
  assert.deepEqual(issueDecision([tracked], false), { action: "none" });

  const store = memoryIssues([tracked]);
  const result = await runTokenCheck({
    env: directEnv,
    fetch: async () => json(deadBody, 400),
    repo: "duyet/aidr",
    issues: store,
  });
  assert.equal(result.exitCode, 1);
  assert.equal(result.decision.action, "open");
  assert.equal(store.issues[0].body, "keep this body");
  assert.equal(store.issues[0].state, "open");
  assert.equal(
    store.calls.includes("close") ||
      store.calls.some((call) => call[0] === "close"),
    false
  );
  assert.equal(
    store.calls.some(
      (call) => Array.isArray(call) && call[0] === "update" && call[1] === 962
    ),
    false
  );

  const healed = await runTokenCheck({
    env: directEnv,
    fetch: async () => json({ access_token: ACCESS }),
    repo: "duyet/aidr",
    issues: store,
  });
  assert.equal(healed.decision.action, "close");
  assert.equal(healed.decision.number === 962, false);
  assert.equal(
    store.issues.find((issue) => issue.number === 962).state,
    "open"
  );
});

test("a failed issue write still prints the sign-in line and nothing from the token", async () => {
  const result = await runTokenCheck({
    env: directEnv,
    fetch: async () => json(deadBody, 400),
    repo: "duyet/aidr",
    issues: {
      async list() {
        throw new Error(`gh blew up ${SENTINEL}`);
      },
    },
  });
  assert.equal(result.exitCode, 1);
  assert.match(
    result.line,
    /YouTube sign-in is dead \(HTTP 400 invalid_grant\)/
  );
  assert.doesNotMatch(result.line, new RegExp(SENTINEL));
});

test("the token check workflow uses the upload secrets and no longer skips an empty broker", () => {
  const yml = readFileSync(
    join(REPO, ".github/workflows/youtube-token.yml"),
    "utf8"
  );
  assert.match(yml, /youtube-token-check\.mjs/);
  assert.match(yml, /secrets\.YOUTUBE_REFRESH_TOKEN/);
  assert.match(yml, /secrets\.YOUTUBE_CLIENT_ID/);
  assert.match(yml, /secrets\.YOUTUBE_CLIENT_SECRET/);
  assert.match(yml, /vars\.YOUTUBE_BROKER_URL/);
  assert.doesNotMatch(yml, /nothing to check/);
  const reel = readFileSync(
    join(REPO, ".github/workflows/daily-reel.yml"),
    "utf8"
  );
  const youtube = reel.indexOf("- name: YouTube upload + day page\n");
  const facebook = reel.indexOf("- name: Facebook Reel\n");
  const telegram = reel.indexOf("- name: Telegram\n");
  assert.ok(youtube > 0 && facebook > youtube && telegram > facebook);
  assert.match(reel.slice(youtube, facebook), /continue-on-error:\s*true/);
  assert.doesNotMatch(reel.slice(facebook, telegram + 400), /steps\.youtube/);
});

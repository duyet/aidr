import assert from "node:assert/strict";
import test from "node:test";
import { Blocked, classifyError, submitForReview } from "./asc-submit.mjs";

const OPTS = { appId: "A1", versionString: "0.1.28" };

/** A mocked App Store Connect: routes "METHOD path-prefix" to a reply or a thrown error. */
function mock(routes) {
  const calls = [];
  const asc = async (method, path, body) => {
    calls.push({ method, path, body });
    for (const [key, reply] of Object.entries(routes)) {
      const [m, ...p] = key.split(" ");
      if (m === method && path.startsWith(p.join(" "))) {
        const out = typeof reply === "function" ? reply(body) : reply;
        if (out instanceof Error) throw out;
        return out;
      }
    }
    throw new Error(`unrouted ${method} ${path}`);
  };
  return { asc, calls, writes: () => calls.filter((c) => c.method !== "GET") };
}
const apiError = (status, detail) =>
  Object.assign(new Error(`X -> ${status} ${detail}`), { status, detail });
const version = (id, state, versionString = "0.1.28") => ({
  id,
  attributes: { versionString, appVersionState: state },
});
const build = (id, number, extra = {}) => ({
  id,
  attributes: { version: number, usesNonExemptEncryption: false, ...extra },
});

/** Everything green: an editable 0.1.28 and a VALID build 7 to send. */
function ready(over = {}) {
  return {
    "GET /v1/apps/A1/appStoreVersions": {
      data: [version("V1", "PREPARE_FOR_SUBMISSION")],
    },
    "GET /v1/builds": { data: [build("B7", "7")] },
    "GET /v1/appStoreVersions/V1/relationships/build": { data: null },
    "PATCH /v1/appStoreVersions/V1/relationships/build": {},
    "GET /v1/reviewSubmissions?": { data: [] },
    "POST /v1/reviewSubmissions": { data: { id: "S1" } },
    "GET /v1/reviewSubmissions/S1/items": { data: [] },
    "POST /v1/reviewSubmissionItems": { data: { id: "I1" } },
    "PATCH /v1/reviewSubmissions/S1": {},
    ...over,
  };
}
const run = async (routes) => {
  const m = mock(routes);
  const lines = [];
  const result = await submitForReview(m.asc, {
    ...OPTS,
    log: (l) => lines.push(l),
  });
  return { ...m, lines, result };
};
const blocked = async (routes, pattern) => {
  const m = mock(routes);
  await assert.rejects(
    submitForReview(m.asc, { ...OPTS, log: () => {} }),
    (error) => error instanceof Blocked && pattern.test(error.message)
  );
  return m;
};
const submitted = (m) =>
  m.calls.some(
    (c) => c.method === "PATCH" && c.path === "/v1/reviewSubmissions/S1"
  );

test("the newest VALID build of the version string is attached, named in the log, and submitted", async () => {
  const m = await run(ready());
  const build = m.calls.find((c) => c.path.startsWith("/v1/builds"));
  // The tag ios-v0.1.28 is this version string; only VALID builds, newest first.
  assert.match(build.path, /filter\[preReleaseVersion\.version\]=0\.1\.28/);
  assert.match(build.path, /filter\[processingState\]=VALID/);
  assert.match(build.path, /sort=-uploadedDate&limit=1/);
  assert.ok(m.lines.some((l) => /build picked: 7 /.test(l)));
  assert.deepEqual(
    m.writes().map((c) => [c.method, c.path]),
    [
      ["PATCH", "/v1/appStoreVersions/V1/relationships/build"],
      ["POST", "/v1/reviewSubmissions"],
      ["POST", "/v1/reviewSubmissionItems"],
      ["PATCH", "/v1/reviewSubmissions/S1"],
    ]
  );
  assert.deepEqual(m.writes()[0].body, { data: { type: "builds", id: "B7" } });
  assert.deepEqual(m.writes()[3].body.data.attributes, { submitted: true });
  assert.equal(m.result.submitted, true);
});

test("an open READY_FOR_REVIEW submission is reused, and its item is not added twice", async () => {
  const m = await run(
    ready({
      "GET /v1/appStoreVersions/V1/relationships/build": { data: { id: "B7" } },
      "GET /v1/reviewSubmissions?": {
        data: [{ id: "S1", attributes: { state: "READY_FOR_REVIEW" } }],
      },
      "GET /v1/reviewSubmissions/S1/items": {
        data: [
          {
            id: "I1",
            relationships: { appStoreVersion: { data: { id: "V1" } } },
          },
        ],
      },
    })
  );
  assert.deepEqual(
    m.writes().map((c) => [c.method, c.path]),
    [["PATCH", "/v1/reviewSubmissions/S1"]]
  );
});

test("a version already waiting or in review with the same build is a success that writes nothing", async () => {
  for (const state of ["WAITING_FOR_REVIEW", "IN_REVIEW"]) {
    const m = await run(
      ready({
        "GET /v1/apps/A1/appStoreVersions": { data: [version("V1", state)] },
        "GET /v1/appStoreVersions/V1/build": { data: { id: "B7" } },
      })
    );
    assert.equal(m.writes().length, 0);
    assert.equal(m.result.submitted, false);
    assert.ok(m.lines.some((l) => l.includes(`already ${state}`)));
  }
});

test("another version, or the same one with another build, in flight is BLOCKED and never cancelled", async () => {
  const other = ready({
    "GET /v1/apps/A1/appStoreVersions": {
      data: [
        version("V0", "IN_REVIEW", "0.1.27"),
        version("V1", "PREPARE_FOR_SUBMISSION"),
      ],
    },
    "GET /v1/appStoreVersions/V0/build": { data: build("B5", "5") },
  });
  let m = await blocked(other, /^in flight: 0\.1\.27 \(IN_REVIEW, build 5\)/);
  assert.equal(m.writes().length, 0);
  m = await blocked(
    ready({
      "GET /v1/apps/A1/appStoreVersions": {
        data: [version("V1", "WAITING_FOR_REVIEW")],
      },
      "GET /v1/appStoreVersions/V1/build": { data: build("B6", "6") },
    }),
    /^in flight: 0\.1\.28 \(WAITING_FOR_REVIEW, build 6\)/
  );
  assert.equal(m.writes().length, 0);
});

test("a review submission already with Apple blocks before anything is added or submitted", async () => {
  const m = await blocked(
    ready({
      "GET /v1/reviewSubmissions?": {
        data: [{ id: "S0", attributes: { state: "UNRESOLVED_ISSUES" } }],
      },
    }),
    /^in flight: review submission S0 \(UNRESOLVED_ISSUES\)/
  );
  assert.equal(submitted(m), false);
  assert.equal(
    m.calls.some((c) => c.path === "/v1/reviewSubmissionItems"),
    false
  );
});

test("export compliance left unset on the build is BLOCKED, not answered", async () => {
  for (const unset of [null, undefined]) {
    const m = await blocked(
      ready({
        "GET /v1/builds": {
          data: [build("B7", "7", { usesNonExemptEncryption: unset })],
        },
      }),
      /usesNonExemptEncryption unset/
    );
    assert.equal(m.writes().length, 0);
  }
  // An answer of false is an answer: it goes through.
  assert.equal((await run(ready())).result.submitted, true);
});

test("no VALID build, an expired build and no editable version are BLOCKED before any write", async () => {
  let m = await blocked(
    ready({ "GET /v1/builds": { data: [] } }),
    /no VALID build of 0\.1\.28/
  );
  assert.equal(m.writes().length, 0);
  m = await blocked(
    ready({
      "GET /v1/builds": { data: [build("B7", "7", { expired: true })] },
    }),
    /expired/
  );
  assert.equal(m.writes().length, 0);
  m = await blocked(
    ready({
      "GET /v1/apps/A1/appStoreVersions": {
        data: [version("V1", "PREPARE_FOR_SUBMISSION", "0.1.27")],
      },
    }),
    /no editable version 0\.1\.28 \(found: 0\.1\.27 PREPARE_FOR_SUBMISSION\)/
  );
  assert.equal(m.writes().length, 0);
});

test("errors only the owner can settle become BLOCKED lines, a 409 verbatim, and the version is not submitted", async () => {
  const cases = [
    [
      apiError(403, "You must accept the Paid Apps Agreement"),
      /^agreement or terms not accepted: You must accept/,
    ],
    [
      apiError(
        409,
        "The Apple Developer Program License Agreement has changed"
      ),
      /^agreement or terms/,
    ],
    [
      apiError(409, "Trader status is required for apps available in the EU"),
      /^EU DSA trader status is missing: Trader status/,
    ],
    [
      apiError(409, "App Privacy must be published before submitting"),
      /^App Privacy is not published: App Privacy must/,
    ],
    [
      apiError(
        409,
        "The version is not in a state that allows this: It can not be submitted"
      ),
      /^STATE_ERROR: The version is not in a state that allows this: It can not be submitted$/,
    ],
  ];
  for (const [error, pattern] of cases) {
    const m = await blocked(
      ready({ "POST /v1/reviewSubmissionItems": error }),
      pattern
    );
    assert.equal(submitted(m), false);
    const late = await blocked(
      ready({ "PATCH /v1/reviewSubmissions/S1": error }),
      pattern
    );
    assert.equal(submitted(late), true); // the PATCH was the call that answered no
  }
});

test("an error that is not a question for the owner is not hidden", async () => {
  const boom = apiError(500, "server error");
  assert.equal(classifyError(boom), boom);
  const gone = apiError(404, "not found");
  assert.equal(classifyError(gone), gone);
  await assert.rejects(
    submitForReview(mock(ready({ "GET /v1/builds": boom })).asc, {
      ...OPTS,
      log: () => {},
    }),
    (error) => error === boom
  );
});

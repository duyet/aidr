import assert from "node:assert/strict";
import test from "node:test";
import {
  IOS_RELEASE_BRANCH,
  isIosReleasePr,
  latestTag,
  missingWebPages,
  planIosRelease,
} from "./release.mjs";

const pr = (number, title, headRefName, over = {}) => ({
  number,
  title,
  headRefName,
  isDraft: false,
  mergeable: "MERGEABLE",
  statusCheckRollup: [{ conclusion: "SUCCESS" }],
  ...over,
});
const ios = pr(1230, "chore(ios): release 0.1.13", IOS_RELEASE_BRANCH);
const web = pr(
  1231,
  "chore(web): release 0.1.23",
  "release-please--branches--master--components--web"
);
const ext = pr(
  1232,
  "chore(extension): release 0.1.30",
  "release-please--branches--master--components--aidr"
);
const email = pr(
  1233,
  "chore(email): release 0.1.2",
  "release-please--branches--master--components--email"
);
const main = pr(
  1234,
  "chore(main): release 1.0.0",
  "release-please--branches--master"
);
const green = [{ conclusion: "success", headSha: "a1b2c3d4e5f6" }];
const feat = ["feat(ios): a new screen", "chore(ci): x"];

test("only the iOS release-please PR counts as the iOS release PR", () => {
  assert.equal(isIosReleasePr(ios), true);
  for (const other of [web, ext, email, main])
    assert.equal(isIosReleasePr(other), false);
  // A look-alike title on another branch, or on a draft, is not it either.
  assert.equal(
    isIosReleasePr(pr(1, "chore(ios): release 0.1.13", "feat/x")),
    false
  );
  assert.equal(
    isIosReleasePr(pr(2, "chore(web): release 0.1.23", IOS_RELEASE_BRANCH)),
    false
  );
  assert.equal(isIosReleasePr({ ...ios, isDraft: true }), false);
});

test("it never picks a web, extension, email or main PR, even with nothing else open", () => {
  const plan = planIosRelease({
    prs: [web, ext, email, main],
    iosRuns: green,
    subjectsSinceTag: feat,
    tag: "ios-v0.1.12",
  });
  assert.equal(plan.merge, null);
});

test("it merges the iOS PR only when ios.yml is green and a tester-visible commit exists", () => {
  const base = {
    prs: [web, ios, ext],
    iosRuns: green,
    subjectsSinceTag: feat,
    tag: "ios-v0.1.12",
  };
  assert.equal(planIosRelease(base).merge, 1230);
  assert.equal(
    planIosRelease({
      ...base,
      iosRuns: [{ ...green[0], conclusion: "failure" }],
    }).merge,
    null
  );
  assert.equal(planIosRelease({ ...base, iosRuns: [] }).merge, null);
});

test("chores, docs, CI and web commits are not tester-visible", () => {
  const plan = planIosRelease({
    prs: [ios],
    iosRuns: green,
    subjectsSinceTag: [
      "chore(ios): release 0.1.12",
      "ci(ios): retry upload",
      "docs: x",
      "fix(web): y",
      "test(ios): z",
    ],
    tag: "ios-v0.1.12",
  });
  assert.equal(plan.merge, null);
  assert.match(plan.reason, /no feat\/fix\/perf\(ios\)/);
  for (const subject of [
    "fix(ios): crash on launch",
    "perf(ios): faster list",
    "feat(ios)!: new tab bar",
  ]) {
    assert.equal(
      planIosRelease({
        prs: [ios],
        iosRuns: green,
        subjectsSinceTag: [subject],
        tag: null,
      }).merge,
      1230
    );
  }
});

test("a conflicting PR or one with a red check is not merged", () => {
  const input = { iosRuns: green, subjectsSinceTag: feat, tag: "t" };
  assert.equal(
    planIosRelease({ ...input, prs: [{ ...ios, mergeable: "CONFLICTING" }] })
      .merge,
    null
  );
  assert.equal(
    planIosRelease({
      ...input,
      prs: [{ ...ios, statusCheckRollup: [{ conclusion: "FAILURE" }] }],
    }).merge,
    null
  );
  assert.equal(
    planIosRelease({
      ...input,
      prs: [{ ...ios, statusCheckRollup: [{ status: "IN_PROGRESS" }] }],
    }).merge,
    null
  );
});

test("the last ios tag is the highest version, not the last in the alphabet", () => {
  assert.equal(
    latestTag(
      ["ios-v0.1.9", "ios-v0.1.12", "ios-v0.1.10", "web-v9.9.9"],
      "ios-v"
    ),
    "ios-v0.1.12"
  );
  assert.equal(latestTag(["web-v1.0.0"], "ios-v"), null);
});

test("web tags newer than the newest release page are reported, older gaps are not", () => {
  const files = [
    "algorithm.ts",
    "earlier.ts",
    "v0.1.0.ts",
    "v0.1.12.ts",
    "v0.1.18.ts",
  ];
  const tags = [
    "web-v0.1.14",
    "web-v0.1.18",
    "web-v0.1.19",
    "web-v0.1.22",
    "web-v0.1.21",
    "ios-v0.1.12",
  ];
  assert.deepEqual(missingWebPages(tags, files), [
    "0.1.19",
    "0.1.21",
    "0.1.22",
  ]);
  assert.deepEqual(missingWebPages(["web-v0.1.1"], []), ["0.1.1"]);
});

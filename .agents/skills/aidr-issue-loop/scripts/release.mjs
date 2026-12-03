// The release job: merge the iOS release PR when AGENTS.md says so, and report
// web release pages that never got written. Pure decisions; issue-loop.mjs
// reads git and GitHub and does the one gh write.
//
// Hard rule: the only PR this ever merges is the iOS release-please PR. Web,
// extension, email and `chore(main)` release PRs belong to the owner.

export const IOS_RELEASE_BRANCH =
  "release-please--branches--master--components--ios";
const IOS_TITLE = /^chore\(ios\): release \d+\.\d+\.\d+$/;
/** Commit subjects a TestFlight tester would notice. */
const TESTER_VISIBLE = /^(feat|fix|perf)\(ios\)(!)?:/;

export const isIosReleasePr = (pr) =>
  pr?.headRefName === IOS_RELEASE_BRANCH &&
  IOS_TITLE.test(String(pr.title || "")) &&
  !pr.isDraft;

export const versionParts = (v) => String(v).split(".").map(Number);

export function compareVersions(a, b) {
  const [x, y] = [versionParts(a), versionParts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** The newest tag of a prefix such as "ios-v", or null. */
export function latestTag(tags, prefix) {
  const found = tags
    .filter(
      (t) =>
        t.startsWith(prefix) && /^\d+(\.\d+)*$/.test(t.slice(prefix.length))
    )
    .sort((a, b) =>
      compareVersions(a.slice(prefix.length), b.slice(prefix.length))
    );
  return found.length ? found.at(-1) : null;
}

export const testerVisible = (subjects) =>
  subjects.filter((s) => TESTER_VISIBLE.test(s));

/** Failed or still-pending checks on a PR; a rollup is gh's statusCheckRollup. */
export function checksPass(rollup) {
  return (rollup || []).every((c) => {
    const state = c.conclusion || c.state || c.status;
    return ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(
      String(state).toUpperCase()
    );
  });
}

/**
 * input: {prs, iosRuns (settled master runs of ios.yml, newest first),
 *         subjectsSinceTag, tag}
 * Returns {merge: number|null, reason}.
 */
export function planIosRelease({ prs, iosRuns, subjectsSinceTag, tag }) {
  const pr = prs.find(isIosReleasePr);
  if (!pr) return { merge: null, reason: "no open chore(ios): release PR" };
  const run = iosRuns[0];
  if (!run) return { merge: null, reason: "no settled ios.yml run on master" };
  if (run.conclusion !== "success") {
    return {
      merge: null,
      reason: `ios.yml is ${run.conclusion} on master at ${run.headSha.slice(0, 8)}`,
    };
  }
  const visible = testerVisible(subjectsSinceTag);
  if (!visible.length) {
    return {
      merge: null,
      reason: `no feat/fix/perf(ios) commit since ${tag || "the start"}`,
    };
  }
  if (pr.mergeable === "CONFLICTING")
    return { merge: null, reason: `#${pr.number} has conflicts` };
  if (!checksPass(pr.statusCheckRollup)) {
    return {
      merge: null,
      reason: `#${pr.number} has checks that are not green`,
    };
  }
  return {
    merge: pr.number,
    reason: `${visible.length} tester-visible commit(s) since ${tag || "the start"}, ios.yml green`,
  };
}

/**
 * Web tags newer than the newest release page have no page. Pages are
 * v<version>.ts; "earlier.ts" and gaps below the newest page are left alone.
 */
export function missingWebPages(tags, files) {
  const pages = files
    .map((f) => /^v(\d+(?:\.\d+)*)\.ts$/.exec(f)?.[1])
    .filter(Boolean)
    .sort(compareVersions);
  const newest = pages.at(-1);
  return tags
    .filter((t) => t.startsWith("web-v"))
    .map((t) => t.slice(5))
    .filter(
      (v) =>
        /^\d+(\.\d+)*$/.test(v) && (!newest || compareVersions(v, newest) > 0)
    )
    .sort(compareVersions);
}

// Lane branches (feat/*) that are ahead of origin/master: what to do with each.
// Pure classification here; collectLanes() reads git and CI through injected
// readers so tests need neither.

import { parseWorktrees, pidsIn } from "./sweep.mjs";

export const IDLE_MIN = 30;
/** More unmerged patches than this is not a lane; a person reads it. */
export const MAX_AHEAD = 50;
/** An older lane is stale: master moved on, and merging it blind would undo work. */
export const MAX_AGE_MIN = 3 * 24 * 60;

/** green | red | running | none, from the runs of one branch at its head sha. */
export function ciState(runs, headSha) {
  const at = runs.filter((r) => r.headSha === headSha);
  if (!at.length) return "none";
  if (at.some((r) => r.status !== "completed")) return "running";
  const bad = at.some((r) =>
    ["failure", "timed_out", "startup_failure"].includes(r.conclusion)
  );
  if (bad) return "red";
  return at.every(
    (r) => r.conclusion === "success" || r.conclusion === "skipped"
  )
    ? "green"
    : "none";
}

/**
 * lane: {branch, ahead, ci, ageMin, busy, touchesIos}
 * action: ship (merge through pnpm ship), verify-ios (run the iOS drive first),
 * fix (red: the issue loop owns it), wait.
 * Shipping needs the lane idle for IDLE_MIN minutes and nobody working in it.
 * A lane with no CI is gated by pnpm ship's own checks, except iOS work, which
 * ship.sh does not build: that goes through verify-aidr-ios first.
 */
export function classifyLane(lane) {
  if (lane.unrelated) {
    return { action: "wait", reason: "no common history with origin/master" };
  }
  if (lane.ageMin > MAX_AGE_MIN) {
    return {
      action: "wait",
      reason: `stale: last commit ${Math.round(lane.ageMin / 1440)} days ago`,
    };
  }
  if (lane.ahead > MAX_AHEAD) {
    return {
      action: "wait",
      reason: `${lane.ahead} unmerged commits, more than ${MAX_AHEAD}`,
    };
  }
  if (lane.ci === "red")
    return { action: "fix", reason: "CI is red on the branch head" };
  if (lane.ci === "running") return { action: "wait", reason: "CI is running" };
  if (lane.busy)
    return {
      action: "wait",
      reason: "uncommitted files or a live process in its worktree",
    };
  if (lane.ageMin < IDLE_MIN) {
    return {
      action: "wait",
      reason: `last commit ${lane.ageMin} min ago, idle needs ${IDLE_MIN}`,
    };
  }
  if (lane.ci === "none" && lane.touchesIos) {
    return {
      action: "verify-ios",
      reason: "iOS change with no CI run: drive it first",
    };
  }
  return {
    action: "ship",
    reason:
      lane.ci === "green"
        ? "CI green and idle"
        : "idle; pnpm ship checks gate it",
  };
}

/** Oldest lane first, so one pnpm ship per pass merges them in the order they finished. */
export function planLanes(lanes) {
  return lanes
    .map((lane) => ({ ...lane, ...classifyLane(lane) }))
    .sort((a, b) => b.ageMin - a.ageMin);
}

/** One herdr-desk watch event per lane the job can act on today. */
export function laneEvents(planned, day, dryRun) {
  return planned
    .filter((lane) => lane.action === "ship" || lane.action === "verify-ios")
    .map((lane) => ({
      id: `lane ${lane.branch}@${lane.sha.slice(0, 8)}:${day}`,
      type: "lane",
      summary: `${lane.branch}: ${lane.action} (${lane.reason})`,
      branch: lane.branch,
      action: lane.action,
      ci: lane.ci,
      ahead: lane.ahead,
      lastCommitAgeMin: lane.ageMin,
      dryRun,
    }));
}

/**
 * `run(args, {cwd})` runs git; `ciRuns(branch)` returns gh run objects.
 * Branches with no patch master lacks are not lanes.
 */
/** Subject without the squash-merge suffix: "fix(x): y (#12)" -> "fix(x): y". */
export const bareSubject = (s) => s.replace(/ \(#\d+\)$/, "").trim();

export function collectLanes(
  run,
  root,
  ciRuns,
  { now = Date.now(), hold = [], onError = console.error } = {}
) {
  const landed = new Set(
    run(["log", "origin/master", "-n", "3000", "--format=%s"], { cwd: root })
      .split("\n")
      .map(bareSubject)
  );
  const trees = parseWorktrees(
    run(["worktree", "list", "--porcelain"], { cwd: root })
  );
  const names = run(
    ["for-each-ref", "--format=%(refname:short)", "refs/heads/feat"],
    { cwd: root }
  )
    .split("\n")
    .filter(Boolean);
  const lanes = [];
  for (const branch of names) {
    try {
      if (hold.includes(branch)) {
        onError(`lane ${branch}: held (lanes-hold.txt)`);
        continue;
      }
      lanes.push(readLane(run, root, trees, branch, ciRuns, now, landed));
    } catch (error) {
      // One unreadable branch must not hide the others; it is not shipped.
      onError(
        `lane ${branch}: skipped: ${String(error.message || error).split("\n")[0]}`
      );
    }
  }
  return lanes.filter(Boolean);
}

function readLane(run, root, trees, branch, ciRuns, now, landed) {
  const ahead = run(["cherry", "origin/master", branch], { cwd: root })
    .split("\n")
    .filter((l) => l.startsWith("+")).length;
  if (!ahead) return null;
  // A squash merge leaves no matching patch id; its subject still shows in master.
  const subjects = run(["log", "--format=%s", `origin/master..${branch}`], {
    cwd: root,
  })
    .split("\n")
    .filter(Boolean)
    .map(bareSubject);
  if (subjects.some((s) => landed.has(s))) {
    throw new Error(
      "looks already landed (a commit subject is in origin/master)"
    );
  }
  let unrelated = false;
  try {
    run(["merge-base", "origin/master", branch], { cwd: root });
  } catch {
    unrelated = true;
  }
  const [sha, ct] = run(["log", "-1", "--format=%H %ct", branch], { cwd: root })
    .trim()
    .split(" ");
  const tree = trees.find((t) => t.branch === branch);
  const busy =
    !!tree &&
    (run(["status", "--porcelain"], { cwd: tree.path }).trim() !== "" ||
      pidsIn(tree.path).length > 0);
  const files = run(
    ["log", "--format=", "--name-only", `origin/master..${branch}`],
    { cwd: root }
  )
    .split("\n")
    .filter(Boolean);
  return {
    branch,
    sha,
    ahead,
    unrelated,
    ageMin: Math.max(0, Math.floor((now / 1000 - Number(ct)) / 60)),
    ci: unrelated ? "none" : ciState(ciRuns(branch), sha),
    busy,
    touchesIos: files.some((f) => f.startsWith("apps/ios/")),
  };
}

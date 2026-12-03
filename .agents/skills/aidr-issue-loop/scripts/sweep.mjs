// Branch and worktree cleanup for the aidr lanes. Pure planning in planSweep();
// collectSweepFacts() reads git and /proc; the CLI wiring is in issue-loop.mjs.
//
// Never deletes a commit master lacks: a branch or worktree goes only when its
// work is already in origin/master (same commits, or the same patches, which
// covers a rebase merge).

import { readdirSync, readlinkSync, statSync } from "node:fs";
import { basename, join, sep } from "node:path";

export const FRESH_MS = 10 * 60 * 1000;
/** The loop's own master worktree is re-created by ship-root; leave it be. */
const PROTECTED = new Set(["issue-loop"]);

/** Parse `git worktree list --porcelain`. */
export function parseWorktrees(porcelain) {
  const trees = [];
  for (const block of String(porcelain).split("\n\n")) {
    const lines = block.split("\n").filter(Boolean);
    if (!lines.length) continue;
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path) continue;
    const branch = lines.find((l) => l.startsWith("branch "))?.slice(7);
    trees.push({
      path,
      head: lines.find((l) => l.startsWith("HEAD "))?.slice(5) || null,
      branch: branch ? branch.replace(/^refs\/heads\//, "") : null,
      locked: lines.some((l) => l === "locked" || l.startsWith("locked ")),
      prunable: lines.some(
        (l) => l === "prunable" || l.startsWith("prunable ")
      ),
    });
  }
  return trees;
}

/**
 * facts: {
 *   managed: path prefix of the worktrees the sweep may remove,
 *   current: branch the main checkout has out,
 *   worktrees: [{path, branch, head, locked, prunable, clean, live, fresh, merged}],
 *   branches: [{name, merged}]
 * }
 * Returns {removeWorktrees, deleteBranches, kept}. kept lists everything the
 * sweep left and why, so the owner decides the rest.
 */
export function planSweep(facts) {
  const removeWorktrees = [];
  const kept = [];
  const stillOut = new Set();
  for (const tree of facts.worktrees) {
    if (tree.branch) stillOut.add(tree.branch);
  }
  for (const tree of facts.worktrees) {
    if (!tree.path.startsWith(facts.managed + sep)) continue;
    const name = basename(tree.path);
    const hold = (reason) => {
      kept.push({
        type: "worktree",
        name: tree.branch || name,
        path: tree.path,
        reason,
      });
    };
    if (PROTECTED.has(name)) continue;
    if (tree.locked) hold("locked");
    else if (tree.prunable)
      continue; // `git worktree prune` clears it
    else if (!tree.merged) hold("has commits origin/master lacks");
    else if (!tree.clean) hold("has uncommitted or untracked files");
    else if (tree.live) hold("a process is running in it");
    else if (tree.fresh) hold("changed in the last 10 minutes");
    else {
      removeWorktrees.push({ path: tree.path, branch: tree.branch });
      if (tree.branch) stillOut.delete(tree.branch);
    }
  }
  const deleteBranches = [];
  for (const branch of facts.branches) {
    if (branch.name === "master" || branch.name === facts.current) continue;
    if (stillOut.has(branch.name)) continue; // a worktree holds it; it is listed above

    if (branch.merged) deleteBranches.push(branch.name);
    else
      kept.push({
        type: "branch",
        name: branch.name,
        reason: "has commits origin/master lacks",
      });
  }
  return { removeWorktrees, deleteBranches, kept };
}

/** Pids whose working directory is inside `dir`. Unreadable pids are skipped. */
export function pidsIn(dir, procRoot = "/proc", self = process.pid) {
  const pids = [];
  let entries = [];
  try {
    entries = readdirSync(procRoot).filter((n) => /^\d+$/.test(n));
  } catch {
    return pids;
  }
  for (const pid of entries) {
    if (Number(pid) === self) continue;
    try {
      const cwd = readlinkSync(join(procRoot, pid, "cwd"));
      if (cwd === dir || cwd.startsWith(dir + sep)) pids.push(Number(pid));
    } catch {
      // Another user's process, or one that just exited.
    }
  }
  return pids;
}

/** True when every commit of `ref` is in `base`, by hash or by patch. */
export function isMerged(run, ref, base = "origin/master", cwd) {
  const ahead = run(["rev-list", "--count", `${base}..${ref}`], { cwd }).trim();
  if (ahead === "0") return true;
  const cherry = run(["cherry", base, ref], { cwd });
  return !cherry.split("\n").some((line) => line.startsWith("+"));
}

/** Read git and /proc into the facts planSweep wants. `run(args, {cwd})` runs git. */
export function collectSweepFacts(run, root, now = Date.now()) {
  const managed = join(root, ".claude", "worktrees");
  const worktrees = parseWorktrees(
    run(["worktree", "list", "--porcelain"], { cwd: root })
  ).map((tree) => {
    const out = {
      ...tree,
      clean: false,
      live: false,
      fresh: false,
      merged: false,
    };
    if (!tree.path.startsWith(managed + sep) || tree.prunable) return out;
    try {
      out.merged = isMerged(run, tree.head, "origin/master", root);
      out.clean =
        run(["status", "--porcelain"], { cwd: tree.path }).trim() === "";
      out.live = pidsIn(tree.path).length > 0;
      out.fresh = now - statSync(tree.path).mtimeMs < FRESH_MS;
    } catch {
      out.clean = false; // unreadable: keep it
    }
    return out;
  });
  const names = run(
    ["for-each-ref", "--format=%(refname:short)", "refs/heads"],
    { cwd: root }
  )
    .split("\n")
    .filter(Boolean);
  const branches = names.map((name) => ({
    name,
    merged: isMerged(run, name, "origin/master", root),
  }));
  const current = run(["branch", "--show-current"], { cwd: root }).trim();
  return { managed, current, worktrees, branches };
}

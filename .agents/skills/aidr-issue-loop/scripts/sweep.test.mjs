import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseWorktrees, pidsIn, planSweep } from "./sweep.mjs";

const M = "/r/.claude/worktrees";
const tree = (name, over = {}) => ({
  path: `${M}/${name}`,
  branch: `feat/${name}`,
  head: "abc",
  locked: false,
  prunable: false,
  clean: true,
  live: false,
  fresh: false,
  merged: true,
  ...over,
});
const facts = (worktrees, branches, current = "master") => ({
  managed: M,
  current,
  worktrees,
  branches,
});

test("a finished worktree and its merged branch go; an unmerged branch stays and is listed", () => {
  const plan = planSweep(
    facts(
      [tree("done")],
      [
        { name: "master", merged: true },
        { name: "feat/done", merged: true },
        { name: "feat/old", merged: true },
        { name: "feat/wip", merged: false },
      ]
    )
  );
  assert.deepEqual(
    plan.removeWorktrees.map((t) => t.branch),
    ["feat/done"]
  );
  assert.deepEqual(plan.deleteBranches, ["feat/done", "feat/old"]);
  assert.deepEqual(plan.kept, [
    {
      type: "branch",
      name: "feat/wip",
      reason: "has commits origin/master lacks",
    },
  ]);
});

test("work master lacks is never removed: unpushed commits, dirty tree, live process, fresh, locked", () => {
  const trees = [
    tree("unmerged", { merged: false }),
    tree("dirty", { clean: false }),
    tree("live", { live: true }),
    tree("fresh", { fresh: true }),
    tree("locked", { locked: true }),
  ];
  const plan = planSweep(
    facts(
      trees,
      trees.map((t) => ({ name: t.branch, merged: t.merged }))
    )
  );
  assert.deepEqual(plan.removeWorktrees, []);
  // A kept worktree keeps its branch checked out, merged or not.
  assert.deepEqual(plan.deleteBranches, []);
  assert.equal(plan.kept.filter((k) => k.type === "worktree").length, 5);
});

test("the master branch, the checked-out branch, the loop's worktree and outside worktrees are untouched", () => {
  const plan = planSweep(
    facts(
      [
        tree("issue-loop", { branch: null }),
        { ...tree("desk"), path: "/home/x/.herdr/worktrees/aidr/desk" },
      ],
      [
        { name: "master", merged: true },
        { name: "feat/here", merged: true },
        { name: "feat/desk", merged: true },
      ],
      "feat/here"
    )
  );
  assert.deepEqual(plan.removeWorktrees, []);
  assert.deepEqual(plan.deleteBranches, []);
});

test("parseWorktrees reads branch, detached, locked and prunable blocks", () => {
  const trees = parseWorktrees(
    [
      "worktree /r\nHEAD aaa\nbranch refs/heads/master",
      "worktree /r/w\nHEAD bbb\ndetached\nlocked why",
      "worktree /r/gone\nHEAD ccc\nbranch refs/heads/x\nprunable gitdir missing",
    ].join("\n\n") + "\n"
  );
  assert.equal(trees[0].branch, "master");
  assert.equal(trees[1].branch, null);
  assert.equal(trees[1].locked, true);
  assert.equal(trees[2].prunable, true);
});

test("pidsIn finds a process whose cwd is inside the directory and skips self", () => {
  const proc = mkdtempSync(join(tmpdir(), "proc-"));
  for (const [pid, cwd] of [
    ["11", "/r/w/sub"],
    ["12", "/r/other"],
    ["13", "/r/w"],
    ["14", "/r/wx"],
  ]) {
    mkdirSync(join(proc, pid));
    symlinkSync(cwd, join(proc, pid, "cwd"));
  }
  writeFileSync(join(proc, "self"), "");
  assert.deepEqual(pidsIn("/r/w", proc, 13), [11]);
  assert.deepEqual(pidsIn("/r/w", proc, 999).sort(), [11, 13]);
});

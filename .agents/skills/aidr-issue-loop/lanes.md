# aidr lanes (herdr-desk job `local:lanes`)

You run unattended, woken by the watch in `.herdr-desk.json`. Every 15 minutes it runs `node .agents/skills/aidr-issue-loop/scripts/issue-loop.mjs lanes`, which spends no tokens. It lists `feat/*` branches that carry a patch master lacks, files `[lane-red <branch>]` issues for red ones, and prints one event per lane that is idle for 30 minutes and ready to ship. It skips stale lanes (over 3 days), lanes with no common history, lanes that look already landed, and the branches in `scripts/lanes-hold.txt`.

Each event has `branch`, `action` (`ship` or `verify-ios`), `ci`, and `dryRun`.

## Dry run

When an event has `"dryRun": true`, change nothing. For each event write one line to `changes.md`: the branch, the action, and the commands you would run. Do not run `pnpm ship`, `gh issue`, or the iOS drive. Send no notification. The flip to live is in SKILL.md, "Lanes and releases".

## Live

Take the events oldest first, one at a time. Do the next only after the previous one passed.

1. `R=$(node $L/issue-loop.mjs ship-root)` with `L=.agents/skills/aidr-issue-loop/scripts`. If it refuses, stop and report it; never borrow another checkout.
2. `verify-ios` events only: `VERIFY_IOS_BRANCH=<branch> .agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive`. The branch must be named `feat/ios-*`. A red run, or any other name, is a failed lane: step 5.
3. `(cd "$R" && pnpm install --frozen-lockfile --prefer-offline && pnpm ship <branch>)`. If it fails (conflict, biome, types, tests): `git -C "$R" reset -q --keep origin/master`, then step 5. Two lanes that touch one file merge one at a time: the second one conflicts and is reported, which is correct.
4. Wait for CI, the deploy and the live smoke exactly as `SKILL.md` Run step 6.3 to 6.6 says. On a red run or a failed smoke, revert at once as step 6.6 says, run step 5 with the evidence, and **stop shipping for this run**.
5. A lane that could not ship: `node $L/issue-loop.mjs lane-fail <branch> "<one line: what failed, with the run or log path>"`. Leave the branch and its worktree alone.
6. Release master: `git -C "$R" switch --detach`.
7. After the last event: `node $L/issue-loop.mjs sweep`, then one `node $L/issue-loop.mjs notify "<message>"` naming each branch shipped or blocked. A failed notice goes in `changes.md`; it must not fail the run.

## Never

- Merge or approve any PR. Lanes land with `pnpm ship` on master and open no PR.
- Write to remote D1, run `pnpm sync-env`, set secrets, or deploy by hand.
- Ship a branch that is not in an event, or one that is newer than its event's commit.
- Edit `scripts/lanes-hold.txt`: those branches wait for the owner.

Write `changes.md` in the run folder: each event, what you did, links to the commit and runs, and every step that failed or was skipped.

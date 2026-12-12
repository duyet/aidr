---

name: aidr-issue-loop
description: Pull aidr problems into deduped GitHub issues (TestFlight crashes, tester feedback, failed App Store builds, red master CI), triage which are safe to fix unattended, fix each with a headless Claude run in its own worktree, land green fixes on master with pnpm ship, close the issue with the commit, and revert when master CI or the live smoke fails. Use when herdr-desk runs the `local:issue-loop` job, or when asked to "run the issue loop", "work the auto-fix issues" or "file tickets from TestFlight / CI".
---

# aidr issue loop

One loop: **intake → triage → fix → ship → close or revert → notify**. It runs unattended from herdr-desk every two hours, so every step is safe to repeat. Intake also runs without a machine in `.github/workflows/issue-intake.yml` (intake only: no LLM, no fixes, no merges).

```bash
L=.agents/skills/aidr-issue-loop/scripts
node $L/issue-loop.mjs intake [--dry-run]   # file or update deduped issues
node $L/issue-loop.mjs monitor [--dry-run]  # intake + live smoke; NDJSON events for the local:monitor watch
node $L/issue-loop.mjs queue --limit 3      # {ready, triage} as JSON
$L/fix <n>                                  # headless Claude fix on fix/issue-<n>, one JSON line
node $L/issue-loop.mjs guard fix/issue-<n>  # exit 1 on a forbidden path or a big diff
node $L/issue-loop.mjs ship-root            # the loop's own master worktree, synced
node $L/issue-loop.mjs notify "<message>"   # one herdr-desk notice
node $L/issue-loop.mjs sweep [--dry-run]    # delete merged local branches, remove finished worktrees, list the rest
node $L/issue-loop.mjs lanes [--dry-run]    # feat/* lanes: issues for red ones, NDJSON for the ones to ship
node $L/issue-loop.mjs lane-fail <branch> "<why>"  # issue for a lane that could not ship
node $L/issue-loop.mjs release [--dry-run]  # merge the iOS release PR when allowed; report missing web pages
```

`DRY_RUN=1` turns every intake write and the notice into a printed line. Tests: `node --test $L/issue-loop.test.mjs`.

## Who owns what

| Source                                                                     | Filed by                                                                                              | Title key                                                                                                                                                     |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bugsink errors                                                             | `bugsink-triage` skill (`local:bugsink`)                                                              | `[bugsink AIDR-n]`                                                                                                                                            |
| Worker health alerts                                                       | the Worker (`owner-alerts.ts`)                                                                        | label `aidr-alert`                                                                                                                                            |
| TestFlight crashes                                                         | intake                                                                                                | `[testflight-crash <frame hash>]`                                                                                                                             |
| TestFlight tester feedback                                                 | intake                                                                                                | `[testflight-feedback <submission>]`                                                                                                                          |
| App Store build FAILED/INVALID                                             | intake, and `ios.yml` after an upload                                                                 | `[testflight-upload <build>]`                                                                                                                                 |
| Red push run on master (CI, Deploy Web Worker, Validate, ios, Secret scan) | intake; it closes the issue when the workflow is green again                                          | `[ci-failure <workflow>]`                                                                                                                                     |
| `/api/health` not ok, or `verify-aidr doctor` red                          | `monitor` (herdr-desk `local:monitor`, every 30 min); it closes the issue when the check passes again | `[live-smoke health]`, `[live-smoke doctor]`, `[live-smoke deploy-lag]` (a code change older than an hour that no green `Deploy Web Worker` run has deployed) |

The title key is the dedupe key. Never change it. Intake matches keys exactly against every issue, open and closed, so it never files a second issue for one finding.

Labels: `source:*` and `area:*` from intake. `auto-fix` (the loop may fix and ship it), `auto-fix:wip` (claimed by a run), `auto-fix:failed` (one fix was reverted) and `needs-owner` (the loop skips it) come from this skill. `desk:github-issues` skips `auto-fix` issues, so two desks never fix one issue.

## Run

Write `changes.md` in the run folder as you go. Wrap every network or long command in `timeout`.

1. **Intake.** Load the App Store Connect key if this machine has one (`set -a; . ./.env.local; set +a` from the main checkout; it needs `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY_P8`, `ASC_KEY_PATH` or `ASC_KEY_P8_PATH`). Then `node $L/issue-loop.mjs intake`. A missing key skips the TestFlight sources with one line, and that is fine. A non-zero exit means a source failed: note it and go on.

2. **Triage.** `node $L/issue-loop.mjs queue --limit 3`. For each issue in `triage`, read it (`gh issue view <n> --comments`) and label it once:
   - `auto-fix` only when all hold: the cause is in this repo's code; the fix is small (the guard caps it at 12 files and 400 lines); a test can show it; and it needs none of: a D1 migration or remote D1 write, a secret, `wrangler.toml` or a model chain, ranking, scoring, clustering or prompts (those need the `algorithm.ts` entry rule and an owner), release-please, a deploy workflow, or a product decision.
   - `needs-owner` otherwise, with one comment that says what decision or access is missing. Provider outages, quota and Bugsink ops or health-alert issues are `needs-owner`: a code change does not fix someone else's outage.
     Run `queue` again after labelling.

3. **Claim.** For each `ready` issue (at most 3): `gh issue edit <n> --add-label auto-fix:wip`. A `ready` issue that already has `auto-fix:wip` is left from an earlier run. `fix` reuses its branch when it has a commit.

4. **Fix.** `printf '%s\n' <n>... | xargs -P 2 -I{} $L/fix {}`. Two at a time keeps memory in bounds. Each child gets `fix-brief.md`. It commits once on `fix/issue-<n>` and never pushes. Read each JSON line:
   - `commits: 0` or a `BLOCKED` result: comment the reason from the log on the issue, swap `auto-fix` and `auto-fix:wip` for `needs-owner`, then remove the worktree and branch (step 7).
   - `guard` other than `… ok`: same as blocked. Quote the guard lines in the comment.

5. **Check what `pnpm ship` does not.** `ship.sh` runs biome, web types and `vitest related`, and extension tests. In the fix worktree also run:
   - `node --test` for any changed `.mjs` with a sibling `.test.mjs`;
   - for `apps/ios/**`: `VERIFY_IOS_BRANCH=feat/ios-issue-<n> .agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive` (ios.yml runs on `feat/ios-*`). Delete that remote branch afterwards. A red run means blocked.
   - for a perf issue (a `report: Perf compare and budgets` failure, or a fix that claims to be faster): `drive` runs no perf job on a branch push. Also run `verify-aidr-ios perf feat/ios-issue-<n>`, end this run, and on the next run `verify-aidr-ios perf-compare <run-id>`. Ship only when the metric is under budget and below the master median that `compare.md` prints. Over budget again, or within runner noise, means blocked: comment the numbers and swap to `needs-owner`, since the budget is then the owner's call.

6. **Ship, one fix at a time, worst first.**
   1. `R=$(node $L/issue-loop.mjs ship-root)`. It refuses when another checkout holds `master` or local master has unpushed commits. Then stop shipping and report it; never borrow another checkout.
   2. `(cd "$R" && pnpm install --frozen-lockfile --prefer-offline && pnpm ship fix/issue-<n>)`. If it fails, run `git -C "$R" reset -q --keep origin/master`, then treat the fix as blocked (step 4) and go to the next.
   3. `sha=$(git -C "$R" rev-parse HEAD)`. Wait for that commit's runs: `gh run list -R duyet/aidr -c $sha --json databaseId,name,status,conclusion`. Allow up to 5 minutes for them to appear, then `gh run watch <id> --exit-status` for each, CI first.
   4. When `Deploy Web Worker` ran, wait 3 minutes after it succeeds (the old Worker keeps serving for a while). Then `curl -fsS https://aidr.today/api/health | jq -e '.status == "ok"'`, `.agents/skills/verify-aidr/bin/verify-aidr doctor`, and `verify-aidr drive <feature>` for the surface the fix touched.
   5. **Pass:** `gh issue comment <n> --body "Fixed in <sha> (https://github.com/duyet/aidr/commit/<sha>). CI <run url> green; live smoke passed."`, then `gh issue close <n> --reason completed` and remove the `auto-fix`, `auto-fix:wip` and `auto-fix:failed` labels.
   6. **Fail (any run red or any smoke check fails): revert at once.** In `$R`: `git revert --no-edit -m 1 <sha>` when `<sha>` is a merge commit, else `git revert --no-edit <sha>`. Then `pnpm ship` and watch its runs the same way. Comment the failing evidence on the issue and remove `auto-fix:wip`. If the issue already has `auto-fix:failed`, swap `auto-fix` for `needs-owner`; otherwise add `auto-fix:failed`, and the next run tries once more. **Stop shipping for this run.** Leave the other fix branches for the next run.

7. **Clean up**, whether shipping passed, failed or never started:
   - Release master: `git -C "$R" switch --detach`. The loop's worktree holds `master` only during a run; left attached, it blocks everyone else from checking out master.
   - For each finished fix: `git worktree remove <worktree>`, `git branch -D fix/issue-<n>`, and delete `<worktree>.log`. Keep the branch and worktree of a fix you did not get to ship.
   - Then `node $L/issue-loop.mjs sweep`. It deletes local branches and removes worktrees under `.claude/worktrees` whose commits (or equivalent patches) are all in origin/master, and only when the tree is clean, no process runs in it and it did not change in the last 10 minutes. It prints every worktree and branch it kept. Deleting those is the owner's call.

8. **Notify once**, only when something changed (an issue filed, a fix shipped or reverted, an issue sent to the owner): `node $L/issue-loop.mjs notify "<message>"`. A failed notice goes in `changes.md`; it must not fail the run.

   ```
   🔁 aidr issue loop: 2 filed, 1 shipped, 1 to owner
   • #1210 [ci-failure ci] → fixed in 1a2b3c4 ✅ CI + smoke
   • #1205 [testflight-crash 9f…] → reverted ❌ (Deploy Web Worker red)
   • #1144 → needs-owner (provider outage)
   ```

## Lanes and releases

Two more desk jobs reuse this script. Both start in dry run and merge nothing until the owner flips them.

| Job                                 | Playbook         | Does                                                                                                                                                                                           | Dry run is set in                          |
| ----------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `local:lanes` (watch, 15 min)       | `lanes.md`       | Ships `feat/*` lanes that are green (or have no CI) and idle 30 minutes through `pnpm ship`; files `[lane-red <branch>]` for a red lane and `[lane-fail <branch>]` for one that could not ship | `"DRY_RUN=1"` in the job's `watch.command` |
| `local:store-shots` (watch, 15 min) | `store-shots.md` | `verify-aidr-ios shots --watch` dispatches the App Store capture once a day when the live edition passes, and wakes the agent only for a green capture to review; it never uploads             | `"extra": "UPLOAD=0"` on the job           |
| `local:release` (daily 02:30)       | `release.md`     | Merges the open `chore(ios): release` PR when ios.yml is green on master and a feat, fix or perf (ios) commit exists since the last `ios-v*` tag; reports `web-v*` tags with no release page   | `"extra": "DRY_RUN=1"` on the job          |

**Flip to live** by editing `.herdr-desk.json`: delete the `"DRY_RUN=1",` line from the `local:lanes` `watch.command` (its events then carry `dryRun: false`), and change `local:release`'s `"extra"` to `"DRY_RUN=0"`. Run `DRY_RUN=1 node $L/issue-loop.mjs lanes` and `release` by hand first and read the output. `lanes` only considers a `feat/*` branch that is under 3 days old, shares history with origin/master and has no commit subject already in master; `scripts/lanes-hold.txt` lists branches it must never touch.

The release job has one merge path, `writer().mergeIosRelease`, and it throws for every PR except the iOS release-please PR (branch `release-please--branches--master--components--ios`, title `chore(ios): release x.y.z`). It never merges web, extension, email or `chore(main)` release PRs.

## Never

- Merge, approve or update any PR. The loop lands work with `pnpm ship` on master and opens no PR, and release-please PRs are the owner's.
- Write to remote D1, run `pnpm sync-env`, set secrets, or deploy by hand. Pushing master is the deploy.
- Fix a Bugsink, health-alert or ops issue that triage did not label `auto-fix`.
- Ship a branch whose guard failed, or more than one fix before the previous one passed CI and the smoke.

## Report

End `changes.md` with: each issue touched, what happened, links (issue, commit, runs), what was skipped and why, and every step that failed or was skipped.

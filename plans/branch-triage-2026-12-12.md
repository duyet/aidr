# Branch and worktree triage, 2026-12-12

Status (2026-12-14, ecb98a80): OWNER-ONLY. Remaining actions are branch deletion, keep-or-discard of dirty worktrees and merge decisions; several triage rows are stale (see items).

Item status (2026-12-14):

- OWNER-ONLY: chore/new-cf-account: 4f6af511 unmerged; `wrangler.toml:2` is still 7df185a1; needs a deploy decision.
- SUPERSEDED: desk/local-issue-loop--topics-ios: role presets are on master (`ReaderRole`, #1334 5b44737a); deleting the branch is owner-only.
- SUPERSEDED: feat/919-jev-kind: `apps/web/scripts/kind-eval.ts` is on master via fbc0d213 (feat/919-jev-kind-2).
- OWNER-ONLY: feat/importance-anchors and r2, r3 variants: ranking prompt change reverted by #831; pick one or drop; an `algorithm.ts` entry if shipped.
- OWNER-ONLY: feat/ios-prefs-sync: unmerged, conflicts in 12+ iOS files; waits on the App Privacy label decision; its migration takes the next free number at merge time.
- OWNER-ONLY: feat/telegram-video-media and perf/issue-141-preview-baseline: 285 commits on pre-rewrite history; mine or abandon.
- DONE: feat/video-ios-launch: 0 commits ahead of origin/master; `videos/promo-ios-launch` is on master; the plan's "clean merge" is stale. Deleting the branch is owner-only.
- SUPERSEDED: fix/vi-term-rules: master merged fix/vi-term-rules-2 (fa94aa5f) and 4c7714fd, b9eb620a; "needs rework" is stale.
- OWNER-ONLY: Class A (about 181 merged local branches), Class B and backup/* branches: deletion is owner-only.
- OWNER-ONLY: Dirty worktrees (ios-papers-models, ios-phase0 x2, ios-story-tabs x2, ios-fb-modes): keep or discard; feat/ios-phase0 is unmerged (129 files) and overlaps iOS items 001, 007, 009, 010.
- OWNER-ONLY: renovate and release-please branches: an agent never merges release-please; renovate/all-non-major still on origin.

Reference points: classification ran against origin/master 5b44737a (merge-tree and apply checks). The lead pushed up to fe8a8866 while this ran; the C merge facts below were re-run against fe8a8866. Migrations on master: 0001 to 0094 (0093_story_summaries and 0094_reader_reports have landed).

Skipped as instructed: lanes (chore/no-comments-2026-12, chore/no-prose-2026-12, quality/content-audit, feat/summary-lengths, feat/reader-reports, fix/edition-pictures, fix/release-notes-plain), release-please--* (4), renovate/* (2).
Skipped release-please branches (never merged by us): release-please--branches--master--components--aidr, release-please--branches--master--components--email, release-please--branches--master--components--ios, release-please--branches--master--components--web
Renovate branches (report only): renovate/all-non-major, renovate/pnpm

Classes: A merged (content already in master), B superseded, C live.
Proof column: "ancestor" = tip is in origin/master history; "tree-equal" = git merge-tree --write-tree of the branch into master equals master's tree; "cherry" = git cherry shows no "+" commit; "PR #N" = the branch tip commit belongs to a merged PR with base master (GitHub commits/<sha>/pulls); "A (by subject)" = weaker, matched by commit subject only. Merged-PR proof is not trusted for a PR that was later reverted (#813, reverted by #831, moved to C).

## Class C: live work not in master (11), the part that matters

### chore/new-cf-account

- last commit: 2026-10-28; refs: local:4f6af511 origin:4f6af511
- recommendation: **owner decision**
- Repoints deploy to Cloudflare account 18bb51be (AI;DR). Master wrangler.toml says 7df185a1 (AnyRouter account). #1090 closed unmerged. Conflicts in apps/web/wrangler.toml. Do NOT ship before a deploy.
- merge onto origin/master fe8a8866: MERGE conflict: apps/web/README.md apps/web/wrangler.toml
- files touched: 10 apps/web/scripts(3) .github/workflows/migrate-d1.yml(1) .github/workflows/deploy-web.yml(1) apps/web/wrangler.toml(1) apps/web/worker(1)
- migrations: none

### desk/local-issue-loop--topics-ios

- last commit: 2026-12-12; refs: local:91814989 origin:91814989
- recommendation: **ship after owner confirms**
- Adds role presets (ReaderRole enum, presets per role) and title-matching for interests on top of the topics UI that master already has from #1334. Role presets are not in master. Clean merge, iOS only, no migration. The herdr desk loop merged master into it today, so it is live; ask before touching it.
- merge onto origin/master fe8a8866: MERGE clean
- files touched: 6 apps/ios/AIDRKitTests(2) apps/ios/DESIGN.md(1) apps/ios/AIDRUITests(1) apps/ios/AIDRKit(1) apps/ios/AIDR(1)
- migrations: none

### feat/919-jev-kind

- last commit: 2026-10-16; refs: local:a749bd37 origin:a749bd37
- recommendation: **ship**
- Frozen dev/held-out split plus kind-eval.ts script and test for issue #919 (still open). Eval tooling only, no worker runtime change. Clean merge, no migration.
- merge onto origin/master fe8a8866: MERGE clean
- files touched: 3 apps/web/scripts(2) apps/web/worker(1)
- migrations: none

### feat/importance-anchors

- last commit: 2026-10-16; refs: local:2482e9a2
- recommendation: **owner decision**
- Rewrites importance bands (model releases, deals, incidental-AI at 4-6). #813 did the same and was reverted by #831 on 2026-10-16. Ranking prompt change: needs an algorithm.ts EN+VI entry if shipped. Clean merge.
- merge onto origin/master fe8a8866: MERGE clean
- files touched: 3 apps/web/worker(1) apps/web/scripts(1) apps/web/ALGORITHM.md(1)
- migrations: none

### feat/ios-prefs-sync

- last commit: 2026-12-12; refs: local:c0513ce1 origin:c0513ce1
- recommendation: **needs rework**
- Account-synced reader prefs (PrefsSync, PrefsClient, user_prefs table, worker/user-prefs.ts). Two of its four commits (ba3f0ea7, 17d7ea53) are already in master as #1334; the two real ones are 4656b930 and c0513ce1. Conflicts in 12+ iOS files. Adds migration 0091_user_prefs.sql: master now has 0091 to 0094 (0093_story_summaries and 0094_reader_reports have landed), so renumber to 0095 or later. A worktree on it exists (agent-a43097a4).
- merge onto origin/master fe8a8866: MERGE conflict: apps/ios/AIDR/Onboarding/OnboardingFlow.swift apps/ios/AIDR/Settings/InterestsSettingsScreen.swift apps/ios/AIDR/Today/DigestSection.swift apps/ios/AIDR/Today/MoreSection.swift apps/ios/AIDR/Today/RankedSection.swift apps/ios/AIDR/Today/TodayView.swift apps/ios/AIDR/Today/TopicMenu.swift apps/ios/AIDRKit/Sources/AIDRKit/ReaderInterest.swift apps/ios/AIDRKit/Sources/AIDRKit/ReaderPrefs.swift apps/ios/AIDRKit/Sources/AIDRKit/TodayModel.swift apps/ios/AIDRKit/Sources/AIDRKit/TodayMore.swift apps/ios/AIDRKitTests/ReaderPrefsTests.swift apps/ios/AIDRKitTests/TodayModelTests.swift apps/ios/AIDRUITests/AppDriver.swift apps/ios/AIDRUITests/InteractionTests.swift apps/ios/AIDRUITests/OnboardingJourneyTests.swift apps/ios/AIDRUITests/TodayJourneyTests.swift apps/ios/AppStore/metadata.en.md apps/ios/AppStore/metadata.vi.md apps/ios/DESIGN.md
- files touched: 54 apps/ios/AIDR(16) apps/ios/AIDRKit(8) apps/ios/AIDRKitTests(7) apps/web/src(6) apps/ios/AIDRUITests(6)
- migrations: apps/web/migrations/0091_user_prefs.sql

### feat/telegram-video-media

- last commit: 2026-09-27; refs: local:5bfc4130
- recommendation: **owner decision (likely abandon)**
- Sept 27 "wip: preserve uncommitted work" snapshot on pre-rewrite history (master root commit is 2026-10-03). Adds media-probe.ts and notify/telegram-media.ts (~2.6k lines) that master does not have; the patch no longer applies to master. Cannot be merged, only mined.
- merge onto origin/master fe8a8866: UNRELATED
-

### feat/video-ios-launch

- last commit: 2026-12-05; refs: local:4482c722 origin:4482c722
- recommendation: **owner decision**
- iPhone launch film project: videos/promo-ios-launch, 227 files, ~19 MB, +12k lines, 2 commits (Dec 4-5). Merges cleanly. Only a size/repo-bloat call; no code risk. Needs the aidr-release film flow to publish.
- merge onto origin/master fe8a8866: MERGE clean
- files touched: 227 videos/promo-ios-launch/assets(130) videos/promo-ios-launch/cuts(48) videos/promo-ios-launch/scripts(20) videos/promo-ios-launch/data(11) videos/promo-ios-launch/vi-9x16(3)
- migrations: none

### fix/vi-term-rules

- last commit: 2026-10-16; refs: local:82187116
- recommendation: **needs rework**
- VI draft-check rules (non-Vietnamese words, reasoning/autonomy calques, NFD output) plus translation-eval counters. Master has none of these rules. Conflicts in 8 files (translation-draft-check.ts, translation-terms.ts, llm.ts, ALGORITHM.md ...). Changes a translation gate, so it needs an algorithm.ts entry.
- merge onto origin/master fe8a8866: MERGE conflict: .agents/skills/aidr-vi-translation/SKILL.md apps/web/ALGORITHM.md apps/web/scripts/translation-eval.ts apps/web/worker/**tests**/translation-draft-check.test.ts apps/web/worker/llm.ts apps/web/worker/translation-draft-check.ts apps/web/worker/translation-knowledge.ts apps/web/worker/translation-terms.ts
- files touched: 13 apps/web/worker(10) apps/web/scripts(1) apps/web/ALGORITHM.md(1) .agents/skills/aidr-vi-translation(1)
- migrations: none

### importance-anchors-r2

- last commit: 2026-10-16; refs: local:07992fbe
- recommendation: **owner decision**
- Variant of feat/importance-anchors. Its only "merged" proof is #813, which #831 reverted on 2026-10-16, so it is not in master.
- merge onto origin/master fe8a8866: MERGE conflict: apps/web/worker/**tests**/importance-rubric.test.ts apps/web/worker/importance-rubric.ts apps/web/worker/llm.ts
- files touched: 5 apps/web/worker(3) apps/web/scripts(1) apps/web/ALGORITHM.md(1)
- migrations: none

### importance-anchors-r3

- last commit: 2026-10-16; refs: local:e6b7d09f
- recommendation: **owner decision**
- Variant of feat/importance-anchors (keeps a leading lab first consumer device at 7). Only proof was #813, reverted by #831.
- merge onto origin/master fe8a8866: MERGE conflict: apps/web/worker/**tests**/importance-rubric.test.ts apps/web/worker/importance-rubric.ts apps/web/worker/llm.ts
- files touched: 5 apps/web/worker(3) apps/web/scripts(1) apps/web/ALGORITHM.md(1)
- migrations: none

### perf/issue-141-preview-baseline

- last commit: 2026-09-27; refs: local:8740f6f2
- recommendation: **owner decision (likely abandon)**
- Sept 27 wip snapshot on pre-rewrite history. Adds check-preview-budget.ts and subscribe-perf.ts (not in master) and edits DeliverPage, which master rewrote. Patch does not apply.
- merge onto origin/master fe8a8866: UNRELATED
-

### Not C, but look at

- Dirty worktrees hold staged work that is not in master; see "Worktrees" below.
- /tmp/claude-1000/s/527351793404/scratchpad/aidrwt (branch feat/ios-asc-submit, 23a4a174) is outside the paths I was told to clean; untouched.

## Class C (11)

| branch                            | refs                           | last commit | evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------- | ------------------------------ | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| chore/new-cf-account              | local:4f6af511 origin:4f6af511 | 2026-10-28  | owner decision: Repoints deploy to Cloudflare account 18bb51be (AI;DR). Master wrangler.toml says 7df185a1 (AnyRouter account). #1090 closed unmerged. Conflicts in apps/web/wrangler.toml. Do NOT ship before a deploy.                                                                                                                                                                                                                                              |
| desk/local-issue-loop--topics-ios | local:91814989 origin:91814989 | 2026-12-12  | ship after owner confirms: Adds role presets (ReaderRole enum, presets per role) and title-matching for interests on top of the topics UI that master already has from #1334. Role presets are not in master. Clean merge, iOS only, no migration. The herdr desk loop merged master into it today, so it is live; ask before touching it.                                                                                                                            |
| feat/919-jev-kind                 | local:a749bd37 origin:a749bd37 | 2026-10-16  | ship: Frozen dev/held-out split plus kind-eval.ts script and test for issue #919 (still open). Eval tooling only, no worker runtime change. Clean merge, no migration.                                                                                                                                                                                                                                                                                                |
| feat/importance-anchors           | local:2482e9a2                 | 2026-10-16  | owner decision: Rewrites importance bands (model releases, deals, incidental-AI at 4-6). #813 did the same and was reverted by #831 on 2026-10-16. Ranking prompt change: needs an algorithm.ts EN+VI entry if shipped. Clean merge.                                                                                                                                                                                                                                  |
| feat/ios-prefs-sync               | local:c0513ce1 origin:c0513ce1 | 2026-12-12  | needs rework: Account-synced reader prefs (PrefsSync, PrefsClient, user_prefs table, worker/user-prefs.ts). Two of its four commits (ba3f0ea7, 17d7ea53) are already in master as #1334; the two real ones are 4656b930 and c0513ce1. Conflicts in 12+ iOS files. Adds migration 0091_user_prefs.sql: master now has 0091 to 0094 (0093_story_summaries and 0094_reader_reports have landed), so renumber to 0095 or later. A worktree on it exists (agent-a43097a4). |
| feat/telegram-video-media         | local:5bfc4130                 | 2026-09-27  | owner decision (likely abandon): Sept 27 "wip: preserve uncommitted work" snapshot on pre-rewrite history (master root commit is 2026-10-03). Adds media-probe.ts and notify/telegram-media.ts (~2.6k lines) that master does not have; the patch no longer applies to master. Cannot be merged, only mined.                                                                                                                                                          |
| feat/video-ios-launch             | local:4482c722 origin:4482c722 | 2026-12-05  | owner decision: iPhone launch film project: videos/promo-ios-launch, 227 files, ~19 MB, +12k lines, 2 commits (Dec 4-5). Merges cleanly. Only a size/repo-bloat call; no code risk. Needs the aidr-release film flow to publish.                                                                                                                                                                                                                                      |
| fix/vi-term-rules                 | local:82187116                 | 2026-10-16  | needs rework: VI draft-check rules (non-Vietnamese words, reasoning/autonomy calques, NFD output) plus translation-eval counters. Master has none of these rules. Conflicts in 8 files (translation-draft-check.ts, translation-terms.ts, llm.ts, ALGORITHM.md ...). Changes a translation gate, so it needs an algorithm.ts entry.                                                                                                                                   |
| importance-anchors-r2             | local:07992fbe                 | 2026-10-16  | owner decision: Variant of feat/importance-anchors. Its only "merged" proof is #813, which #831 reverted on 2026-10-16, so it is not in master.                                                                                                                                                                                                                                                                                                                       |
| importance-anchors-r3             | local:e6b7d09f                 | 2026-10-16  | owner decision: Variant of feat/importance-anchors (keeps a leading lab first consumer device at 7). Only proof was #813, reverted by #831.                                                                                                                                                                                                                                                                                                                           |
| perf/issue-141-preview-baseline   | local:8740f6f2                 | 2026-09-27  | owner decision (likely abandon): Sept 27 wip snapshot on pre-rewrite history. Adds check-preview-budget.ts and subscribe-perf.ts (not in master) and edits DeliverPage, which master rewrote. Patch does not apply.                                                                                                                                                                                                                                                   |

## Class B (36)

| branch                                   | refs                           | last commit | evidence                                                                                                                                                                            |
| ---------------------------------------- | ------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| backup-pre-rebase                        | local:f10f1461                 | 2026-09-26  | pre-rebase snapshot of Sep 26 (StorySources zero-timestamp fix); history predates the Oct 3 root commit; the fix landed via the squashed history                                    |
| backup/fix-aidr-truncated-pre-rebase     | local:ea8affe5                 | 2026-09-29  | pre-rebase backup, Sep 29 (story summary truncation fix); superseded by the rewritten history                                                                                       |
| backup/pr160-pre-rebase-07dd2be          | local:07dd2be3                 | 2026-09-25  | pre-rebase backup of PR #160, Sep 25; superseded by the rewritten history                                                                                                           |
| backup/pre-rebase-2                      | local:34befefb                 | 2026-09-29  | pre-rebase backup, Sep 29 (GA4 sync formatting); superseded by the rewritten history                                                                                                |
| chore/llm-chain-drop-dead-hops           | origin:4a50906b                | 2026-10-10  | #539 closed; the dead hops are gone from master chains (only comments mention @preset/aidr)                                                                                         |
| chore/send-en-digest-once                | local:f18efce4                 | 2026-09-29  | one-shot English digest broadcast workflow, Sep 29; one-shot done, workflow deleted by tmp-en-broadcast                                                                             |
| chore/sync-telegram-chat-ids             | local:432a559a                 | 2026-09-29  | wrangler bump to 4.143.0 on a pre-rewrite base; master is far past that version                                                                                                     |
| ci/topics-1325                           | origin:4004effc                | 2026-12-11  | CI integration branch: web topics (#1325) is in master, its iOS commits match master by subject, and the one role-presets commit is tracked under desk/local-issue-loop--topics-ios |
| ci/topics-ios                            | origin:91814989                | 2026-12-12  | CI mirror of desk/local-issue-loop--topics-ios (same commit); tracked under that C entry                                                                                            |
| docs/audit-algorithm-decisions           | local:6396b644                 | 2026-10-21  | 4 of 6 doc files already carry these hunks in master; the other 2 were rewritten later                                                                                              |
| docs/ios-timelines                       | local:a9cf48a8 origin:a9cf48a8 | 2026-12-11  | plan superseded: timelines shipped (#1334); master has plans/timeline-modes-2026-12.md                                                                                              |
| docs/marketing-and-copy                  | local:dadfa352                 | 2026-10-21  | docs/marketing/* exist in master; about.tsx and site.ts were rewritten since                                                                                                        |
| feat/aeo                                 | local:a91143d6                 | 2026-09-24  | Sep 24 "always-on Sign in in header"; header was rewritten since; AEO measurement doc is in master                                                                                  |
| feat/ios-kit                             | local:647690f5                 | 2026-11-29  | all 8 files it adds (ContentCache, ContentClient, LossyDecoding...) are in master; the rest was rewritten                                                                           |
| feat/issue-139-jsonld-20260926           | local:38a48c84                 | 2026-09-27  | Sep 27 wip snapshot (jsonld.ts); master emits JSON-LD from src/lib/seo.ts instead                                                                                                   |
| feat/key-sources-inline-20260924-7c4f2a  | local:d7e5569b                 | 2026-09-27  | Sep 27 wip snapshot; StorySources.tsx and publisher-host.ts exist in master, reworked                                                                                               |
| feat/video-pr4-intros                    | local:03e0b450                 | 2026-10-16  | PR4 look/choreography registry landed as #843/#638; looks/ files are in master                                                                                                      |
| feat/video-pr4-sound                     | local:4cc9047e                 | 2026-10-16  | PR4 landed as #843/#638; looks/ files are in master                                                                                                                                 |
| fix/758-unmerge-retag                    | local:3fda0818                 | 2026-10-15  | #772 closed; same issue fixed in master by #774 (tags stories Jev leaves untagged)                                                                                                  |
| fix/clerk-handshake-token                | local:24efc113 origin:24efc113 | 2026-10-14  | #740 closed; master start.ts skips Clerk via isSubscriberTokenRequest                                                                                                               |
| fix/mail-stats-migration-order           | origin:fe4def7d                | 2026-10-16  | #844 closed; master has 0067_mail_daily_stats.sql, 0069 is another migration                                                                                                        |
| fix/weekly-masthead                      | origin:a7272dfa                | 2026-11-09  | #1121 closed; the masthead rework landed as #1133                                                                                                                                   |
| ios-metrics                              | origin:592903dc                | 2026-12-12  | remote-only perf CI run artifacts (68 commits "perf: run N"), unrelated history                                                                                                     |
| perf/daily-render-parallel               | local:625710a2 origin:625710a2 | 2026-10-14  | temporary render-bench workflow; the VI-subtitled daily video it carries is in master (visub.mjs)                                                                                   |
| pr-assets                                | origin:1dd1df20                | 2026-10-21  | screenshots for PR #1022 only, no code                                                                                                                                              |
| pr596                                    | local:ba4e4ebc                 | 2026-10-21  | renovate lockfile regeneration, stale (deps moved on)                                                                                                                               |
| pr616                                    | local:f0279e4c                 | 2026-10-21  | renovate lockfile regeneration, stale (deps moved on)                                                                                                                               |
| pr664                                    | local:62d3a92b                 | 2026-10-14  | health-task-failing alert exists in master (health-task-failing.test.ts); files rewritten since                                                                                     |
| review-assets/daily-video-2026-10-21     | origin:fe71a441                | 2026-10-21  | review frames for one daily video, no code (remote only, unrelated history)                                                                                                         |
| review-assets/daily-video-2026-10-21-fix | origin:fadbd29c                | 2026-10-21  | review assets for one daily video, no code (remote only, unrelated history)                                                                                                         |
| review/pr149                             | local:bac2069d                 | 2026-09-25  | Sep 25 review branch of PR #149 (dangerous query schemes in story-markdown); PR merged, history rewritten                                                                           |
| testflight-now                           | local:8440b657 origin:8440b657 | 2026-11-30  | master ios.yml already uploads with Xcode 27 / iOS 27 SDK                                                                                                                           |
| tmp-en-broadcast                         | local:2f44f7d6                 | 2026-09-29  | Sep 29 tmp branch that deletes the one-shot English broadcast workflow                                                                                                              |
| tmp-telegram-chat-id                     | local:08c797e4                 | 2026-09-29  | Sep 29 tmp branch that deletes the one-shot chat id lookup workflow                                                                                                                 |
| vi-b                                     | local:bc9d5f3b                 | 2026-10-14  | retranslate-source-copy.ts and the VI source-copy rules are in master                                                                                                               |
| wip/layouts-at-build                     | local:6eb549c7                 | 2026-10-14  | master look.mjs has layout pins and the look ledger (#1214)                                                                                                                         |

## Class A (209)

| branch                                   | refs                           | last commit | evidence                                                                                                                 |
| ---------------------------------------- | ------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------ |
| attr-715-known-outlet                    | local:2aca5e4b                 | 2026-10-14  | tip commit is in merged PR #715 (base master)                                                                            |
| attr-followups-715                       | local:5db51549                 | 2026-10-14  | tip commit is in merged PR #715 (base master)                                                                            |
| chore/analytics-registry-align           | local:4e82ebfc                 | 2026-10-14  | PR #732 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| chore/pr165-refresh-20260925             | local:460cb4a0                 | 2026-09-25  | tip commit is in merged PR #165 (base master)                                                                            |
| chore/verify-skills-2026-12              | local:83ad73be origin:83ad73be | 2026-12-12  | tree-equal [snapshot 5b44737a]                                                                                           |
| ci/lint-test-videos                      | local:9219f80e                 | 2026-10-14  | PR #681 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| desk/local-issue-loop--topics-web        | local:c54c5afb origin:c54c5afb | 2026-12-11  | tip commit is in merged PR #1330 (base master)                                                                           |
| docs/marketing                           | local:94e2d59d                 | 2026-10-21  | PR #954 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| docs/quality-loop-and-post-groups        | local:6f469d0f                 | 2026-10-20  | PR #949 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| docs/release-v0.1.16                     | local:2c5c913b                 | 2026-10-22  | PR #1029 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| docs/root-docs-audit                     | local:e774764c                 | 2026-10-21  | PR #966 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| docs/verify-skills                       | origin:87444142                | 2026-12-10  | cherry-none [snapshot 5b44737a]                                                                                          |
| feat/agent-surfaces                      | local:2a0cd760                 | 2026-10-16  | PR #819 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/aidr-launch-2026                    | local:9340c916                 | 2026-10-21  | PR #1012 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| feat/analytics-event-registry            | local:560a63ad                 | 2026-10-14  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| feat/better-telegram-captions            | local:4f52c80f                 | 2026-10-14  | PR #653 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/clerk-return-to-story               | local:eee04bb1                 | 2026-10-16  | PR #878 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/cluster-id-refs                     | local:497c1b2f                 | 2026-10-15  | PR #806 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/daily-video-vi-subtitles            | local:6be3921f                 | 2026-10-14  | tip commit is in merged PR #623 (base master)                                                                            |
| feat/daily-video-vi-subtitles-yt         | local:742a46db                 | 2026-10-14  | tip commit is in merged PR #623 (base master)                                                                            |
| feat/daily-video-watchdog                | local:a8f6192a                 | 2026-10-14  | PR #689 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/day-card-layouts                    | local:aa102511                 | 2026-10-15  | PR #767 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/dedupe-alias-check-digit            | local:b4dc6642                 | 2026-10-16  | PR #824 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/design-foundation                   | local:44da8a84                 | 2026-11-01  | PR #1111 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| feat/ext-events-d1                       | local:34705587                 | 2026-10-16  | PR #840 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/hf-trending-source                  | local:8fa3fbb0                 | 2026-10-16  | PR #814 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/home-redesign                       | local:1bf2c109                 | 2026-11-01  | PR #1113 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| feat/image-coverage-health               | local:b070b5e6                 | 2026-10-16  | PR #853 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/ios-app                             | origin:91a4617c                | 2026-11-28  | cherry-none [snapshot 5b44737a]                                                                                          |
| feat/ios-appstore                        | origin:90498c6a                | 2026-11-28  | cherry-none [snapshot 5b44737a]                                                                                          |
| feat/ios-asc-submit                      | local:23a4a174                 | 2026-12-11  | tree-equal [snapshot 5b44737a]                                                                                           |
| feat/ios-fb-modes                        | local:0b393892                 | 2026-12-12  | cherry-none [snapshot 5b44737a]                                                                                          |
| feat/ios-feed-tab                        | origin:524c1a43                | 2026-12-03  | cherry-none [snapshot 5b44737a]                                                                                          |
| feat/ios-framed-screenshots              | local:158e960b origin:c41f08b5 | 2026-12-12  | tree-equal [snapshot 5b44737a]                                                                                           |
| feat/ios-new-item-notice                 | local:573b9605 origin:573b9605 | 2026-11-30  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| feat/ios-notify                          | origin:8f7ac10b                | 2026-12-03  | cherry-none [snapshot 5b44737a]                                                                                          |
| feat/ios-phase0                          | local:282ba254 origin:282ba254 | 2026-12-11  | cherry-none [snapshot 5b44737a]                                                                                          |
| feat/ios-polish                          | origin:c9f9f925                | 2026-11-29  | cherry-none [snapshot 5b44737a]                                                                                          |
| feat/ios-release-pipeline                | local:3aae2c4c origin:3aae2c4c | 2026-12-03  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| feat/ios-system-font                     | origin:058db15d                | 2026-11-28  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| feat/ios-testflight-submit               | local:b52aaa08                 | 2026-11-30  | PR #1164 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| feat/issue-204                           | local:44f24004                 | 2026-09-30  | tip commit is in merged PR #276 (base master)                                                                            |
| feat/mcp-anatomy                         | local:8d090147                 | 2026-10-23  | PR #1039 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| feat/post-utm-stats-837                  | local:c94cad88                 | 2026-10-21  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| feat/rank-story-kinds                    | local:e898905b                 | 2026-10-16  | PR #917 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/ranking-quality                     | local:3826ad21                 | 2026-10-16  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| feat/reader-interest                     | local:03e814b5                 | 2026-10-16  | PR #822 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/review-skills                       | local:98e7ea4e                 | 2026-10-21  | PR #1020 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| feat/seo-audit                           | local:53b0db22                 | 2026-10-16  | PR #818 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/story-page-redesign                 | local:6ba45127                 | 2026-11-01  | tip commit is in merged PR #1114 (base master)                                                                           |
| feat/telegram-digest-single-post         | local:d5c8e2a0                 | 2026-10-14  | PR #624 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/telegram-edit-media-tool            | local:141e0506                 | 2026-10-14  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| feat/telegram-minimal                    | local:a0bd2bbb                 | 2026-10-20  | tree-equal [snapshot 5b44737a]                                                                                           |
| feat/tldr-regenerate-date                | local:0db4c912                 | 2026-10-14  | PR #696 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/topics-web                          | local:5abc6ada                 | 2026-12-12  | PR #1330 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| feat/translation-fidelity-and-caps       | local:b0084c16                 | 2026-10-14  | PR #716 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/unmerge-model-check-797             | local:6a3262b9                 | 2026-10-15  | PR #801 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/unmerge-tool                        | local:d87b7794                 | 2026-10-14  | PR #739 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/usage-analytics-838                 | local:abcb6421                 | 2026-10-16  | PR #845 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/utm-every-surface                   | local:f764bcfd                 | 2026-10-16  | PR #821 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/vi-natural-voice                    | local:e16c12d9                 | 2026-10-16  | PR #925 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/video-grid-dynamic                  | local:4cb34273                 | 2026-10-14  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| feat/video-layouts-at-build              | local:10790914                 | 2026-10-14  | PR #676 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/video-look-combos                   | local:88da75b1                 | 2026-10-14  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| feat/video-look-rotation                 | local:243e1450                 | 2026-10-14  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| feat/video-no-intro                      | local:0f457f7b                 | 2026-10-20  | PR #944 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/video-variety-pr4                   | local:80873ecb                 | 2026-10-16  | PR #843 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/visual-polish                       | local:f15da0e8                 | 2026-10-16  | PR #825 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| feat/visub-screen-text                   | local:7136ebc9                 | 2026-10-14  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| fix-653d                                 | local:a59fb5d7                 | 2026-10-14  | tip commit is in merged PR #653 (base master)                                                                            |
| fix-657-ci                               | local:d86ce729                 | 2026-10-14  | tip commit is in merged PR #657 (base master)                                                                            |
| fix-752-local                            | local:c696c0e2                 | 2026-10-14  | tip commit is in merged PR #752 (base master)                                                                            |
| fix-767-local                            | local:6b7dee85                 | 2026-10-15  | tip commit is in merged PR #767 (base master)                                                                            |
| fix-778                                  | local:217c7c8d                 | 2026-10-15  | PR #779 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix-794-local                            | local:e898b9f7                 | 2026-10-15  | tip commit is in merged PR #794 (base master)                                                                            |
| fix-fbmodes                              | local:e764c5a2                 | 2026-12-12  | tree-equal [snapshot 5b44737a]                                                                                           |
| fix/1021-recheck-stored-vi               | local:7fe3ae74                 | 2026-10-21  | tip commit is in merged PR #1025 (base master)                                                                           |
| fix/592-qa-review-failure-reason         | local:b95c7d9d                 | 2026-10-21  | tree-equal [snapshot 5b44737a]                                                                                           |
| fix/738-byline-shapes                    | local:4c1f8f9b                 | 2026-10-14  | PR #760 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/749-title-pass-evidence              | local:8f412237                 | 2026-10-14  | PR #754 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/756-sameevent-vietnamese-names       | local:512660cc                 | 2026-10-15  | PR #764 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/759-place-name-bylines               | local:d83d546d                 | 2026-10-14  | PR #761 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/765-766-same-event                   | local:9873b85c                 | 2026-10-15  | PR #787 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/770-tag-fallback                     | local:fcd16ae3                 | 2026-10-15  | PR #774 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/770-untagged-stories                 | local:0f77b6d4                 | 2026-10-16  | tree-equal [snapshot 5b44737a]                                                                                           |
| fix/775-tag-followups                    | local:9501941e                 | 2026-10-15  | PR #776 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/777-vi-english-echo                  | local:6049c62c                 | 2026-10-15  | PR #780 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/781-vi-version-tokens                | local:e3ac6483                 | 2026-10-15  | PR #784 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/786-cross-language-same-event        | local:b8a07d49                 | 2026-10-15  | PR #789 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/791-dangling-unmerge                 | local:83aa2954                 | 2026-10-15  | PR #794 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/795-scoped-undo                      | local:a34ad33f                 | 2026-10-15  | PR #800 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/798-repoint-comparison               | local:ee6aaf0a                 | 2026-10-15  | PR #799 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/805-video-only-media                 | local:748145c5                 | 2026-10-16  | PR #809 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/811-summary-backfill-loop            | local:e8e39789                 | 2026-10-16  | PR #830 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/854-decision-router                  | local:092e2df9                 | 2026-10-16  | tree-equal [snapshot 5b44737a]                                                                                           |
| fix/856-promo-before-cap                 | local:ebb44b1f                 | 2026-10-16  | PR #858 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/871-topic-schema-hn-revert           | local:4ccdc156                 | 2026-10-16  | PR #872 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/875-visub-title-fallback             | local:ffa84a0a                 | 2026-10-16  | PR #876 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/891-thumb-cache-control              | local:3f937707                 | 2026-10-16  | PR #897 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/895-vote-session-pending             | local:e3445901                 | 2026-10-16  | PR #903 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/896-ssr-timing                       | local:fc70bb27                 | 2026-10-16  | PR #913 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/898-setcookie-private                | local:0a85dd4d                 | 2026-10-16  | PR #899 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/910-story-dialog-retry               | local:1320254a                 | 2026-10-16  | PR #911 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/922-suggest-pending                  | local:af760ccf                 | 2026-10-16  | PR #924 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/975-campaign-lock                    | local:367289b7                 | 2026-10-21  | tree-equal [snapshot 5b44737a]                                                                                           |
| fix/976-digest-claim                     | local:ef1bb52f                 | 2026-10-21  | PR #1005 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| fix/978-confirm-claim                    | local:d5d254e0                 | 2026-10-21  | tree-equal [snapshot 5b44737a]                                                                                           |
| fix/979-tz-resend                        | local:331fa14b                 | 2026-10-21  | PR #1004 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| fix/987-retry-youtube-finishing-steps    | local:e4801be9                 | 2026-10-21  | PR #996 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/988-day-page-lookup-fail-closed      | local:8888d161                 | 2026-10-21  | PR #992 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/analytics-preboot-queue              | local:0f41ab59                 | 2026-10-14  | tip commit is in merged PR #629 (base master)                                                                            |
| fix/analytics-slug-align                 | local:34371e2e                 | 2026-10-14  | tip commit is in merged PR #732 (base master)                                                                            |
| fix/analytics-url-leaks                  | local:3569a207                 | 2026-10-14  | PR #711 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/attribution-strip-followups          | local:ffcdd8a0                 | 2026-10-14  | PR #715 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/clerk-skip-token-links               | local:e746fc96                 | 2026-10-14  | PR #741 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/cluster-chain                        | local:e4221b51                 | 2026-10-14  | PR #746 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/daily-reel-followups                 | local:2c533b67                 | 2026-10-14  | tip commit is in merged PR #644 (base master)                                                                            |
| fix/daily-video-review-hillclimb-2       | local:2e29ac6c                 | 2026-10-21  | PR #1011 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| fix/day-story-weeks-d1-errors            | local:8b77411d                 | 2026-10-16  | PR #909 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/deploy-asset-skew                    | local:91f05e30                 | 2026-10-14  | PR #708 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/digest-repeat-and-highlight-fallback | local:4e726ad7                 | 2026-10-14  | PR #668 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/digest-summary-cap                   | local:e0c7cc37                 | 2026-10-14  | tip commit is in merged PR #624 (base master)                                                                            |
| fix/ga4-configured-id                    | local:1fc21e7a                 | 2026-10-16  | PR #816 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/hn-algolia-query                     | local:be0358cd                 | 2026-10-16  | PR #874 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/hn-popular-floor-20                  | local:d2642a67                 | 2026-10-16  | PR #881 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/ingest-create-failure-closes-run     | local:d40ea7b8                 | 2026-10-21  | PR #991 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/ingest-write-d1-chunked              | local:66d53162                 | 2026-10-21  | PR #997 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/ios-gallery-tests                    | local:71802ccd                 | 2026-12-11  | cherry-none [snapshot 5b44737a]                                                                                          |
| fix/issue-1315                           | local:0ef901b7                 | 2026-12-12  | tree-equal [snapshot 5b44737a]                                                                                           |
| fix/keep-speaker-attribution             | local:c4be2e07                 | 2026-10-14  | PR #737 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/llm-429-burst                        | local:519cc4a8                 | 2026-10-14  | PR #694 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/llm-calls-failure-detail             | local:ee2769c3                 | 2026-10-14  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| fix/llm-calls-failure-detail-clean       | local:6b0d22eb                 | 2026-10-14  | PR #752 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/llm-skip-lists-and-digest-keep       | local:f7fc66f7                 | 2026-10-14  | PR #683 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/llm-stream-error-frames              | local:a96f26af                 | 2026-10-21  | PR #960 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/local-dev-hydrate                    | local:23b3b265                 | 2026-10-14  | PR #729 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/og-date-empty-day-redirect           | local:6dcf8991                 | 2026-10-15  | PR #763 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/privacy-analytics-704                | local:075edcf4                 | 2026-10-21  | PR #955 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/ranking-quality-r2                   | local:4f309e06                 | 2026-10-16  | tip commit is in merged PR #812 (base master)                                                                            |
| fix/reel-independent-of-youtube          | local:877c7330                 | 2026-10-14  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| fix/renovate-lockfile                    | local:7167174a                 | 2026-12-03  | tip commit is in merged PR #1201 (base master)                                                                           |
| fix/rescore-records-topics               | local:3c79d592                 | 2026-10-21  | PR #969 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/review-model-chain                   | local:da9864e6                 | 2026-10-14  | PR #664 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/sentence-splitter-abbrev             | local:90ab8ae1                 | 2026-10-14  | tip commit is in merged PR #649 (base master)                                                                            |
| fix/separate-local-llm-key               | local:b2d6ffa3                 | 2026-10-14  | PR #657 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/ssr-head-raw-byte-cut                | local:aeb11489                 | 2026-10-16  | tree-equal [snapshot 5b44737a]                                                                                           |
| fix/submission-caps-985                  | local:f1e56562                 | 2026-10-21  | PR #999 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/telegram-post-quality                | local:eccd5116                 | 2026-10-19  | PR #938 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/telegram-story-thumbnails            | local:8aeb5d53                 | 2026-10-13  | tip commit is in merged PR #622 (base master)                                                                            |
| fix/telegram-trending-thumbnail          | local:21952865                 | 2026-10-15  | PR #804 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/thumb-miss-cache                     | local:ed23e527                 | 2026-10-16  | PR #887 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/translate-chain-dead-models          | local:558e090a                 | 2026-10-14  | PR #674 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/unmerge-distinct-live-twin           | local:159f38e8                 | 2026-10-15  | PR #796 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/unsubscribe-once                     | local:53284aad                 | 2026-10-14  | PR #726 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/url-privacy-followups                | local:d8d8cba4                 | 2026-10-14  | PR #720 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/vi-lexicon-garble                    | local:bc69f2ce                 | 2026-10-21  | tree-equal [snapshot 5b44737a]                                                                                           |
| fix/video-images-and-16x9-logo           | local:59b03578                 | 2026-10-14  | PR #687 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/video-review-followups               | local:6b9fd791                 | 2026-10-21  | PR #1016 merged (tip is PR head) [snapshot 5b44737a]                                                                     |
| fix/visub-clip-title-numbers             | local:0a733709                 | 2026-10-16  | PR #884 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix/web-intro-video-no-header            | local:5728770e                 | 2026-09-30  | tip commit is in merged PR #320 (base master)                                                                            |
| fix/week-query-errors                    | local:d459cbcd                 | 2026-10-16  | PR #906 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| fix2-752-local                           | local:dbc5fa2c                 | 2026-10-14  | tip commit is in merged PR #752 (base master)                                                                            |
| fix2-779-local                           | local:141d5399                 | 2026-10-15  | tip commit is in merged PR #779 (base master)                                                                            |
| local-726-tests                          | local:e306f675                 | 2026-10-14  | tip commit is in merged PR #726 (base master)                                                                            |
| perf/archive-worker-cache                | local:d4d5fa93                 | 2026-10-16  | PR #865 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/clerk-on-demand                     | local:00864591                 | 2026-10-16  | PR #861 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/day-card-on-intent                  | local:f4eaf4cd                 | 2026-10-16  | PR #862 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/drop-schema-probes                  | local:490c9f11                 | 2026-10-16  | PR #888 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/edge-cache-homepage                 | local:53b8985b                 | 2026-10-16  | PR #864 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/feed-batch-log                      | local:3e6c1e2c                 | 2026-10-16  | PR #870 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/homepage-image-bytes                | local:cf470464                 | 2026-10-16  | PR #882 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/kv-global-html-cache                | local:2afff236                 | 2026-10-16  | PR #900 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/media-url-memo                      | local:bb072f31                 | 2026-10-16  | PR #880 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/release-paths-off-head              | local:c91e6f92                 | 2026-10-16  | PR #867 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/request-stages                      | local:4e1cd0b9                 | 2026-10-16  | PR #879 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/row-media-memo                      | local:1a00df91                 | 2026-10-16  | tip commit is in merged PR #901 (base master)                                                                            |
| perf/split-data-route                    | local:781fa396                 | 2026-10-16  | PR #863 merged (tip is PR head) [snapshot 5b44737a]                                                                      |
| perf/story-render-combined               | local:c1c50ca4                 | 2026-10-16  | A (by subject): every unique commit subject matches a master commit or merged-PR title; not one of the three hard proofs |
| pr-1011-hillclimb-2                      | local:19556de8                 | 2026-10-21  | tip commit is in merged PR #1011 (base master)                                                                           |
| pr/715                                   | origin:2aca5e4b                | 2026-10-14  | tip commit is in merged PR #715 (base master)                                                                            |
| pr190-check                              | local:cb907550                 | 2026-09-25  | tip commit is in merged PR #190 (base master)                                                                            |
| pr608                                    | local:7c8f7404                 | 2026-10-11  | tip commit is in merged PR #608 (base master)                                                                            |
| pr624                                    | local:d5c8e2a0                 | 2026-10-14  | tip commit is in merged PR #624 (base master)                                                                            |
| pr644                                    | local:6279408b                 | 2026-10-14  | tip commit is in merged PR #644 (base master)                                                                            |
| pr653                                    | local:4f52c80f                 | 2026-10-14  | tip commit is in merged PR #653 (base master)                                                                            |
| pr668                                    | local:4e726ad7                 | 2026-10-14  | tip commit is in merged PR #668 (base master)                                                                            |
| pr708                                    | local:bfb92819                 | 2026-10-14  | tip commit is in merged PR #708 (base master)                                                                            |
| pr708-hardening                          | local:27915b93                 | 2026-10-14  | tip commit is in merged PR #708 (base master)                                                                            |
| pr715                                    | origin:ffcdd8a0                | 2026-10-14  | tip commit is in merged PR #715 (base master)                                                                            |
| pr752-allowlist                          | local:c3447d9a                 | 2026-10-14  | tip commit is in merged PR #752 (base master)                                                                            |
| pr944                                    | local:1c58e8c3                 | 2026-10-20  | tip commit is in merged PR #944 (base master)                                                                            |
| pr948                                    | local:a0bd2bbb                 | 2026-10-20  | tree-equal [snapshot 5b44737a]                                                                                           |
| pr949                                    | local:2dfa81b5                 | 2026-10-21  | tip commit is in merged PR #949 (base master)                                                                            |
| pr992                                    | local:8489e2c6                 | 2026-10-21  | tip commit is in merged PR #992 (base master)                                                                            |
| pr996                                    | local:1acf92bb                 | 2026-10-21  | tip commit is in merged PR #996 (base master)                                                                            |
| r955                                     | local:5bb3dd2b                 | 2026-10-21  | tip commit is in merged PR #955 (base master)                                                                            |
| review/pr163                             | local:235d2ced                 | 2026-09-25  | tip commit is in merged PR #163 (base master)                                                                            |
| review/pr166                             | local:cc2905d9                 | 2026-09-24  | tip commit is in merged PR #166 (base master)                                                                            |
| review/pr168                             | local:96a9c2a8                 | 2026-09-25  | tip commit is in merged PR #168 (base master)                                                                            |
| ship-625                                 | local:1ae3338e                 | 2026-10-14  | tip commit is in merged PR #625 (base master)                                                                            |
| ship-628                                 | local:da0252e7                 | 2026-10-14  | tip commit is in merged PR #628 (base master)                                                                            |
| ship-632                                 | local:83a1f62a                 | 2026-10-14  | tip commit is in merged PR #632 (base master)                                                                            |
| ship-633                                 | local:1a464f8c                 | 2026-10-14  | tip commit is in merged PR #633 (base master)                                                                            |
| ship-634                                 | local:21448a90                 | 2026-10-14  | tip commit is in merged PR #634 (base master)                                                                            |
| unmerge-fix                              | local:c7af94ba                 | 2026-10-14  | tip commit is in merged PR #739 (base master)                                                                            |
| worker/pr-159-refresh                    | local:7e5a56ab                 | 2026-09-25  | tip commit is in merged PR #159 (base master)                                                                            |
| worker/pr149-refresh                     | local:af190c6b                 | 2026-09-25  | tip commit is in merged PR #149 (base master)                                                                            |
| worker/pr167-rebase                      | local:da0e526e                 | 2026-09-25  | tip commit is in merged PR #167 (base master)                                                                            |
| worktree-agent-a835b60c6780912be         | local:b7d78a1c                 | 2026-12-11  | tree-equal [snapshot 5b44737a]                                                                                           |

## Fully merged, no commits ahead of origin/master (72 names)

desk/desk-github-issues, desk/local-bugsink, desk/local-issue-loop, desk/local-lanes, desk/local-monitor, desk/local-release, docs/verify-formal, feat/changelog-page, feat/explain-web, feat/explain-web-2, feat/ios-analytics, feat/ios-appstore-review, feat/ios-archive, feat/ios-clerk, feat/ios-fb-search, feat/ios-gallery, feat/ios-goal3, feat/ios-login, feat/ios-media-lightbox, feat/ios-onboarding, feat/ios-page, feat/ios-papers-models, feat/ios-r1-design, feat/ios-r1-perf, feat/ios-r1-reliability, feat/ios-read-like, feat/ios-seen-marker, feat/ios-settings-look, feat/ios-siwa, feat/ios-story-tabs, feat/ios-submit-blockers, feat/ios-tf-feedback, feat/media-rating, feat/model-releases-feed, feat/paper-of-the-day, feat/paper-viz, feat/push-backend, feat/timeline-web, feat/web-trending-posts, fix/narrow-search, fix/pipeline-health, fix/summarize-chain, perf/first-render-1210, perf/ios-r1-baseline, perf/ios-slim, perf/ios-slim-baseline, perf/web-slim, r2/ios, r3/ios, worktree-agent-a0eef9ab6a884b419, worktree-agent-a14c17b87f653e4f1, worktree-agent-a291d07ad325cace0, worktree-agent-a33e12831564b005d, worktree-agent-a43097a4f0bf588bf, worktree-agent-a70781ac6abb938b7, worktree-agent-a7b081a092dac827e, worktree-agent-a82b1ae15a38142a3, worktree-agent-a87235fb52b5843fc, worktree-agent-a8a16f35e9dca8e53, worktree-agent-a93f5e81f9a317b8d, worktree-agent-a966b354ab888b960, worktree-agent-aa156b96c9dc5528e, worktree-agent-aa80daddbc758306f, worktree-agent-ab382533ebfad4d62, worktree-agent-ab7c4590b68e8261f, worktree-agent-ac8a22047a443f2c6, worktree-agent-acb8eced3fe42b036, worktree-agent-ad4eabcd1581465f7, worktree-agent-ad5fc816e43f55f8b, worktree-agent-adbcec8b2954c7f5a, worktree-agent-ae568d668768aadfa, worktree-agent-afd056d46e3b2cff4

## Worktrees

Removed (29), each clean (git status --porcelain empty) and its HEAD proven merged, or class B with the tip kept on origin:

- aidr-chore-verify-skills-2026-12 (chore/verify-skills-2026-12)
- aidr-explain-web (feat/explain-web)
- aidr-explain-web-2 (feat/explain-web-2)
- aidr-feat-paper-viz (feat/paper-viz)
- aidr-fix-pipeline-health (fix/pipeline-health)
- aidr-narrow-search (fix/narrow-search)
- aidr-shots-wt (feat/ios-framed-screenshots)
- aidr-timeline-web (feat/timeline-web)
- aidr/.claude/worktrees/agent-a0eef9ab6a884b419 (worktree-agent-a0eef9ab6a884b419)
- aidr/.claude/worktrees/agent-a14c17b87f653e4f1 (feat/ios-story-tabs)
- aidr/.claude/worktrees/agent-a33e12831564b005d (feat/model-releases-feed)
- aidr/.claude/worktrees/agent-a70781ac6abb938b7 (detached)
- aidr/.claude/worktrees/agent-a7b081a092dac827e (worktree-agent-a7b081a092dac827e)
- aidr/.claude/worktrees/agent-a835b60c6780912be (worktree-agent-a835b60c6780912be)
- aidr/.claude/worktrees/agent-a87235fb52b5843fc (worktree-agent-a87235fb52b5843fc)
- aidr/.claude/worktrees/agent-a8a16f35e9dca8e53 (fix-fbmodes)
- aidr/.claude/worktrees/agent-a93f5e81f9a317b8d (worktree-agent-a93f5e81f9a317b8d)
- aidr/.claude/worktrees/agent-a966b354ab888b960 (docs/ios-timelines)
- aidr/.claude/worktrees/agent-aa156b96c9dc5528e (fix/ios-gallery-tests)
- aidr/.claude/worktrees/agent-aa80daddbc758306f (feat/ios-papers-models)
- aidr/.claude/worktrees/agent-aaeb70bc090880ebc (perf/ios-slim)
- aidr/.claude/worktrees/agent-ab382533ebfad4d62 (feat/paper-of-the-day)
- aidr/.claude/worktrees/agent-ab7c4590b68e8261f (worktree-agent-ab7c4590b68e8261f)
- aidr/.claude/worktrees/agent-ac8a22047a443f2c6 (feat/ios-fb-search)
- aidr/.claude/worktrees/agent-acb8eced3fe42b036 (feat/ios-onboarding)
- aidr/.claude/worktrees/agent-ad5fc816e43f55f8b (feat/ios-fb-modes)
- aidr/.claude/worktrees/agent-afd056d46e3b2cff4 (detached)
- aidr/.claude/worktrees/issue-1315 (fix/issue-1315)
- aidr/.claude/worktrees/topics-web-pr (feat/topics-web)

Not removed, dirty (staged changes that master does not contain; left for their owner):

| worktree                                  | branch                 | dirty files         | staged files vs origin/master                                                         |
| ----------------------------------------- | ---------------------- | ------------------- | ------------------------------------------------------------------------------------- |
| .claude/worktrees/agent-a291d07ad325cace0 | feat/ios-papers-models | 6 (0 deletions)     | staged files: in-master=0 not-in-master(clean)=5 diverged=1; unstaged/untracked: 0    |
| .claude/worktrees/agent-a42263554fc245d8a | feat/ios-phase0        | 265 (164 deletions) | staged files: in-master=1 not-in-master(clean)=206 diverged=58; unstaged/untracked: 0 |
| .claude/worktrees/agent-a6a37bfd67a84a60a | feat/ios-phase0        | 254 (164 deletions) | staged files: in-master=1 not-in-master(clean)=197 diverged=56; unstaged/untracked: 0 |
| .claude/worktrees/agent-a82b1ae15a38142a3 | feat/ios-story-tabs    | 11 (1 deletions)    | staged files: in-master=0 not-in-master(clean)=10 diverged=1; unstaged/untracked: 0   |
| .claude/worktrees/agent-ad4eabcd1581465f7 | feat/ios-story-tabs    | 4 (0 deletions)     | staged files: in-master=0 not-in-master(clean)=3 diverged=1; unstaged/untracked: 0    |
| .claude/worktrees/agent-ae568d668768aadfa | feat/ios-fb-modes      | 25 (0 deletions)    | staged files: in-master=0 not-in-master(clean)=23 diverged=2; unstaged/untracked: 0   |

Not removed, other:

- /home/duyet/project/aidr-ship (detached 6ac779e7, clean): scratch space of pnpm ship; the lead is shipping.
- /home/duyet/project/aidr/.claude/worktrees/topics-ci (detached 4004effc, clean): ci/topics-1325 tip, not provable; the commit is on origin.
- /home/duyet/project/aidr-video-ios (feat/video-ios-launch) and .claude/worktrees/agent-a43097a4f0bf588bf (feat/ios-prefs-sync): class C, clean.
- Lanes (clean): aidr-chore-no-comments-2026-12, aidr-chore-no-prose-2026-12, aidr-quality-content-audit, aidr-feat-summary-lengths, aidr-feat-reader-reports, aidr-fix-edition-pictures, aidr-fix-release-notes (locked).
- /home/duyet/.herdr/worktrees/aidr/* (9 worktrees, herdr owns them) and /tmp/claude-1000/s/527351793404/scratchpad/aidrwt (feat/ios-asc-submit).
- Local master is behind origin/master; I did not pull or touch it.

Remaining worktrees after prune:

```
/home/duyet/project/aidr                                            1462a32f [master]
/home/duyet/.herdr/worktrees/aidr/desk-desk-github-issues           b212265d [desk/desk-github-issues]
/home/duyet/.herdr/worktrees/aidr/desk-local-bugsink                769a3f1e [desk/local-bugsink]
/home/duyet/.herdr/worktrees/aidr/desk-local-issue-loop             cffc62d2 [desk/local-issue-loop]
/home/duyet/.herdr/worktrees/aidr/desk-local-issue-loop-topics-ios  91814989 [desk/local-issue-loop--topics-ios]
/home/duyet/.herdr/worktrees/aidr/desk-local-issue-loop-topics-web  c54c5afb [desk/local-issue-loop--topics-web]
/home/duyet/.herdr/worktrees/aidr/desk-local-lanes                  b2051545 [desk/local-lanes]
/home/duyet/.herdr/worktrees/aidr/desk-local-monitor                448bccf1 [desk/local-monitor]
/home/duyet/.herdr/worktrees/aidr/desk-local-release                6dc72042 [desk/local-release]
/home/duyet/project/aidr-chore-no-comments-2026-12                  d1a6fe4a [chore/no-comments-2026-12]
/home/duyet/project/aidr-chore-no-prose-2026-12                     45266318 [chore/no-prose-2026-12]
/home/duyet/project/aidr-feat-reader-reports                        debc2ccd [feat/reader-reports]
/home/duyet/project/aidr-feat-summary-lengths                       6e2bd06e [feat/summary-lengths]
/home/duyet/project/aidr-feat-tag-themes                            d19b6da2 [feat/tag-themes]
/home/duyet/project/aidr-feat-taste-core                            9168a701 [feat/taste-core]
/home/duyet/project/aidr-feat-topics-v3                             40d40e7b [feat/topics-v3]
/home/duyet/project/aidr-fix-edition-pictures                       52638886 [fix/edition-pictures]
/home/duyet/project/aidr-fix-release-notes                          e32a5e33 [fix/release-notes-plain]
/home/duyet/project/aidr-quality-content-audit                      67b13d07 [quality/content-audit]
/home/duyet/project/aidr-ship                                       6ac779e7 (detached HEAD)
/home/duyet/project/aidr-video-ios                                  4482c722 [feat/video-ios-launch]
/home/duyet/project/aidr/.claude/worktrees/agent-a291d07ad325cace0  9b4647a0 [feat/ios-papers-models]
/home/duyet/project/aidr/.claude/worktrees/agent-a42263554fc245d8a  282ba254 [feat/ios-phase0]
/home/duyet/project/aidr/.claude/worktrees/agent-a43097a4f0bf588bf  c0513ce1 [feat/ios-prefs-sync]
/home/duyet/project/aidr/.claude/worktrees/agent-a6a37bfd67a84a60a  282ba254 [feat/ios-phase0]
/home/duyet/project/aidr/.claude/worktrees/agent-a82b1ae15a38142a3  807242c8 [feat/ios-story-tabs]
/home/duyet/project/aidr/.claude/worktrees/agent-ad4eabcd1581465f7  807242c8 [feat/ios-story-tabs]
/home/duyet/project/aidr/.claude/worktrees/agent-ae568d668768aadfa  0b393892 [feat/ios-fb-modes]
/home/duyet/project/aidr/.claude/worktrees/topics-ci                4004effc (detached HEAD)
/tmp/claude-1000/s/527351793404/scratchpad/aidrwt                   23a4a174 [feat/ios-asc-submit]
```

## Local branches deleted (50)

Recover any with: git branch <name> <sha>
Rule: `git branch -d` first; `-D` only when git merge-tree --write-tree of the branch into origin/master (or into 5b44737a, an ancestor of it) equals that tree.

| branch                           | old sha                                  | how                                                  |
| -------------------------------- | ---------------------------------------- | ---------------------------------------------------- |
| chore/verify-skills-2026-12      | 83ad73be18f7fc1e8a05df62f0370fe8df2799d8 | deleted (-d)                                         |
| feat/explain-web                 | 1f271b50e79163de2d87bf8ebaa711c2598b0b7d | deleted (-d)                                         |
| feat/explain-web-2               | 94229b6c5dbbbdc58728fcbe57881c6881e811f5 | deleted (-d)                                         |
| feat/ios-fb-search               | 09ec3878d43860477a9f19fd6c5408c0c6dd2c3f | deleted (-d)                                         |
| feat/ios-framed-screenshots      | 158e960bbaf070edd826d85eb4c24e71b7922d9a | deleted (-D, merge-tree tree-equal vs origin/master) |
| feat/ios-new-item-notice         | 573b9605dceeafac0267ecdd730355297bd07e2d | deleted (-d)                                         |
| feat/ios-onboarding              | c215aee329824a7293b88d388cf9cc83bb4c037d | deleted (-d)                                         |
| feat/model-releases-feed         | ae2f240009264d0efd561535567b621b9f6c6513 | deleted (-d)                                         |
| feat/paper-of-the-day            | 22eb7e55c835e8053476a257610f2bf5e5a398ce | deleted (-d)                                         |
| feat/paper-viz                   | dce2a5a4335ca5bb3741bfb3f73fa015d35a27db | deleted (-d)                                         |
| feat/telegram-minimal            | a0bd2bbb5c96694da673d631c19c683a1d9b08ce | deleted (-D, merge-tree tree-equal vs origin/master) |
| feat/timeline-web                | 345a7088df058bade34e700877069f2a6d020919 | deleted (-d)                                         |
| fix-fbmodes                      | e764c5a203505436b46d79cd42ccbd7d73e99818 | deleted (-D, merge-tree tree-equal vs origin/master) |
| fix/592-qa-review-failure-reason | b95c7d9d6fd2d57d3117e9d55381a935ebba9552 | deleted (-D, merge-tree tree-equal vs origin/master) |
| fix/770-untagged-stories         | 0f77b6d4f136b768d8c7091758d68eddbb54e3c9 | deleted (-D, merge-tree tree-equal vs origin/master) |
| fix/854-decision-router          | 092e2df993628cb0ecfd39b90a9aa1522b313e1d | deleted (-D, merge-tree tree-equal vs origin/master) |
| fix/975-campaign-lock            | 367289b71b25fee03668d20e02ef701926c482fe | deleted (-D, merge-tree tree-equal vs origin/master) |
| fix/978-confirm-claim            | d5d254e08f8a4ffebd28d6e76a4ebc9c80173f0f | deleted (-D, merge-tree tree-equal vs origin/master) |
| fix/issue-1315                   | 0ef901b703191cabdaa07854ccf1a5bb1443aaa7 | deleted (-D, merge-tree tree-equal vs origin/master) |
| fix/narrow-search                | 7769c9653156d77bf227be31823a3148130410ff | deleted (-d)                                         |
| fix/pipeline-health              | 7d982e1b9b7a803057d120f6e483fc1bfddb2a7f | deleted (-d)                                         |
| fix/ssr-head-raw-byte-cut        | aeb1148921e4089ba87464232e293ed2c95d82b9 | deleted (-D, merge-tree tree-equal vs origin/master) |
| fix/vi-lexicon-garble            | bc69f2ce622ac3eec09edc5299709b2722005bf7 | deleted (-D, merge-tree tree-equal vs 5b44737a)      |
| perf/ios-slim                    | 77bb906e66b56cfd68dadd228d250c6d53f2b756 | deleted (-d)                                         |
| perf/ios-slim-baseline           | eb43df35018100401e436fa38d3bcf091d61ad28 | deleted (-d)                                         |
| pr948                            | a0bd2bbb5c96694da673d631c19c683a1d9b08ce | deleted (-D, merge-tree tree-equal vs origin/master) |
| worktree-agent-a0eef9ab6a884b419 | 914a7dc196d4eaea8cf5e038646031578a23dbb0 | deleted (-d)                                         |
| worktree-agent-a14c17b87f653e4f1 | 4ca44e4113e9db175ebb166de745e5b42dc4e88b | deleted (-d)                                         |
| worktree-agent-a291d07ad325cace0 | c4baecec059185851a49a79890142d0caf4fe5b8 | deleted (-d)                                         |
| worktree-agent-a33e12831564b005d | de3d7918da7fdce740a92388e595396ab8e58a63 | deleted (-d)                                         |
| worktree-agent-a43097a4f0bf588bf | a8580d6bc39304f00bf9310b6b2e5c23cc52a016 | deleted (-d)                                         |
| worktree-agent-a70781ac6abb938b7 | 45d52ae039ab577da5878b27946ae0da066c148c | deleted (-d)                                         |
| worktree-agent-a7b081a092dac827e | 486a57446a1f203f7996fccd9f1b0428ab9297e5 | deleted (-d)                                         |
| worktree-agent-a82b1ae15a38142a3 | dd4a27220fce088e5b9f130de3e137a6cc5e6096 | deleted (-d)                                         |
| worktree-agent-a835b60c6780912be | b7d78a1c0f5d38e3c95ebd9e827fe426eddfac84 | deleted (-D, merge-tree tree-equal vs 5b44737a)      |
| worktree-agent-a87235fb52b5843fc | dd4a27220fce088e5b9f130de3e137a6cc5e6096 | deleted (-d)                                         |
| worktree-agent-a8a16f35e9dca8e53 | 8add99b1e102eddbfde3611106426efc80b286b9 | deleted (-d)                                         |
| worktree-agent-a93f5e81f9a317b8d | 621e70300fde66fe7aae5692381028ba820181dd | deleted (-d)                                         |
| worktree-agent-a966b354ab888b960 | a8580d6bc39304f00bf9310b6b2e5c23cc52a016 | deleted (-d)                                         |
| worktree-agent-aa156b96c9dc5528e | f1f340582c3b68d31e5c20a594616b7ac4491558 | deleted (-d)                                         |
| worktree-agent-aa80daddbc758306f | f1f340582c3b68d31e5c20a594616b7ac4491558 | deleted (-d)                                         |
| worktree-agent-ab382533ebfad4d62 | de3d7918da7fdce740a92388e595396ab8e58a63 | deleted (-d)                                         |
| worktree-agent-ab7c4590b68e8261f | f1f340582c3b68d31e5c20a594616b7ac4491558 | deleted (-d)                                         |
| worktree-agent-ac8a22047a443f2c6 | a8580d6bc39304f00bf9310b6b2e5c23cc52a016 | deleted (-d)                                         |
| worktree-agent-acb8eced3fe42b036 | de3d7918da7fdce740a92388e595396ab8e58a63 | deleted (-d)                                         |
| worktree-agent-ad4eabcd1581465f7 | 4ca44e4113e9db175ebb166de745e5b42dc4e88b | deleted (-d)                                         |
| worktree-agent-ad5fc816e43f55f8b | a8580d6bc39304f00bf9310b6b2e5c23cc52a016 | deleted (-d)                                         |
| worktree-agent-adbcec8b2954c7f5a | 33678445e2c6cf5eae31aeab7c6e8f4c7e768b60 | deleted (-d)                                         |
| worktree-agent-ae568d668768aadfa | a8580d6bc39304f00bf9310b6b2e5c23cc52a016 | deleted (-d)                                         |
| worktree-agent-afd056d46e3b2cff4 | 4ca44e4113e9db175ebb166de745e5b42dc4e88b | deleted (-d)                                         |

## Class A local branches kept (181): merged by cherry, merged PR or subject only

I did not -D these because the merge-tree proof no longer holds once master moves on. Their tips are on GitHub inside the merged PRs, so deleting them loses nothing, but the rule said to stop. If the lead accepts the merged-PR proof, delete them with:

```
attr-715-known-outlet
attr-followups-715
chore/analytics-registry-align
chore/pr165-refresh-20260925
ci/lint-test-videos
docs/marketing
docs/quality-loop-and-post-groups
docs/release-v0.1.16
docs/root-docs-audit
feat/agent-surfaces
feat/aidr-launch-2026
feat/analytics-event-registry
feat/better-telegram-captions
feat/clerk-return-to-story
feat/cluster-id-refs
feat/daily-video-vi-subtitles
feat/daily-video-vi-subtitles-yt
feat/daily-video-watchdog
feat/day-card-layouts
feat/dedupe-alias-check-digit
feat/design-foundation
feat/ext-events-d1
feat/hf-trending-source
feat/home-redesign
feat/image-coverage-health
feat/ios-release-pipeline
feat/ios-testflight-submit
feat/issue-204
feat/mcp-anatomy
feat/post-utm-stats-837
feat/rank-story-kinds
feat/ranking-quality
feat/reader-interest
feat/review-skills
feat/seo-audit
feat/story-page-redesign
feat/telegram-digest-single-post
feat/telegram-edit-media-tool
feat/tldr-regenerate-date
feat/topics-web
feat/translation-fidelity-and-caps
feat/unmerge-model-check-797
feat/unmerge-tool
feat/usage-analytics-838
feat/utm-every-surface
feat/vi-natural-voice
feat/video-grid-dynamic
feat/video-layouts-at-build
feat/video-look-combos
feat/video-look-rotation
feat/video-no-intro
feat/video-variety-pr4
feat/visual-polish
feat/visub-screen-text
fix-653d
fix-657-ci
fix-752-local
fix-767-local
fix-778
fix-794-local
fix/1021-recheck-stored-vi
fix/738-byline-shapes
fix/749-title-pass-evidence
fix/756-sameevent-vietnamese-names
fix/759-place-name-bylines
fix/765-766-same-event
fix/770-tag-fallback
fix/775-tag-followups
fix/777-vi-english-echo
fix/781-vi-version-tokens
fix/786-cross-language-same-event
fix/791-dangling-unmerge
fix/795-scoped-undo
fix/798-repoint-comparison
fix/805-video-only-media
fix/811-summary-backfill-loop
fix/856-promo-before-cap
fix/871-topic-schema-hn-revert
fix/875-visub-title-fallback
fix/891-thumb-cache-control
fix/895-vote-session-pending
fix/896-ssr-timing
fix/898-setcookie-private
fix/910-story-dialog-retry
fix/922-suggest-pending
fix/976-digest-claim
fix/979-tz-resend
fix/987-retry-youtube-finishing-steps
fix/988-day-page-lookup-fail-closed
fix/analytics-preboot-queue
fix/analytics-slug-align
fix/analytics-url-leaks
fix/attribution-strip-followups
fix/clerk-skip-token-links
fix/cluster-chain
fix/daily-reel-followups
fix/daily-video-review-hillclimb-2
fix/day-story-weeks-d1-errors
fix/deploy-asset-skew
fix/digest-repeat-and-highlight-fallback
fix/digest-summary-cap
fix/ga4-configured-id
fix/hn-algolia-query
fix/hn-popular-floor-20
fix/ingest-create-failure-closes-run
fix/ingest-write-d1-chunked
fix/ios-gallery-tests
fix/keep-speaker-attribution
fix/llm-429-burst
fix/llm-calls-failure-detail
fix/llm-calls-failure-detail-clean
fix/llm-skip-lists-and-digest-keep
fix/llm-stream-error-frames
fix/local-dev-hydrate
fix/og-date-empty-day-redirect
fix/privacy-analytics-704
fix/ranking-quality-r2
fix/reel-independent-of-youtube
fix/renovate-lockfile
fix/rescore-records-topics
fix/review-model-chain
fix/sentence-splitter-abbrev
fix/separate-local-llm-key
fix/submission-caps-985
fix/telegram-post-quality
fix/telegram-story-thumbnails
fix/telegram-trending-thumbnail
fix/thumb-miss-cache
fix/translate-chain-dead-models
fix/unmerge-distinct-live-twin
fix/unsubscribe-once
fix/url-privacy-followups
fix/video-images-and-16x9-logo
fix/video-review-followups
fix/visub-clip-title-numbers
fix/web-intro-video-no-header
fix/week-query-errors
fix2-752-local
fix2-779-local
local-726-tests
perf/archive-worker-cache
perf/clerk-on-demand
perf/day-card-on-intent
perf/drop-schema-probes
perf/edge-cache-homepage
perf/feed-batch-log
perf/homepage-image-bytes
perf/kv-global-html-cache
perf/media-url-memo
perf/release-paths-off-head
perf/request-stages
perf/row-media-memo
perf/split-data-route
perf/story-render-combined
pr-1011-hillclimb-2
pr190-check
pr608
pr624
pr644
pr653
pr668
pr708
pr708-hardening
pr752-allowlist
pr944
pr949
pr992
pr996
r955
review/pr163
review/pr166
review/pr168
ship-625
ship-628
ship-632
ship-633
ship-634
unmerge-fix
worker/pr-159-refresh
worker/pr149-refresh
worker/pr167-rebase
```
(pipe the list to: xargs -n1 git branch -D)

## Local branches kept for other reasons

- Class B (27) and C (8): not touched, as instructed.
- Checked out in a remaining worktree (19): desk/desk-github-issues, desk/local-bugsink, desk/local-issue-loop, desk/local-issue-loop--topics-ios, desk/local-issue-loop--topics-web, desk/local-lanes, desk/local-monitor, desk/local-release, feat/ios-asc-submit, feat/ios-fb-modes, feat/ios-papers-models, feat/ios-phase0, feat/ios-prefs-sync, feat/ios-story-tabs, feat/tag-themes, feat/taste-core, feat/topics-v3, feat/video-ios-launch, master
- desk/* (herdr), lane branches, release-please--_, renovate/_, master: skipped.
  No remote branch was touched.

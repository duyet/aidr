# Owner requests ledger, 2026-12-12

Status (2026-12-14, ecb98a80): PARTIAL. Most asks are on master; open work is the iPhone timeline, explain and length units, plus owner-only secrets and console actions.

Item status (2026-12-14):

- DONE: Done-since-asked bullets (topic picker, Papers and Models, onboarding, redesign phase 0, push backend): commits on master.
- DONE: Timeline modes web (U1, U2, U6): 2f6643e5, migration 0091.
- PARTIAL: Timeline modes iPhone (U0, U3, U4, U5): b8e89e67 and 5b44737a on master; U3 and U4 open (see timeline-modes).
- DONE: Explain phase 2 W1-W4: aab64354, migration 0092, `worker/explain/step.ts`, `worker/related/step.ts`.
- OPEN: Explain phase 2 iPhone I1-I4, R1, flag on: no explain Swift files (see ios-explain-phase2).
- DONE: iOS 0.1.33 modes and plain logo: `version.txt` is 0.1.38.
- OWNER-ONLY: iOS 0.1.32 review cancelled and newest build submitted: App Store Connect console.
- OWNER-ONLY: Account sync of reader prefs: feat/ios-prefs-sync (3 unmerged commits) waits on the App Privacy label; its migration takes the next free number at merge time.
- DONE: iOS perf budget red (#1315): issue closed.
- DONE: Quality-swarm lanes: deployed in 1462a32f; chore/verify-skills-2026-12 still unmerged (see branch-triage).
- DONE: Summary lengths P1-P3, reader report table and route: both flags off in `wrangler.toml`.
- OPEN: Summary lengths W1/W2/E1/I1/I2 and reader report UI: owned by length-ratings-feedback.
- PARTIAL: Personalization (Fable): 19bbf6ce (web), e03f4d4b (iOS kit); see personalization.
- PARTIAL: App Store screenshots: 4df37189 and 6cd4f6e3 on master; capture and resubmit are owner-side.
- DONE: Ports: 919-jev-kind-2 merged (fbc0d213); vi-term-rules-2 merged (fa94aa5f); `videos/promo-ios-launch` is on master.
- DONE: No-comments rebase: fcabbcbc.
- OWNER-ONLY: Redesign phase 1 push (ios-improve 005 and 012): backend in `worker/push/`, `PUSH_ENABLED` unset; next is the APNs key.
- OPEN: Redesign phases 3 and 4: sequenced after phases 1 and 2; both L.
- OWNER-ONLY: Needs-owner list: `GITHUB_ALERT_TOKEN`, YouTube OAuth re-mint (#635), APNs key and `PUSH_ENABLED`, migration 0091 and privacy label, Small Business Program and Private Cloud Compute entitlement, EEA consent (#704), crawler pick (#1140), older issues #733 #758 #791 #793 #918 #832 #1142 #1143 #1144.

What the owner asked for in sessions from 2026-11-26 to 2026-12-12 that is not yet on master, and where each item stands.
Checked against origin/master `6c8f665c`.

## Done since asked (checked on master)

- Topic picker on the web (#1325): merged as #1330 (`6c8f665c`).
- Paper of the day (`fb9c522e`, migration 0089) and Model releases (`d1ac899b`, migration 0090) on the web and iOS (`ccb8079b`).
- iOS onboarding and interests (`f3faafc0`).
- /changelog timeline (`fc1f3406`), /ios redesign (`e5862eb6`), aidr.today/app short link.
- iOS story title and summary are selectable (`StoryHeader.swift:60`, `StorySummary.swift:28`). A hashtag opens Search (`642e3cc4`), and long press shows a preview (`6c819f4e`).
- Share as image with text and pencil drawing (`ShareComposer.swift:26,117,281`).
- Videos in the story hero and viewer (#1317, closed): `600ec6cd`, `6f627c07`, shipped in ios-v0.1.30.
- Redesign phase 0: source marks, the Continue row, the offline line, DESIGN.md rules. All of `feat/ios-phase0` is on master under new SHAs (`git cherry` shows 0 unmerged).
- APNs push backend (plan 004): `1270797a`, off until `PUSH_ENABLED` is set.

## In flight in another session (do not touch)

Update 04:27 UTC: that session stopped at 22:57 UTC on 12-11, and its modes CI run 48892277402 failed in `ui (3)`. This session now owns the modes branch: fix, CI, merge, then iOS 0.1.33.

- Logo timeline menu, multi-select persistent topics, "Only my topics" (#1328, #1329): `feat/ios-fb-modes` and `fix-fbmodes`, then iOS 0.1.33 (PR #1331).
- iOS 0.1.32 (build 461) is in App Review.
- Account sync of reader prefs: `feat/ios-prefs-sync` waits for migration 0091 and the privacy label change.
- iOS perf budget red (#1315): cold launch 7.24 s against a 7 s budget. The issue loop is on it.

## Dispatched 2026-12-12

- Timeline modes on web and iOS, a timeline built from what the reader likes, and notifications that follow both (Fable research): `plans/timeline-modes-2026-12.md`. Owner choices use the doc's recommendations (topics stored on the server for push, logo plus chevron menu on the web).
  - Web units U1, U2 and U6: shipped in `96e12837` and deployed. The logo menu is live on /, /papers and /models. Migration 0091 adds push topics, and push stays off. At 320 px the search pill turns into an icon (`5c4e169a`, CSS budget +25 B in `dafe8f64`).
  - iPhone units U0, U3, U4 and U5: start after `feat/ios-fb-modes` lands.
- Redesign phase 2, Explain and More on this, on-device first behind a provider interface: spec at `plans/ios-explain-phase2.md`. It ships off behind `EXPLAIN_ENABLED`.
  - W1 and W2 shipped in `aab64354` (migration 0092, the dark `explain` step).
  - A dry run on production: 8 calls, 7 good answers, 1 rejected as a copy of the summary, 17,156 tokens.
  - Next: W3 (related), W4 (API), then the iPhone units I1 to I4 after modes lands, then the R1 review before turning the flag on.

## Dispatched 05:44 UTC (quality swarm and new asks)

| Branch                        | What                                                                                                                                                                               |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `quality/content-audit`       | Live content, digest, translation and post quality audit (`plans/quality-audit-2026-12-12.md`), then fixes at the root                                                             |
| `fix/pipeline-health`         | Failing or degraded pipeline steps (#1296), and a warning when GITHUB_ALERT_TOKEN is missing                                                                                       |
| `feat/paper-viz`              | Paper of the day explainer with a typed diagram, rendered on the web and in SwiftUI                                                                                                |
| `chore/no-comments-2026-12`   | Comment sweep, including apps/ios                                                                                                                                                  |
| `chore/no-prose-2026-12`      | Agent docs audit: enforce rules with checks, then prune the prose they replace                                                                                                     |
| `chore/verify-skills-2026-12` | verify-aidr and verify-aidr-ios feature maps for the new surfaces, and a working screenshot browser                                                                                |
| `feat/ios-logo-plain`         | iPhone logo as a plain dropdown, not in a Liquid Glass capsule, switching editions (on top of modes)                                                                               |
| design                        | Reader length preference (very short or medium), several versions per story, ratings that adjust content, one report and feedback flow: `plans/length-ratings-feedback-2026-12.md` |

Release plan: modes green, then merge, then iOS 0.1.33 to TestFlight. The plain logo follows in 0.1.34. Then cancel the 0.1.32 review and submit the newest TestFlight build (owner asked on 12-12).

## Landed 12-12 06:00–06:35 UTC

- iOS 0.1.33 (build 473): modes with the logo timeline menu, multi-select topics and Only my topics. It is on TestFlight, and its What to Test is plain text. Submitted for App Review: submission ba71c06a, WAITING_FOR_REVIEW. 0.1.32's submission was cancelled.
- The logo is already plain, with no glass capsule (screenshot checked). The logo-plain lane was dropped.
- Deployed 1462a32f:
  - Content quality fixes.
  - Agent docs (no-prose) with commands and layout kept.
  - Summary lengths P1–P3, off behind SUMMARY_LENGTHS_ENABLED (0093).
  - One reader report table and route (0094).
  - Plain release notes generator.
  - Edition pictures: the feed window, the arXiv figure cap and the hotlink fallback.
  - App Store copy rewrite.
  - ship.sh merges origin instead of rebasing.
- Branch triage: 28 worktrees removed, 231 merged local branches deleted. Old SHAs are in the triage doc and the scratchpad.

## In flight

- App Store screenshots wait for an edition whose top six rows all have pictures. Row 3 today is an arXiv paper that was enriched before the fix. Re-enriching it is a D1 write (owner) or a wait. Then capture on ios-v0.1.33, read every image, cancel and resubmit (or ship with 0.1.34 if 0.1.33 is approved by then) with the new copy.
- Fable: personalization (plans/personalization-2026-12.md). That covers topics, the like/hide interview, learning over time, and the decision on feat/ios-prefs-sync.
- Ports: fix/vi-term-rules-2, feat/919-jev-kind-2, feat/video-ios-launch-2.
- chore/no-comments-2026-12 needs one more rebase after this batch.
- Next units: summary lengths W1/W2/E1/I1/I2 and reader report UI.

## Not started, and why

- Redesign phase 1, push (plans 005 and 012, silent refresh, caps): waits on the timeline-modes design, so device registration carries the mode and topics from the first version. Sending needs the APNs key.
- Redesign phase 3, Ask and search answers (FTS5 archive search): after phase 2.
- Redesign phase 4, habit surfaces (widgets, shortcuts, liked list, follow-ups): after phase 1.

## Needs the owner

- **GITHUB_ALERT_TOKEN is missing from the `aidr` Worker** (`wrangler secret list`). Without it, `dispatchThumbRender` (`worker/ingest/dispatch-thumbs.ts`) and the daily-reel dispatch skip silently. Thumbnails then render only on the twice-a-day cron, so #1319 reports 0 of 8 resized, and no reel has been dispatched by the Worker since 12-04. Fix: a token with Actions read and write on duyet/aidr, set as `GITHUB_ALERT_TOKEN` in `.env.local`, then `pnpm sync-env`.
- YouTube: re-mint the OAuth token (`.agents/skills/aidr-youtube-upload/bin/yt-oauth.mjs`) and publish the consent screen. YouTube Backfill has failed every run since 12-05 (#635).
- APNs key and secrets, then `PUSH_ENABLED = "true"` (plan 004 operator steps).
- Migration 0091 and the App Store Connect privacy label for prefs sync.
- Apple Small Business Program and the Private Cloud Compute entitlement.
- Consent gating for analytics in the EEA, UK and CH (#704).
- Crawler pick for B10 (#1140). The 7-day estimate is $6.14 per 30 days at list price, against the $5 target (#1319 report).
- Older needs-owner issues: #733, #758, #791, #793, #797 (merge repair), #918, #919, #832 (scoring), #1142, #1143, #1144 (Telegram and Facebook media).

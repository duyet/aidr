# iOS improvement plans (2026-12)

Status table reconciled on 2026-12-14 against ecb98a80; rows marked 'sweep' cite commits on branch chore/plans-sweep (not merged). Values: DONE, PARTIAL, OPEN, OWNER-ONLY.

A read-only audit of `apps/ios` and the web API it calls, made at commit
`d22d4cdd` on 2026-12-03 for the owner's goal: "fix and improve the iOS app;
support notification, hide items already read on the Feed, support like on each
new item and feed tab". Each plan is self-contained: an executor reads only that
file. Plans follow `/home/duyet/.agents/skills/improve/SKILL.md`. There are more
plans than the skill's usual number because the kickoff asked for coverage of
bugs, perf, accessibility, tests, App Store readiness and direction.

| Plan                                   | Title                                                                                                                   | Priority | Effort | Depends on                                                   | Status                                                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------- | ------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| [001](001-notification-reliability.md) | Local notifications keep their schedule, follow the device clock, stay quiet in the foreground, always open their story | P1       | M      | none                                                         | OPEN (blocked: overlaps unmerged feat/ios-phase0, keep/discard is an owner call, see branch-triage)           |
| [002](002-release-build-safety.md)     | Release builds carry no test hooks and are smoke-tested on CI                                                           | P1       | M      | none                                                         | DONE (R1 reliability lane, on master). The offline hook is `AIDR_OFFLINE=1`, not `AIDR_API_BASE`              |
| [003](003-decoded-memo.md)             | Re-creating a screen's store reads decoded content from memory, not disk                                                | P1       | M      | none                                                         | DONE (R1 perf lane, on master, with R1-PERF-1: off-main launch decode, 304 reuse, sidecar check time)         |
| [004](004-apns-push-backend.md)        | The Worker sends an APNs push when a Telegram channel posts a trending story                                            | P1       | L      | none to build; operator deploy for the first send            | OWNER-ONLY (code merged in 1270797a; queue, APNs key, probe and `PUSH_ENABLED` pending, operator steps below) |
| [005](005-apns-ios-registration.md)    | The app registers for push and stops its own trending banner when the server sends one                                  | P1       | L      | 001, 004                                                     | IN REVIEW (feat/ios-push-registration). Owner: privacy label, TestFlight build, 004 operator steps, probe on a phone |
| [006](006-story-etag-full-id.md)       | Story and week responses carry ETags; the app asks for a story by its full id                                           | P2       | S      | none                                                         | DONE (1498b4fd step 1; dc033c4b step 3, sweep, pending ios.yml run 49238260671)                               |
| [007](007-story-list-context.md)       | A story opened from a Day or Week screen swipes through that screen's list                                              | P2       | S      | none                                                         | OPEN (blocked: overlaps unmerged feat/ios-phase0)                                                             |
| [008](008-feed-decode-guard.md)        | A bad feed response never replaces a good saved edition                                                                 | P2       | S      | none                                                         | DONE (c6a9b8ec, sweep, pending ios.yml run 49238260671)                                                       |
| [009](009-accessibility-large-text.md) | Primary screens adapt to accessibility text sizes, announce state, 44 pt targets                                        | P2       | M      | `feat/ios-read-like` merged                                  | OPEN (blocked: overlaps unmerged feat/ios-phase0)                                                             |
| [010](010-deterministic-ui-tests.md)   | UI journeys run against the bundled fixture; a retried test is visible                                                  | P2       | M      | none                                                         | OPEN (blocked: overlaps unmerged feat/ios-phase0)                                                             |
| [011](011-likes-sync.md)               | A signed-in reader's likes are votes on aidr.today, set idempotently                                                    | P2       | M      | A: none. B: `feat/ios-read-like` and `feat/ios-clerk` merged | PARTIAL (Part A 9936c580 `/api/votes`, sweep; Part B iOS LikeSync open)                                       |
| [012](012-push-edition-weekly.md)      | Edition-ready and weekly alerts arrive as pushes                                                                        | P3       | M      | 004, 005, 004's transport probe recorded as working          | OWNER-ONLY (waits on 005 and the owner-run APNs probe)                                                        |
| [013](013-calendar-spinner.md)         | The calendar spinner clears when the reader changes month mid-load                                                      | P3       | S      | none                                                         | DONE (90f484c4, sweep, pending ios.yml run 49238260671)                                                       |

## Execution order

1. In parallel, no shared files: 001, 002, 003, 006, 007, 008, 010, 013, and 004 (web only).
   Watch overlaps: 001 and 002 both touch `RootHost.swift`/DEBUG launch hooks (land 002 first, or rebase 001's DEBUG hook onto 002's `DebugHooks.swift`); 003 and 006 both touch `ContentClient` (different functions); 010 edits UI test launches that 001 adds to.
2. After `feat/ios-read-like` merges: 009, then 011 Part B once `feat/ios-clerk` merges too.
3. After 001 and 004: 005. The operator deploys 004 with `PUSH_ENABLED = "false"`, runs its probe, and records the result in `docs/decisions/apns-transport.md` (004 step 10).
4. After the probe says APNs works from the Worker: 012. If it does not, 004's decision record names the fallbacks (an HTTP/2 relay behind the same `PushTransport`, or FCM); write a follow-up plan before 012.

004 operator steps, in order: (1) merge; CI applies `0088_push_devices.sql` before the deploy. (2) `wrangler queues create aidr-push` and Queues Edit on the deploy token, then merge the PR that turns on the two queue blocks in `apps/web/wrangler.toml`. (3) Create the APNs key and set `APNS_KEY_P8_PATH`, `APNS_KEY_ID`, `APNS_TEAM_ID`, then `pnpm sync-env`. (4) Deploy with `PUSH_ENABLED` unset, register a phone (005), run the probe and record it in `docs/decisions/apns-transport.md`. (5) Set `PUSH_ENABLED = "true"` and deploy.

Migrations: 004 uses `0088`. Any other lane that adds a migration first moves it to the next number (004's STOP conditions cover this).

## The owner's three asks

- **Notifications.** Already shipped as local notifications (daily, edition-ready, trending, weekly) with real defects: 001. Real push: 004 (server, trending first, opt-in kinds, device tokens stored by hashed install id with no account link, a per-IP rate limit, Queue fan-out, a switch that defaults off), 005 (app), 012 (edition and weekly).
- **Hide read items on the Feed.** In flight on `feat/ios-read-like` (commit `32edcb16`, reviewed as a diff only, not merged at planning time). It stores read state on the phone keyed by the 8-character id prefix. No plan duplicates it; 009 and 011 wait for it.
- **Like each item and the feed tab.** Local likes are in the same lane. 011 makes a signed-in reader's like a vote on the site through an idempotent REST route (the existing server function toggles, so a retried request would undo a like).

## In-flight lanes (audited, not planned over)

`feat/ios-archive` and `feat/ios-gallery` merged during the audit (master `d22d4cdd`), then `feat/ios-appstore` (`b59d988b`). `feat/ios-clerk` and `feat/ios-read-like` were open. 005 edits only `apps/ios/AppStore/privacy.md` in the App Store pack, because that file says the label and the policy change in the same release as remote push.

## Direction (not planned)

- Universal links and a home-screen widget: worth it after push lands; each needs an entitlement and App ID change in `scripts/ci-signing.mjs`.
- Read state on the server: `item_reads` is anonymous by design; syncing read state across devices is a privacy decision for the owner, not a plan.
- A Notification Service Extension for pictures in pushes: noted in 005's maintenance notes (second App ID and profile).

## Considered and rejected or deferred

- Background-task expiry inside `Flights`: the expiry handler already cancels the task; no observed hang.
- Minor perf items (image decode sizes, search tokenising, list diffing): measured cost too small next to 003's re-decode.
- Memory growth of the story pager, RankBoard marks, and the `.id` rebuild for VoiceOver: low impact or unconfirmed; recheck after 003 and 009.
- App Store checks in CI, a SwiftPM `swift test` target, an Xcode 27 runner: CI cost or runner availability outweighs the gain today.
- App Store metadata findings: covered by the merged App Store pack and its review, `apps/ios/AppStore/review-2026-12.md`.
- Privacy manifest: correct for the current app; 005 changes what must be declared.

## Drift

Master moved from `d22d4cdd` to `2205b4be` while the audit ran: the App Store lane merged (`apps/ios/AppStore/**`, `apps/ios/scripts/asc-listing.mjs`, the fixture `appstore.json`) plus two web fixes (`worker/bugsink.ts`, `worker/ingest/day-card.ts`). No file in any plan's scope changed except `appstore.json` (010 leaves it alone) and `privacy.md` (005 now edits it); plans that read files at `e9296911` say so in their header. Each plan's drift check runs `git diff --stat d22d4cdd..HEAD` over its own files.

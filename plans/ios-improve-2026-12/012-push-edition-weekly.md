# Plan 012: Edition-ready and weekly-edition alerts arrive as pushes for readers who opted in

Status (2026-12-14, ecb98a80): OWNER-ONLY. Waits on 005 and a recorded 200 from the owner-run APNs probe; `worker/push/jobs.ts` has only `trending` and `refresh`.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md`.
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- apps/web/worker/push apps/web/worker/notify/index.ts apps/web/worker/weekly.ts apps/ios/AIDRKit/Sources/AIDRKit/PushRegistrar.swift apps/ios/AIDRKit/Sources/AIDRKit/NotifyScheduler.swift apps/ios/AIDRKit/Sources/AIDRKit/NotifyContent.swift`
> `apps/web/worker/push/` and `PushRegistrar.swift` are created by plans 004 and 005; they must exist (`ls apps/web/worker/push/jobs.ts apps/ios/AIDRKit/Sources/AIDRKit/PushRegistrar.swift`). If not, STOP.

## Status

- **Priority**: P3
- **Effort**: M
- **Risk**: LOW (reuses 004's table, queue and consumer)
- **Depends on**: `plans/ios-improve-2026-12/004-apns-push-backend.md` and `005-apns-ios-registration.md` landed, and 004's transport probe recorded as working in `docs/decisions/apns-transport.md`.
- **Category**: direction
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Why this matters

After plans 004 and 005, only trending is pushed. The "Also as soon as it's
out" edition banner (`NotifyScheduler.noteEditionReady`) and the weekly banner
(`noteWeekly`) are still local, so they show only after the app happens to
refresh. Pushing them uses the pieces 004 built and closes the gap the design
guide named (`apps/ios/DESIGN.md:236`, B6: "This closes the known gap that a
local notification carries what the last refresh saw."). The daily notification
at the reader's chosen time stays local (it is a reminder at a time the reader
picked, not news).

## Current state

- Edition trigger to mirror: the Telegram digest. `apps/web/worker/notify/index.ts:153` builds the digest key `digest:${localDate}`; the highlight is `digest:<date>:top` (comment at line 76). A `sent` row in `notifications` with `channel` `telegram` (VI) or `telegram-en` (EN) and `item_id = 'digest:<date>'` means that language's edition went out (from 08:00 Asia/Ho_Chi_Minh, once per channel per date). An empty `bullets_vi`/`bullets_en` makes that channel skip (ALGORITHM.md §12), so the trigger never fires for a language without a digest.
- Weekly trigger: `apps/web/worker/weekly.ts` `ensureWeeklyEdition` (line ~602) writes `weekly_snapshots` (INSERT at ~681). The app announces a week only when `/api/week/:week` is not `provisional` and has a lead story in the reader's language (`NotifyScheduler.noteWeekly`, `NotifyContent.weekly`).
- iOS copy to match (`apps/ios/AIDRKit/Sources/AIDRKit/NotifyContent.swift`): edition: title `AI;DR · <day label>`, subtitle `+ N more stories` / `+ N tin nữa`, body the top bullet as plain text, thread `aidr.edition.<date>`, `storyId` the top bullet's first item (lines 19-35); weekly: title `AI;DR Weekly · No. N` / `AI;DR Tuần · …`, subtitle `Weekly edition ready · <range>` / `Bản tin tuần đã sẵn sàng · …`, body the lead headline, thread `aidr.weekly`, `storyId` the lead (lines 56-68).
- Plan 004 left: `push_jobs(kind, lang, ref, …)`, `enqueueTrendingPushes` and `pushStep` in `worker/push/jobs.ts`, `consumePushBatch` in `worker/push/consume.ts`, `trendingPayload` in `worker/push/apns.ts`, and `/api/push/devices` answering `{"sending": [...]}`. Plan 005 left `PushRegistrar` sending `kinds: ["trending"]` and `PushRegistrar.serverSends(kind)` guarding `noteTrending`.

## Commands you will need

| Purpose   | Command                                                                                                               | Expected |
| --------- | --------------------------------------------------------------------------------------------------------------------- | -------- |
| Web tests | `pnpm --filter @aidr/web test -- push`                                                                                | pass     |
| Types     | `pnpm --filter @aidr/web check-types`                                                                                 | exit 0   |
| iOS CI    | `git push -u origin feat/ios-push-editions` then `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push` | exit 0   |

## Scope

**In scope**: `apps/web/worker/push/jobs.ts`, `apps/web/worker/push/apns.ts`, `apps/web/worker/push/consume.ts`, the push-devices route's `sending` computation, their tests, `ALGORITHM.md` (the Push paragraph); iOS `PushRegistrar.swift` (`kinds`), `NotifyScheduler.swift` (two guards), `SettingsScreen.swift` (footer copy), their tests.

**Out of scope**: the local daily request (`scheduleDaily`); the Telegram digest itself; weekly generation; the 004 table schema (no migration).

## Git workflow

Web branch `feat/web-push-editions`, iOS branch `feat/ios-push-editions`; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; push for CI; no PR or merge.

## Steps

### Step 1: Edition jobs from the Telegram digest rows

In `jobs.ts`, `enqueueEditionPushes(env, nowMs)`: `INSERT OR IGNORE INTO push_jobs (kind, lang, ref, created_at) SELECT 'edition', <lang from CHANNEL_LANG>, substr(n.item_id, 8), ? FROM notifications n WHERE n.channel IN ('telegram','telegram-en') AND n.status = 'sent' AND n.item_id LIKE 'digest:%' AND n.item_id NOT LIKE 'digest:%:top' AND n.posted_at >= ?` (6-hour lookback; `ref` is the date). Same first-run seeding rule as trending (seed when no `edition` job exists yet). Call it from `pushStep` after the trending enqueue.

**Verify**: tests — one `sent` `digest:2026-12-03` VI row → one `edition/vi/2026-12-03` job; `digest:…:top` ignored; a `failed` row ignored; second run no new job.

### Step 2: Weekly jobs

`enqueueWeeklyPushes(env, nowMs)`: for the last closed week (`lastClosedWeek` from `weekly.ts`), when `weekly_snapshots` has its row and it is complete (use the same "complete" test `/api/week/:week` uses to clear `provisional`; find it in `src/routes/api/week.$week.ts` and `src/lib/week.ts`), insert `('weekly', 'en'|'vi', <week>)` jobs — VI only if `stories_vi` is non-empty, EN only if the EN copy exists. Seed on first run.

**Verify**: tests for a complete week (two jobs), a provisional week (none), a week with no VI copy (EN only).

### Step 3: Payloads and consumer

In `apns.ts` add `editionPayload(snapshot, lang)` and `weeklyPayload(week, lang)` that produce the iOS copy above (port `NotifyContent.dayLabel` for the day label: VI `EEEE d/M` in `vi_VN`, EN `EEEE, MMM d` in `en_US`, with `Intl.DateTimeFormat`), `storyId` the top item / lead, `apns-collapse-id` `edition-<date>` / `weekly-<week>`. Null when the language has no content (never fall back). In `consume.ts`, pick the payload by `kind` and filter devices by that kind (the `instr` filter already takes the kind).

**Verify**: payload tests for both languages and the null cases; consumer test for an `edition` job reaching only devices with `edition` in `kinds`.

### Step 4: Route and docs

`sending` becomes `kinds ∩ ["trending","edition","weekly"]` when `PUSH_ENABLED === "true"`. Update ALGORITHM.md's Push paragraph with the two triggers.

**Verify**: `pnpm --filter @aidr/web test && pnpm --filter @aidr/web check-types` → exit 0.

### Step 5: iOS

- `PushRegistrar.desired`: `kinds` adds `"edition"` when `NotifyPrefs.editionReady` and `"weekly"` when `NotifyPrefs.weekly`.
- `NotifyScheduler.noteEditionReady` and `noteWeekly`: after the memory step (keep memory first), `guard !PushRegistrar.serverSends("edition" / "weekly", defaults: defaults) else { return }`. For `noteWeekly`, mark the week (`NotifyMemory.markWeek`) before returning so it is not fetched again.
- Settings: re-register on `.onChange(of: notifyEditionReady)` and `.onChange(of: notifyWeekly)`; the footer says which kinds arrive as push (only the daily reminder stays local when all three are pushed).

**Verify**: `NotifyKindsTests`-style tests: with `aidr.push.sending` holding the kind, no local banner and memory still advanced; CI green.

## Test plan

Web: job derivation (edition, weekly), payloads, consumer kind filter, route `sending`. iOS: registrar kinds, the two guards. Existing push and notify tests stay green.

## Done criteria

- [ ] Web tests and types pass; iOS CI green.
- [ ] `rg -n "'edition'|'weekly'" apps/web/worker/push/jobs.ts` → both kinds enqueued.
- [ ] `rg -n "serverSends" apps/ios/AIDRKit/Sources/AIDRKit/NotifyScheduler.swift` → 3 hits.
- [ ] README status row updated.

## STOP conditions

- Plans 004/005 not landed, or 004's transport decision is not "works".
- The digest key format differs from `digest:<date>` / `digest:<date>:top`.
- The week "complete" rule cannot be found or differs between the route and `weekly.ts`.

## Maintenance notes

- Edition pushes follow the Telegram digest: if a language's channel is off, that language gets no edition push. Intended (same as trending).
- DESIGN.md §1.5 "Calm by default": at most one edition push a day per language (the job key is the date) and one weekly push a week.

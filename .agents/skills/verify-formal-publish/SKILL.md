---
name: verify-formal-publish
description: Model-check that an AI;DR edition reaches each channel once. TLA+ models of the notify dispatch (Telegram VI/EN, Facebook EN, webhook; digest, highlight, trending) and the daily mail lane, run under overlapping ingest runs, Workflow step retries and crashes. Use before you change claimDelivery, recordDelivery, classifyDigestSkip, the highlight gate, the trending query, posted-events dedup, notify_digest_items, claimStamp/releaseStamp or sendSubscriberEmail, and whenever a post or email went out twice.
---

# verify-formal-publish

**Promise.** One edition goes to each channel once: one digest per channel and local date, one highlight after a digest that surely posted, one post per trending story, one daily email per subscriber and local date. This holds across overlapping runs, a retried `notify` step and a run that dies mid-send.

**Harm when it breaks.** Subscribers of @aidr_today, @aihomnay, the Facebook Page or the mail list see the same post or mail twice. This happened before (#531: send-then-record posted the digest twice on a re-run; #463: a timed-out send whose outcome was unknown).

Tests exercise one order of events. These models check every order of 3 runs, with every send outcome and a crash allowed between any two steps.

## Run it

```bash
.agents/skills/verify-formal-publish/bin/check              # anchors + all 12 models
.agents/skills/verify-formal-publish/bin/check publish.cfg  # anchors + one model
```

The script needs Java 11 or newer and `curl`. It downloads tla2tools 1.8.0 once to `~/.cache/aidr-tla/` (outside git) and checks the pinned sha256. TLC runs with 1 worker and `-Xmx512m`. The whole run takes about 4 minutes, nearly all of it `publish.cfg` (4.6M states); every other model takes seconds. Exit 0 means every anchor was found and every model ended as expected. The full TLC output for each model goes to the temp directory that the script prints.

## What it checks

| Model (`tla/`) | Invariant | Expected | Meaning |
|---|---|---|---|
| `publish.cfg` | `DigestOnce`, `HighlightOnce`, `TrendingOnce`, `HighlightAfterDigest` | pass | At most one digest, one highlight and one post per trending story per channel, and no highlight without a digest in the channel. |
| `publish-story-once.cfg` | `StoryOnce` | finding | Story X is posted on its own (highlight or trending) at most once. Current code breaks it (Findings 1 and 2). |
| `publish-sequential-no-highlight-after-trending.cfg` | `NoHighlightAfterTrending` | finding | Runs one after another and no crash: the highlight never posts a story that trending already posted. Breaks (Finding 1). |
| `publish-sequential-no-trending-after-highlight.cfg` | `NoTrendingAfterHighlight` | pass | Runs one after another and no crash: trending never posts the highlight story. `notify_digest_items` guards it. |
| `publish-no-trending-after-highlight.cfg` | `NoTrendingAfterHighlight` | finding | The same with overlap and crashes. Breaks before `recordDigestItems` runs (Finding 2). |
| `email.cfg` | `EmailOnce` | pass | At most one daily mail per subscriber and date, if `EMAIL.send` throws only when nothing was sent. |
| `email-ambiguous-throw.cfg` | `EmailOnce` | finding | The same check when `EMAIL.send` can throw after it accepted the mail (Finding 3). |
| `broken-*.cfg` | one each | must fail | Seeded bugs that prove each check can fail (see below). |

A `finding` row is the current code breaking the property. The script expects that failure so it stays visible. When the code is fixed, change the row to `pass`. Never weaken the model to make a finding pass.

### Seeded bugs (each must fail)

| cfg | Change it stands for | Fails |
|---|---|---|
| `broken-claim-reclaims-sending.cfg` | `claimDelivery` WHERE also accepts `status = 'sending'` | `DigestOnce` |
| `broken-unknown-as-failed.cfg` | `ROW_STATUS.unknown` is `"failed"`, so an unknown send is retried | `DigestOnce` |
| `broken-highlight-after-unknown.cfg` | the highlight gate also fires after an unknown digest | `HighlightAfterDigest` |
| `broken-no-digest-items.cfg` | `recordDigestItems` is never called (runs one after another, no crash) | `NoTrendingAfterHighlight` |
| `broken-email-no-claim-stamp.cfg` | mail sent first and stamped after, with no `claimStamp` | `EmailOnce` |

## Findings at the sync commit

1. **A story can post twice on Telegram: once as trending, then as the digest highlight.** `pickDigestHighlight` reads only the day card and never checks earlier posts. Shortest trace (`publish-sequential-no-highlight-after-trending.cfg`, 18 states): run 1 skips the digest (`loadDigest` finds no snapshot; a rejected send does the same, because only `deferred` sets `budgetSpent`), and in the same run trending claims and posts card story X. Run 2 claims and sends the digest, then `sendDigestHighlight` claims `digest:<date>:top` and posts X again. That takes no overlap and no crash. It needs the day's digest to miss the 08:00 hour while X ranks for trending (09–23h).
2. **Trending can repeat the highlight story** when the run dies, or a second run overlaps, between `recordDelivery` of the digest and `recordDigestItems`. Shortest trace: run 1 records the digest `sent`, run 2 starts before run 1 writes the items, reads the `sent` row, posts the highlight X, then trending posts X. The digest row is `sent` but `notify_digest_items` is empty, so a later run posts the highlight and trending then posts the same story. The comment on `recordDigestItems` accepts this cost when the write fails. The model shows that a crash or an overlap reaches it too.
3. **Email is at least once when a send fails ambiguously.** `sendSubscriberEmail` returns false on any throw, and `releaseStamp` hands the date back, so a mail that went out before the throw is sent again on the next run. Notify keeps an unknown outcome final (`ambiguous`). Mail has no such state. This assumes `env.EMAIL.send` can throw after the mail was accepted (a timeout, for example). The model treats that as possible.

Product code was not changed. Fixes belong in a separate change, and that change moves its finding row in `bin/check` to `pass`.

## How the model maps to the code

Each D1 statement is one step. Each send is one step whose outcome is `sent`, `rejected`, `withheld`, `deferred`, or `unknown`, the last split by whether the post landed. A `Run` is one `dispatchStoryNotifications` (or one `sendDailyTldr`) call: an ingest run, a forced run (`opts.force` skips both scheduler gates), or the Workflow retry of the `notify` step (`safeStep` with `rethrowErrors: true`). `Crash` stops a run between any two steps.

| Model action | Code (`apps/web/worker/`) |
|---|---|
| `DRead`, `DigestSkip` | `notify/index.ts` `readDigestNotificationRow`, `classifyDigestSkip` |
| `CanClaim` / `Claim` (`DClaim`, `HClaim`, `TClaim`) | `notify/index.ts` `claimDelivery` (one upsert) |
| `DSend`, `HSend`, `TSend` | `notifier.sendDigest` / `sendStory` through `attemptSend`; `pickDigestHighlight` |
| `Record`, `RowStatus` | `notify/index.ts` `recordDelivery`, `ROW_STATUS`; `recordSkipped` for an empty pick |
| `DItems` | `notify/posted-events.ts` `recordDigestItems` |
| `HGate` | `digestReason === "sent" \|\| recentDigest` in `dispatchStoryNotifications` |
| `TQuery` | `buildTrendingQuery` status filter |
| `TPosted` | `loadPostedEvents` (`POSTED_STATUSES`) and `dedupReason` |
| Email `Load`, `Claim`, `Send`, `Release` | `subscribe/send.ts` `sendEmailLane`, `claimStamp`, `releaseStamp`; `mail/send.ts` `sendSubscriberEmail` |

`bin/check` greps for the exact code fragment behind each action (its `ANCHORS` list). A missing anchor stops the run before TLC starts, because the code moved and the model may no longer describe it.

## Scope and bounds

- 3 runs, one channel, one local date, one story X (the top card story, also trending eligible). Channels are independent because every row is keyed by `(channel, item_id)`, so one channel stands for all four. That holds for these safety properties only: `budgetSpent` is shared across channels within one dispatch, but it can only stop a send, never add one.
- Free choices, taken as worst case: trending hours, cap, gap and rank bar can pass or fail on any run. `HIGHLIGHT_WINDOW_MS` is still open. `loadDigest` may find no snapshot. `recordDigestItems` succeeds when it runs.
- Not covered: `forceSendDigest` (the admin action sends with no claim; resending is its job), `previewDigest` (staging chat), the trending cap and diversity pick, the day-card step, Facebook feed reconciliation inside `sendStory` (it only turns `unknown` into `sent`), weekly mail (`last_weekly_sent` uses the same `claimStamp`/`releaseStamp` pair, so Finding 3 applies to it by the same reasoning), and liveness (a crashed claim stays `sending` and the post is missed, by design).

## When you change covered code

1. Run `bin/check`. A `MISSING` anchor names the model action to re-read. A `WARN` lists covered files changed since the sync commit.
2. Edit `tla/PublishOnce.tla` or `tla/EmailOnce.tla` so that the action does what the new code does, and update the anchor fragment in `bin/check`.
3. Rerun. Read any violation, and the state graph of a pass, with the pstack `/statechart` skill on the `.out` file that `bin/check` names. It prints each violation as its shortest path in plain words.
4. **Real bug or modeling error?** Replay the trace against the code: each step names a model action, and the table above gives its function. If every step is something the code can do (two runs reading before either writes, a crash after a send), it is a real bug. Report it and do not change the model. If a step does something the code cannot (an action that skips a check the code makes), fix the model and say so in the change.
5. When the code was fixed on purpose, move the row in `EXPECTED` from `finding` to `pass`.
6. Move the sync commit forward only after you confirm that the models describe the covered code at the new commit.

## Coverage record

- Sync commit: `b50597a5` (`SYNC_COMMIT` in `bin/check`, kept equal to this line).
- `apps/web/worker/notify/index.ts`: `dispatchStoryNotifications`, `classifyDigestSkip`, `claimDelivery`, `recordDelivery`, `ROW_STATUS`, `sendDigestHighlight`, `pickDigestHighlight`, `recordSkipped`, `buildTrendingQuery`, `NOTIFY_MAX_ATTEMPTS`
- `apps/web/worker/notify/posted-events.ts`: `recordDigestItems`, `loadPostedEvents`, `POSTED_STATUSES`
- `apps/web/worker/ingest/publish.ts`: `notifyChannels` (`rethrowErrors: true`), `sendEmailDigest`
- `apps/web/worker/subscribe/send.ts`: `sendEmailLane`, `swapStamp`, `claimStamp`, `releaseStamp`
- `apps/web/worker/mail/send.ts`: `sendSubscriberEmail`

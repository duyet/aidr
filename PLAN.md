# PLAN.md

Whole-repo review of AI;DR, made read-only on 2026-12-04 at master `f910099a`.
Nine area audits (ingest, LLM, delivery, security, web and SSR, CI, D1, dead code, iOS and extension and email) read the code. The top findings were re-read by the planner before they went in here.

This plan does not repeat the two plan sets that already exist. Read them first:

- [`plans/README.md`](plans/README.md): plans 001 to 034. Its status column is stale, see unit M1.
- [`plans/ios-improve-2026-12/README.md`](plans/ios-improve-2026-12/README.md): iOS plans 001 to 013. They stay the iOS plan. This file adds only what they do not cover.

## How to read this

- **Evidence labels.** "Read" means the planner or an auditor opened the lines and followed the failure path. "Measured" gives the command. "Suspected" means the code path exists but the frequency or impact in production is not known. No remote D1 was queried and no test was run, so every Verify command is the check to run, not a result.
- **Paths** are relative to the repo root. `W/` is short for `apps/web/worker/`, `S/` for `apps/web/src/`, `T/` for `apps/web/worker/__tests__/`.
- **Files owned** is the full edit list of a unit. A unit edits nothing else. Units in one batch share no file.
- **Migrations.** iOS plan 004 claims `0080`. The numbers below (0081 to 0085) are provisional. Take the next free number at merge time. A migration lands before the code that needs it, and a deploy or a remote D1 write needs the owner (AGENTS.md).
- **Changelog rule.** A unit that changes a prompt, ranking or a model chain adds an EN and a VI entry to `S/content/releases/algorithm.ts`. Only A3 and C9 do, and they are in different batches.
- **Ship rule.** Each unit is a branch with no PR. `pnpm ship <branch>...` lands a batch (AGENTS.md).

## State of master today

Updated 2026-12-04 after `b214dd82` deployed green through the gated deploy (CI and validate, then migrations, then the Worker).

- **Batch A:** landed (`b4bb0577`, `99cfe89d`).
- **Batch B:** B1–B7 and B9 landed (`b214dd82`, migrations 0082–0085). B8 landed with ledger lane A (token charts read the 7-day retention). B10 waits on the owner's crawler pick.
- **Delete:** the no-comments sweep removed about 3,100 lines of restating comments, dead functions and unused exports (`1770cad9`). Test-only exports were kept on purpose.
- **Boundaries done:**
  - 2: `SendResult` is a tagged union and the fallback reasons are records.
  - 3: REST and MCP share `worker/admin/routes.ts`, the gate runs once, and Clerk claims are typed.
  - 8: `subscribe()` takes one typed input.
  - 11: the extension renders from one display story.

  The design notes are in `plans/architect-*.md`.
- **Batch C:**
  - C3 is done except the `handlers.ts` file split. C4 is done; the question of whether a thrown email send may have been delivered is still open.
  - C1 and C7 are running.
  - C2, C5 and C10 follow C1.
  - C6, C8 and C9 wait on the owner.
- **Open PRs:** #1192 is web release-please (never auto-merge). #1090 is the Cloudflare account move.

## Priorities

| ID | Unit | Pri | Batch | Needs |
|---|---|---|---|---|
| A1 | Deploy waits for green CI, and a flaky pnpm store lookup cannot fail it | P0 | A | none |
| A2 | A skipped watchdog tick leaves the 30-minute alarm alone, and two triggers start one run | P1 | A | none |
| A3 | Article text cannot steer the model, and a null score is not a real 0 | P1 | A | none |
| A4 | Story, day and week pages render once per language, not once per query string | P1 | A | none |
| A5 | Subscribe cannot be used to flood a third party's inbox | P1 | A | none |
| A6 | A step that fell back to its default is recorded as failed | P2 | A | none |
| A7 | A backfilled summary is logged and its source list is written in one batch | P2 | A | none |
| A8 | One vote click is one D1 batch and reads one story | P2 | A | none |
| A9 | The feed's trending-posts query uses an index | P2 | A | migration |
| A10 | A failed JWKS lookup returns 401 and is cached for 30 seconds | P2 | A | none |
| A11 | A Facebook 5xx is checked against the Page feed | P2 | A | none |
| A12 | Telegram media reasons name the host, and a 429 does not use up an attempt | P2 | A | none |
| A13 | The daily reel gives each secret only to the step that uses it | P2 | A | none |
| A14 | An HTML mail with unclosed anchors cannot burn the email Worker | P2 | A | none |
| A15 | One App Store Connect client with a timeout, and uploads happen before deletes | P2 | A | none |
| A16 | Dead files are deleted | P2 | A | none |
| A17 | A cancelled macOS job is rerun once before an issue is filed | P2 | A | none |
| A18 | Root scripts are tested, and `pnpm config` stops shadowing pnpm | P2 | A | none |
| A19 | The pnpm bump has its own Renovate group | P2 | A | none |
| A20 | A feed item never shows the other language's summary | P2 | A | none |
| A21 | A re-rank writes only the rows whose score moved | P2 | A | none |
| A22 | A send stuck in `sending` raises an alert | P2 | A | none |
| A23 | HTML responses carry security headers, CSP in report-only | P2 | A | owner checks zone HSTS |
| A24 | The new-tab helpers are importable and tested by behaviour | P2 | A | owner answers one language question |
| A25 | Source adapters share one HTML entity decoder | P3 | A | none |
| A26 | The Hugging Face sitemap fallback survives UTC midnight | P3 | A | none |
| A27 | CORS lists exact preview hosts | P3 | A | none |
| A28 | Python CI helpers have tests and `__pycache__` is ignored | P3 | A | none |
| B1 | A failed post-deploy smoke rolls the Worker back | P2 | B | A1, owner dry run |
| B2 | One attempt ledger stops backfills re-sending the same rows every run | P2 | B | A3, migration |
| B3 | An unchanged TL;DR input is not sent to the model again | P2 | B | migration |
| B4 | A confirm link opened by a mail scanner does not subscribe | P2 | B | A5 |
| B5 | A replayed Clerk webhook cannot overwrite newer state | P2 | B | migration |
| B6 | Every admin mutation leaves an audit row with an actor | P2 | B | migration |
| B7 | A Jev outage trips a breaker | P2 | B | A3 |
| B8 | The token charts say 7 days, the window the table keeps | P2 | B | none |
| B9 | One definition each for `looksVietnamese`, the UTC+7 offset and `escapeHtml` | P3 | B | A12 |
| B10 | Bulk crawler list covers the user agents #1140 names | P3 | B | owner picks agents |
| C1 to C10 | Refactors behind an `/architect` pass, sweeps and owner decisions | P3 | C | see Boundaries |
| L1 to L3 | Units that wait for the iOS lanes | P1 to P3 | after lanes | lanes merged |
| M1 | Plan and issue bookkeeping | P2 | manager | none |

P0 here means "production cannot take a deploy reliably". Nothing found loses reader data today.

---

## Batch A: run now, no file overlap

No Batch A unit touches a file owned by `feat/ios-r1-design`, `feat/ios-r1-reliability` or `feat/ios-read-like` (their file lists are under "After the iOS lanes").

### A1. Deploy waits for green CI, and a flaky pnpm store lookup cannot fail it (P0)

- **Goal.** A push to master applies migrations and deploys only after lint, types and tests pass on that commit. A pnpm store lookup that prints nothing skips the cache.
- **Evidence (read).** `.github/workflows/deploy-web.yml:23-31`: `migrate` has no `needs`, so production D1 migrations run beside CI, not after it. `deploy-web.yml:51-61`: `STORE_PATH=$(pnpm store path --silent)` feeds `actions/cache@v6`. Run 47148745156 failed with "Input required and not supplied: path" and left master undeployed (#1218). The same 11-line block is copied in `ci.yml:39-49`, `validate.yml:61-71`, `migrate-d1.yml:42-52`. `deploy-web.yml:28` passes `secrets: inherit` to a job that needs one token.
- **Files owned.** `.github/workflows/deploy-web.yml`, `ci.yml`, `validate.yml`, `migrate-d1.yml`, new `.github/actions/setup-pnpm/action.yml`.
- **Change.** One composite action for node, pnpm, the store path (`|| true`) and a cache step with `if: env.STORE_PATH != ''` and `continue-on-error: true`. Add `workflow_call` to `ci.yml` and `validate.yml` and make `migrate` need them. `workflow_dispatch` stays the hotfix path with no gate. Pass only `CLOUDFLARE_API_TOKEN` to `migrate-d1.yml`.
- **Verify.** `actionlint .github/workflows/*.yml`, then the next master push shows `migrate` waiting on CI in `gh run view`.
- **Risk.** A red CI now blocks deploys. That is the point, and the dispatch path stays open. Do not touch `ios.yml` (lane).

### A2. A skipped watchdog tick leaves the alarm alone, and two triggers start one run (P1)

- **Goal.** The 30-minute Durable Object alarm fires on schedule while the GitHub watchdog is healthy, so the GA4 and Facebook post-stat syncs that ride it run. Two triggers that arrive together start one run.
- **Evidence (read, planner re-read).** `W/ingest-scheduler.ts:58-70`: `canStart` calls `setAlarm(now + 30m)` before `shouldSkipIngest` decides. `.github/workflows/ingest.yml:11-14` posts every 15 minutes, and `W/ingest-schedule.ts:104` sends that tick down the scheduled path. So each tick, skipped or not, moves the alarm out. It fires only when GitHub misses two ticks in a row. `maybeSyncGa4Insights` and `syncFacebookPostStats` are called only from `alarm()` (`:30-49`). Suspected in production: no alarm timestamps were read. Second defect: `last_started_at` is written after the D1 persist and `NEWS_INGEST.create()` (`:88-103`), so two triggers inside that window both pass the gate (suspected, no duplicate run observed).
- **Files owned.** `W/ingest-scheduler.ts`, `W/ingest-schedule.ts`, `T/ingest-scheduler-start.test.ts`, `T/ingest-schedule.test.ts`, `apps/web/ALGORITHM.md` (Scheduling section only).
- **Change.** Call `setAlarm` only after both skip checks pass, keep `ensureArmed` for the skipped path. Write `last_started_at` inside the gate when it passes and roll it back when `create()` fails. `force` still bypasses.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/ingest-scheduler-start.test.ts worker/__tests__/ingest-schedule.test.ts` with two new cases: a skipped tick leaves `getAlarm()` unchanged, and a second `canStart` before `markStarted` is skipped.
- **Risk.** A failed `create()` that is not rolled back blocks ingest for 25 minutes. After deploy, the owner confirms with `wrangler tail` that the alarm fires.

### A3. Article text cannot steer the model, and a null score is not a real 0 (P1)

- **Goal.** Fetched titles and summaries reach the model fenced as untrusted data. A score field that is `null` or `""` drops the entry.
- **Evidence (read).** Only the cluster prompt says its input is untrusted (`W/dedupe.ts:690`). `scoreBatchPrompt` (`W/llm.ts:1288`), `translatePrompt` (`:1793`), `tldrPrompt` (`:2271`), the TL;DR repair prompt (`:2336`) and `enSummaryPrompt` (`W/en-summary.ts:134`) embed fetched text with no notice. TL;DR bullets are not link-filtered (`:2195`) and go to email, Telegram and Facebook. Exploitability is suspected, not shown. `sanitizeScoreResults` (`W/llm.ts:1370-1395`, planner re-read) uses `Number(x)` and skips only NaN, so `Number(null)` is 0: a `relevance: null` row is dropped as irrelevant or set to `rejected`, and a null `i` becomes item 0. The doc comment above it promises the opposite.
- **Files owned.** `W/llm.ts`, `W/en-summary.ts`, `T/llm.test.ts`, `T/en-summary.test.ts`, `S/content/releases/algorithm.ts` (EN and VI entry).
- **Change.** Reuse the existing `escapePromptPayload` and untrusted fence (already used in `suggestions.ts`, `mail/compose.ts`, `notify/story-summary.ts`) in the five prompts. Strip URLs from TL;DR bullets. Add a strict number helper that accepts a finite number or a numeric string only. Import the fence from where it lives today. C2 moves it.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/llm.test.ts worker/__tests__/en-summary.test.ts src/content/releases/algorithm.test.ts`, with prompt-contract cases and a `relevance: null` case.
- **Risk.** A prompt change can move scores. Run `pnpm --filter @aidr/web agent run --steps tldr --wait` as a dry run before the deploy (ALGORITHM.md "Dry runs").

### A4. Story, day and week pages render once per language (P1)

- **Goal.** The edge cache key for pages that read only `lang` is path plus `lang`. A 404 and the canonical 307 are cached briefly. This is the open part of #1140.
- **Evidence (read, planner re-read).** `S/lib/edge-cache.ts:62-80`: only `ref`, `fbclid`, `gclid`, `utm_*`, `mc_*` are dropped. `/abc12345?lang=en&msclkid=X` or any `&x=N` is a new key with the same HTML, a full SSR and a `cache.put`. A crawler can make keys without limit. `sharedMaxAge` returns 0 for any non-200 (`:158-166`), so a miss on a well-formed id costs 2 to 3 D1 reads (`S/lib/story-queries.ts:272-295`) each time, and a legacy URL throws a 307 each time (`S/routes/$slug.tsx:36`). Traffic share is not measured.
- **Files owned.** `S/lib/edge-cache.ts`, `S/lib/edge-cache.test.ts`, `S/routes/$slug.tsx`.
- **Change.** For story, `/date`, `/week` and neutral pages keep only `lang` in the key. Keep the full query for `/` and routes with `validateSearch`. Store a 404 for at most 60 s and the canonical 307 for 1 h, with the client still getting a non-public header. Bump `EDGE_CACHE_VERSION`.
- **Verify.** `pnpm --filter @aidr/web exec vitest run src/lib/edge-cache.test.ts`, then `.agents/skills/verify-aidr/bin/verify-aidr doctor` and two curls of one story with different junk params: the second shows `HIT`.
- **Risk.** A route that does read another param would serve the wrong page. The allow-list must come from the route definitions, and the test asserts each route family.

### A5. Subscribe cannot be used to flood a third party's inbox (P1)

- **Goal.** One address gets at most 3 subscribe mails a day and one an hour, whatever the caller's IP.
- **Evidence (read, planner re-read).** `W/subscribe/handlers.ts:173-193` limits only by hashed IP and skips the limit when the IP is null. Every POST for a confirmed address queues a settings-change mail (`:203-228`) and every POST for a pending one queues a confirm mail (`:271`). Rotating IPs floods one inbox from the aidr sender domain.
- **Files owned.** `W/subscribe/handlers.ts`, `T/subscribe.test.ts`.
- **Change.** A per-address window through the existing `checkRateLimit` path, keyed by the address hash. The response stays identical in every case so it reveals nothing. Add `WHERE confirmed = 0` to the upsert's `DO UPDATE` (closes the small race left from the old Held item).
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/subscribe.test.ts`.
- **Risk.** A real user who retries four times in a day gets no fourth mail and no error. Acceptable.

### A6. A step that fell back to its default is recorded as failed (P2)

- **Goal.** A failed `load-sources` or `dedupe` step shows as failed on the run and does not reset every source's streak.
- **Evidence (read).** `W/workflow-step.ts:71-94` returns the fallback and records nothing unless the caller passes `steps`. `W/ingest/fetch.ts:34`, `W/ingest/dedupe.ts:253` and `W/ingest/source-health.ts:89` pass none. A failed `load-sources` gives zero sources, the run still sets `sourceHealthComplete` (`W/workflow.ts:276`), `W/run-stats.ts:102` writes `sourceHealth: {}`, and the next run resets all streaks (`W/ingest/source-health.ts:240-253`). A failed `dedupe` is logged as "0 new". Also `W/ingest/fetch.ts:104` parses source config JSON inside a step with 3 retries, so a malformed config waits through the backoff four times.
- **Files owned.** `W/workflow-step.ts`, `W/ingest/fetch.ts`, `W/ingest/dedupe.ts`, `W/ingest/source-health.ts`, `T/workflow-step-interruption.test.ts`, `T/ingest-steps.test.ts`.
- **Change.** Pass `{ steps }` on the three calls. Record a `failed` line in `safeStep`. Leave `sourceHealthComplete` false when sources are empty or a step failed. Throw `NonRetryableError` on the config parse error.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/workflow-step-interruption.test.ts worker/__tests__/ingest-steps.test.ts worker/__tests__/source-health.test.ts`.
- **Risk.** `W/health.ts` may alert more often. That is a true signal.

### A7. A backfilled summary is logged and written in one batch (P2)

- **Evidence (read).** `W/ingest/backfill.ts:145-171`: up to 5 separate writes per row, one awaited INSERT per source. A failure after the first insert leaves a partial source list that the existing-sources guard then skips forever. It never calls `prepareItemContentChangeLog`, which `W/ingest/write.ts:372`, `W/admin/handlers.ts:260` and `W/suggestions.ts:469` all do. `ContentChangeReason` already has `"backfill"` (`W/d1-bind.ts:165`).
- **Files owned.** `W/ingest/backfill.ts`, `T/backfill-content.test.ts`.
- **Change.** One `env.DB.batch` per row: update, content log with reason `backfill`, QA invalidation, delete plus insert of sources.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/backfill-content.test.ts`.
- **Risk.** Idempotency moves from the SELECT guard to the delete plus insert. Test a second run over the same row.

### A8. One vote click is one D1 batch and reads one story (P2)

- **Evidence (read, planner re-read).** `W/votes.ts:69-110`: five sequential round trips (rank read, vote read, write, rank read, rank update). Both rank reads use `RANK_SIGNAL_JOIN` (`W/ranking.ts:219-242`), whose grouped subqueries are not tied to the item, so each click aggregates all merged items and all votes twice. `plans/README.md` deferred this because it shared `votes.ts` with plan 006, which is done.
- **Files owned.** `W/votes.ts`, `W/ranking.ts`, `T/votes.test.ts`.
- **Change.** Add a per-item rank signal query beside the global join (the bulk re-rank keeps the global one). Put the write, the re-read and the rank update in one `db.batch`.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/votes.test.ts`, and compare `meta.rows_read` on a local D1 seeded with 2,000 merged rows before and after.
- **Risk.** The per-item query must return the same rank as the global join. Assert equality over a fixture in the test.

### A9. The feed's trending-posts query uses an index (P2, migration)

- **Evidence (read).** `S/routes/api/feed.ts:50-57` runs `getTrendingPosts` on every `/api/feed`. `S/lib/trending-posts.ts:30-39` filters `channel IN (...)` and sorts by `posted_at DESC`. `notifications` has only its primary key `(channel, item_id)` (`apps/web/migrations/0014`) and is never pruned.
- **Files owned.** New `apps/web/migrations/0081_notifications_posted_idx.sql`.
- **Change.** `CREATE INDEX IF NOT EXISTS idx_notifications_channel_posted ON notifications(channel, status, posted_at DESC)`.
- **Verify.** `pnpm --filter @aidr/web run check:migrations`, then `EXPLAIN QUERY PLAN` on a local D1 shows a SEARCH on the index and no temp B-tree.
- **Risk.** None beyond the migration gate. Owner applies.

### A10. A failed JWKS lookup returns 401 and is cached for 30 seconds (P2)

- **Evidence (read).** `W/admin/clerk.ts:53-54` fetches JWKS with no timeout and no try/catch. A network error makes admin routes return 500. A failed reply caches nothing, so each well-formed forged token refetches through our own `/__clerk` proxy. `S/lib/clerk-auth-fn.ts:57-63` runs the same verifier for vote, submit and suggest. Amplification size is suspected.
- **Files owned.** `W/admin/clerk.ts`, `T/admin-clerk.test.ts`.
- **Change.** 3 s timeout, try/catch to a 401, a 30 s negative cache.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/admin-clerk.test.ts`.
- **Risk.** A real Clerk outage now reads as signed out for 30 s at a time, not as an error page.

### A11. A Facebook 5xx is checked against the Page feed (P2)

- **Evidence (read, planner re-read).** `W/notify/facebook.ts:359-361`: "No JSON, or a 5xx: the post may already be on the Page", yet it returns an ambiguous error without reading the feed. Only the timeout path (`:343`) calls `reconcileUnanswered`. `RATE_LIMIT_CODES` (`:49`, `:365-367`) returns exactly what the fallthrough returns.
- **Files owned.** `W/notify/facebook.ts`, `T/facebook-notify.test.ts`.
- **Change.** Send the 5xx and non-JSON branch through `reconcileUnanswered`. Delete `RATE_LIMIT_CODES` and its branch.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/facebook-notify.test.ts`.
- **Risk.** Reconcile needs the Page token to read the feed. Without it the result stays "unknown, quiet", same as today (#1142, owner).

### A12. Telegram media reasons name the host, and a 429 does not use up an attempt (P2)

- **Evidence (read).** The single-photo reason (`W/notify/telegram.ts:1192`) and the photo-album reason (`:1236`) carry no host. Those are the strings in #1144, so the alert cannot say which host Telegram refuses. Other paths already name it (`:725`, `:834`, `:1153`). Nothing under `W/notify/` reads `retry_after`: a 429 is recorded as `failed` with attempts plus 1 (`W/notify/index.ts:1035`), and after 3 the story is excluded for good (`:115`, `:540`). The 429 part is suspected, no production 429 was seen.
- **Files owned.** `W/notify/telegram.ts`, `W/notify/types.ts`, `W/notify/index.ts`, `T/telegram-story-media.test.ts`, `T/notify-delivery.test.ts`.
- **Change.** Append the host to both reasons. Treat a 429 like the existing budget-exhausted case (`index.ts:1008-1019`), which keeps the row retryable without counting an attempt.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/telegram-story-media.test.ts worker/__tests__/notify-delivery.test.ts`, then preview in the Telegram staging chat before production.
- **Risk.** Alert titles change, so Bugsink may open one new group.

### A13. The daily reel gives each secret only to the step that uses it (P2)

- **Evidence (read, planner re-read).** `.github/workflows/daily-reel.yml:98-113` sets the Facebook Page token, the Telegram bot token, the admin token and the YouTube secrets at job level. `pnpm install` (`:127`) and `npx --yes hyperframes@0.8.96` (`:181`) run with all of them in the environment.
- **Files owned.** `.github/workflows/daily-reel.yml`.
- **Change.** Move each secret to the `env` of the step that needs it.
- **Verify.** `actionlint`, then a `workflow_dispatch` with `dry_run=true`.
- **Risk.** A missed step fails the next live run. The dry run catches it.

### A14. An HTML mail with unclosed anchors cannot burn the email Worker (P2)

- **Evidence (measured by the auditor).** `apps/email/src/body.ts:31`: the anchor regex runs on the whole HTML body and is superlinear. The same regex on a repeated `<a href="x" ` took 3.4 s at 12 KB and 26.7 s at 24 KB in node. It is reached after `resolveSender` passes, so a verified contributor can trigger it. The Worker dies and the mail is dropped without a row.
- **Files owned.** `apps/email/src/body.ts`, `apps/email/src/intake.ts`, `apps/email/test/intake.test.ts`.
- **Change.** Cap the HTML to the same 20k slice `splitBody` uses before any regex, and bound the quantifiers.
- **Verify.** `pnpm --filter @aidr/email test` with a 24 KB adversarial case that must finish under 50 ms.
- **Risk.** Long HTML mails are cut earlier. `splitBody` already cuts at 20k.

### A15. One App Store Connect client with a timeout, uploads before deletes (P2)

- **Evidence (read).** `apps/ios/scripts/asc-listing.mjs:788-797` deletes every current screenshot and only then uploads the new ones, with no fetch timeout and no retry. `signAppStoreJwt` is defined twice (`asc-listing.mjs:332`, `testflight-notes.mjs:118`). Five scripts each wrap `fetch` with no timeout. A hung request in `ci-signing.mjs`, which runs before every TestFlight build, waits for the 90-minute job limit.
- **Files owned.** New `apps/ios/scripts/asc-client.mjs`, `asc-listing.mjs`, `testflight-notes.mjs`, `testflight-confirm.mjs`, `testflight-crashes.mjs`, `ci-signing.mjs`, and their `*.test.mjs`. No lane touches these.
- **Change.** One client for the token, fetch with timeout and bounded retry, and the error shape. Upload first, then delete.
- **Verify.** `cd apps/ios && node --test scripts/*.test.mjs`.
- **Risk.** The signing script is on the release path. Keep its behaviour identical apart from the timeout, and follow the one-reused-cert rule.

### A16. Dead files are deleted (P2)

Proof and list are in the Delete section, group 1. **Files owned:** every file in that group, `packages/ui/index.tsx`, `packages/ui/README.md`. **Verify:** `pnpm --filter @aidr/web check-types && pnpm --filter @aidr/web test`. **Risk:** low, each has a no-caller grep.

### A17. A cancelled macOS job is rerun once before an issue is filed (P2)

- **Evidence (read).** Run 47163243018: the `build` job queued 21 minutes and was cancelled, no step failed. `.agents/skills/aidr-issue-loop/scripts/issue-loop.mjs:579` lists only jobs whose conclusion is `failure`, so #1220 says "No failed job was listed" (`:227`).
- **Files owned.** `.agents/skills/aidr-issue-loop/scripts/issue-loop.mjs`, `issue-loop.test.mjs`.
- **Change.** In `planCi`, a red run with no failed job gets one `gh run rerun --failed`. File only if the second attempt is red.
- **Verify.** `node --test .agents/skills/aidr-issue-loop/scripts/issue-loop.test.mjs`.
- **Risk.** A real failure that reports no failed job is filed one run later.

### A18. Root scripts are tested, and `pnpm config` stops shadowing pnpm (P2)

- **Evidence (read, one command run).** `scripts/facebook-page-token.test.ts` matches no vitest `include` (`apps/web/vitest.config.ts:16`) and the root has no script for it. `pnpm config --help` in the repo prints pnpm's own help, so the root `config` script and the alias promised at `README.md:134` never run. `apps/web/package.json` keeps a duplicate `config` script.
- **Files owned.** Root `package.json`, `apps/web/package.json`, `README.md` (line 134 only).
- **Change.** Add a root `test:scripts` and call it from `test`. Remove both `config` scripts and the README alias. `pnpm sync-env` is the one name.
- **Verify.** `pnpm run test:scripts`, and `rg -n "pnpm config" README.md CLAUDE.md apps` returns nothing.
- **Risk.** None.

### A19. The pnpm bump has its own Renovate group (P2)

- **Evidence (read).** PR #1215 failed CI on 5 of its last 8 runs with `ERR_PNPM_FROZEN_LOCKFILE_WITH_OUTDATED_LOCKFILE`. It bumps `packageManager` to 12.26.0 and leaves `pnpm-lock.yaml` alone. `renovate.json:4-17` puts every non-major bump in one PR, so the pnpm bump blocks the rest. Root cause is suspected.
- **Files owned.** `renovate.json`.
- **Change.** A separate group for the `packageManager` bump.
- **Verify.** The next Renovate run opens two PRs and the dependency one is green.
- **Risk.** None.

### A20. A feed item never shows the other language's summary (P2)

- **Evidence (read).** `S/lib/rss.ts:133-137` `renderedSummary` falls back to the other language both ways, and `S/lib/rss.test.ts:350-355` pins it. `S/lib/day-markdown.ts:150`, CLAUDE.md and AGENTS.md all say the columns never fall back. Blank `title_vi` is handled three ways (`home-markdown.ts:76`, `day-markdown.ts:141`, `rss.ts:128`).
- **Files owned.** `S/lib/rss.ts`, `S/lib/rss.test.ts`, `S/lib/home-markdown.ts`, `S/lib/day-markdown.ts`.
- **Change.** Drop the fallback and use one blank-title rule. The written rule wins over the test, so the test changes.
- **Verify.** `pnpm --filter @aidr/web exec vitest run src/lib/rss.test.ts` and the day and home markdown tests.
- **Risk.** A Vietnamese feed item with no `summary_vi` shows no summary. That is the stated rule.

### A21. A re-rank writes only the rows whose score moved (P2)

- **Evidence (read; volume suspected).** `W/ingest/write.ts:266-269`: `RERANK_UPDATE_SQL` has no changed-score guard. The comment at `:262` puts the 72-hour window near 400 rows. At 48 runs a day that is about 19,000 row writes a day against the D1 Free limit of 100,000 that the repo says applies (`W/ingest-scheduler.ts:19-22`).
- **Files owned.** `W/ingest/write.ts`, `T/write-merge-rank.test.ts`.
- **Change.** Skip rows whose new score is within an epsilon of the stored one.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/write-merge-rank.test.ts`.
- **Risk.** An epsilon that is too wide freezes order. Use the rank's stored precision.

### A22. A send stuck in `sending` raises an alert (P2)

- **Evidence (read; frequency unknown).** `W/notify/index.ts:955-984`: a `sending` row is never reclaimed, by design, to avoid duplicates. Nothing watches how old such rows are. A step timeout between the claim and the record drops the post for good and silently.
- **Files owned.** `W/health.ts`, `T/health.test.ts`.
- **Change.** A health check that alerts on `sending` rows older than 15 minutes. No auto-retry.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/health.test.ts`.
- **Risk.** One more alert kind. It needs a dedupe key per row.

### A23. HTML responses carry security headers, CSP in report-only (P2)

- **Evidence (read).** A search for HSTS, CSP and frame-ancestors header names over `S/`, `W/`, `public/` and `wrangler.toml` finds nothing outside tests. `public/_headers` holds cache rules only.
- **Files owned.** `S/server.ts` (the final wrapper at `:461-475`), new `S/lib/security-headers.ts` and its test.
- **Change.** `withSecurityHeaders` on HTML responses: `frame-ancestors`, `nosniff`, Referrer-Policy, and `Content-Security-Policy-Report-Only`. HSTS only after the owner checks the Cloudflare zone setting.
- **Verify.** `pnpm --filter @aidr/web exec vitest run src/lib/security-headers.test.ts`, then `curl -sI https://aidr.today/` after deploy.
- **Risk.** An enforcing CSP would break the analytics loaders and the Telegram Instant View. Report-only first, and read `docs/decisions/telegram-instant-view.md`.

### A24. The new-tab helpers are importable and tested by behaviour (P2)

- **Evidence (read).** `apps/extension/js/newtab.js` is 2,135 lines and 81 functions with no exports, and calls `main()` at load. Its only test (`chrome-copy.test.js`) matches regexes over the source text. `settings-panel.js` (680) and `story-dialog.js` (686) have no tests.
- **Files owned.** `apps/extension/js/newtab.js`, new `apps/extension/js/format.js` and its test, `apps/extension/scripts/build.js` (the file allow-list near line 87).
- **Change.** Move the pure title, time and day helpers to one module with behaviour tests. Nothing else moves.
- **Verify.** `pnpm --filter @aidr/extension test`, then load the unpacked build once.
- **Risk.** A file missing from the build allow-list is missing from the store zip. **Owner question first:** single-language VI mode keeps an English title with an "EN" badge (`newtab.js:185-195`), which conflicts with the no-fallback rule. Until answered, the tests pin today's behaviour and say so.

### A25 to A28 (P3, short)

| ID | Evidence (read) | Files owned | Change | Verify |
|---|---|---|---|---|
| A25 | `W/sources/xai.ts:8` and `W/sources/anthropic.ts:31` hold a byte-identical `decodeHtml` that decodes `&amp;` first and knows one numeric reference, so `&#8217;` survives in titles | both files and their tests in `T/` | Use `decodeHtmlEntitiesOnce` from `S/lib/plain-text.ts` | `pnpm --filter @aidr/web exec vitest run worker/__tests__ -t "anthropic\|xai"`. Risk: a title changes once, so its dedupe key changes once |
| A26 | `W/sources/huggingnews.ts:348-350` uses the UTC day only and a bare `fetch` | that file, `T/huggingnews.test.ts` | Fetch yesterday and today, a 404 on today is empty, use `W/sources/http.ts` | `pnpm --filter @aidr/web exec vitest run worker/__tests__/huggingnews.test.ts` |
| A27 | `W/subscribe/cors.ts:33-40` allows any `*.pages.dev` host that starts with `aidr` or `duyet-`, and `localhost` in production (`:23`) | that file, `T/cors.test.ts` | Exact preview hosts, localhost only outside production | `pnpm --filter @aidr/web exec vitest run worker/__tests__/cors.test.ts` |
| A28 | Only `perf_history_test.py` matches the CI pattern, `ios.yml:198-199` appends `|| true`, `apps/ios/scripts/__pycache__/` shows as untracked | root `.gitignore`, new `apps/ios/scripts/pick_simulator_test.py`, `test_retries_test.py`. Not `ios.yml` | Tests with small fixtures, ignore `__pycache__` | `cd apps/ios && python3 -m unittest discover -s scripts -p '*_test.py'` |

---

## Batch B: after Batch A lands

Each unit names the Batch A unit whose file it shares. Units inside Batch B share no file.

### B1. A failed post-deploy smoke rolls the Worker back (P2, after A1)

- **Evidence (read).** `.github/workflows/deploy-web.yml:90-197`: a deploy, then three smokes that only `exit 1`. No rollback anywhere in `.github` or the deploy scripts. The deploy job is `cancel-in-progress: true` (`:34-36`), so a newer push can cut a deploy part way.
- **Files owned.** `.github/workflows/deploy-web.yml`, `apps/web/ALGORITHM.md` (ops section: migrations are additive only).
- **Change.** Record the previous version id, run `wrangler rollback` on `failure()` after a successful deploy step, set `cancel-in-progress: false` on the deploy job.
- **Verify.** `actionlint`. A production dry run needs the owner.
- **Risk.** A rollback under a migration that is not additive breaks the old code. Hence the additive rule in the same unit.

### B2. One attempt ledger stops backfills re-sending the same rows (P2, after A3, migration)

- **Evidence (read; call counts derived from code, not measured).** `buildMissingTranslationQuery` (`W/backfill.ts:71`) takes the newest 45 EN items with no VI row, with no window and no attempt count, and `W/workflow.ts:315` runs it even when the live translate step just failed. With the chain down that is about 150 provider attempts a run (15 slices, up to 5 calls each, 2 ids per chain, `W/llm.ts:2038-2066`). `W/ingest/backfill-en-summary.ts:141` only reports guard-rejected rows, and `buildMissingEnSummaryQuery` (`W/en-summary.ts:44`) selects them again: up to 6 calls a run. `buildUnscoredItemsQuery` (`W/backfill.ts:128`) selects every unscored published row of any age, 15 a run. 502 and 503 are never added to the skip map (`W/llm.ts:884`).
- **Files owned.** `W/backfill.ts`, `W/ingest/backfill-translate.ts`, `W/ingest/backfill-en-summary.ts`, `W/ingest/backfill-score.ts`, `W/en-summary.ts`, `W/workflow.ts`, new `apps/web/migrations/0082_item_llm_tries.sql`, `T/backfill.test.ts`, `T/en-summary.test.ts`.
- **Change.** One table `item_llm_tries(item_id, kind, tries, last_try_at)` with a cap and a cooldown, read by the three backfill queries. Skip the translate backfill in a run where the live translate step got 0 of N.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/backfill.test.ts worker/__tests__/en-summary.test.ts worker/__tests__/schedule.test.ts`. After deploy, compare `llm_calls` per run by task for one day before and after.
- **Risk.** A cap that is too low leaves a story untranslated after a long outage. Add an admin reset, or let the cooldown expire.

### B3. An unchanged TL;DR input is not sent to the model again (P2, migration)

- **Evidence (read).** `shouldRefreshExistingSnapshot` (`W/tldr.ts:129`) is age-only at 3 h (`:17`). An empty `bullets_vi` forces a rebuild on every run (`:162`), so a degraded chain re-bills the full bilingual prompt each 30 minutes. `W/notify/story-summary.ts` already has a content-hash cache (`readCached`).
- **Files owned.** `W/tldr.ts`, `T/tldr.test.ts`, new `apps/web/migrations/0083_tldr_input_hash.sql`.
- **Change.** Store a hash of the item set and prompt version on the snapshot. Skip the call when it matches, with a bounded retry count for the empty-VI case.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/tldr.test.ts worker/__tests__/tldr-keep.integration.test.ts`.
- **Risk.** A stale TL;DR if the hash leaves out an input. Hash everything the prompt embeds.

### B4. A confirm link opened by a mail scanner does not subscribe (P2, after A5)

- **Evidence (read, planner re-read).** `S/routes/api/subscribe.confirm.ts:36-58` is a GET that confirms, applies `set_*` settings from the query, sends the welcome mail and notifies the owner. Link prefetchers and mail scanners issue GETs.
- **Files owned.** `S/routes/api/subscribe.confirm.ts`, the subscribe page route under `S/routes/`, `W/subscribe/handlers.ts`, `T/subscribe.test.ts`.
- **Change.** GET lands on a page whose button POSTs. Mails already sent carry the old link, so the GET keeps working until the last pending token expires, then is removed in the same unit's follow-up commit.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/subscribe.test.ts`, then `verify-aidr drive subscribe`.
- **Risk.** One more click lowers confirm rate. Experience call for the owner: a page that auto-submits by script would defeat scanners that do not run scripts and keep one click.

### B5. A replayed Clerk webhook cannot overwrite newer state (P2, migration)

- **Evidence (read; likelihood suspected).** `W/clerk-users.ts:41-54` upserts email and `email_verified` unconditionally, and `updatedAt` is the delivery time, so a late retry of an older event wins. `email_verified` decides who may mail `submit@aidr.today`. `W/clerk-webhook.ts:69` parses `svix-id` and stores nothing (the one Held item still open).
- **Files owned.** `W/clerk-webhook.ts`, `W/clerk-users.ts`, `T/clerk-webhook.test.ts`, `T/clerk-users.test.ts`, new `apps/web/migrations/0084_clerk_webhook_ids.sql`.
- **Change.** Store `svix-id` with a short retention and guard the upsert with the payload's own `data.updated_at`.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/clerk-webhook.test.ts worker/__tests__/clerk-users.test.ts`.
- **Risk.** A wrong guard drops real updates. Test equal timestamps.

### B6. Every admin mutation leaves an audit row with an actor (P2, migration)

- **Evidence (read).** `writeAudit` (`W/admin/handlers.ts:122-135`) writes time, action and detail, with no actor column (`migrations/0015_admin_audit.sql`). It is not called in `pushItems`, `upsertSource`, `deleteSource`, `updateItem`, `unmergeItems`, `undoUnmerge`, `reprocessToday` or `backfillTags`. MCP passes the literal `"mcp"`.
- **Files owned.** `W/admin/handlers.ts`, `W/admin/auth.ts`, `W/admin/mcp.ts`, `S/routes/api/admin.$.ts`, `T/admin.test.ts`, new `apps/web/migrations/0085_admin_audit_actor.sql`.
- **Change.** Add the column, resolve the actor once after the auth gate, audit the eight handlers.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/admin.test.ts`.
- **Risk.** `writeAudit` swallows errors, so the migration must be applied before the code or rows are lost silently. Land C3 only after this.

### B7. A Jev outage trips a breaker (P2, after A3)

- **Evidence (read; impact suspected).** `callSystemOne` (`W/systemone.ts:166`) has none of the chat chain's 404, 429 or per-run timeout breakers. `W/ingest/score.ts:97` runs one step per 5 rows, so a Jev timeout adds 30 s a batch, about 4 minutes for 40 items.
- **Files owned.** `W/systemone.ts`, `W/llm.ts` (export the breaker only), `T/systemone.test.ts`.
- **Verify.** `pnpm --filter @aidr/web exec vitest run worker/__tests__/systemone.test.ts`.
- **Risk.** A breaker that trips too early sends every item down the chat fallback, which costs tokens.

### B8. The token charts say 7 days (P2)

- **Evidence (read).** `W/llm-call-log.ts:10,133` keeps `llm_calls` for 7 days. `S/lib/system-queries.ts:512,521` reads 14, and `S/components/system/TokenBurnCard.tsx:16-17` and `DitherCharts.tsx:263` label it "14 days".
- **Files owned.** `S/lib/system-queries.ts`, `S/components/system/TokenBurnCard.tsx`, `S/components/system/DitherCharts.tsx`, `S/components/system/token-burn.test.tsx`, `S/lib/system-queries.test.ts`.
- **Change.** Read and label 7 days. Keeping 14 would double the largest table.
- **Verify.** `pnpm --filter @aidr/web exec vitest run src/components/system/token-burn.test.tsx src/lib/system-queries.test.ts`.

### B9. One definition each for three copied helpers (P3, after A12)

- **Evidence (read).** `looksVietnamese` with the same regex in `S/lib/display-title.ts:5-10` and `W/tldr-lang.ts:2-7`. The UTC+7 offset written three ways (`S/lib/day-archive.ts:35`, `calendar-queries.ts:11`, `trends-query.ts:14`). `escapeHtml` in `W/mail/markdown.ts:4` (leaves the apostrophe), `W/notify/alert.ts:54`, `W/email-intake/ack.ts:5`, `S/lib/locale-response.ts:161`.
- **Files owned.** Those nine files, `W/time.ts`, one new `S/lib/escape-html.ts`.
- **Verify.** `rg -n "function escapeHtml|function looksVietnamese" apps/web/worker apps/web/src` returns one hit each, then `pnpm --filter @aidr/web test`.
- **Risk.** The stricter `escapeHtml` changes mail output by one entity. The mail snapshot tests show it.

### B10. The bulk crawler list covers the agents #1140 names (P3, owner picks)

- **Evidence (read).** `S/server.ts:274-281` returns 403 before any cache lookup for Semrush, Ahrefs, DataForSeo and DotBot. Elevenlabs, which #1140 names, is not in `ROBOTS_BLOCKED_CRAWLERS` (`S/lib/sitemap.ts:135-140`).
- **Files owned.** `S/lib/sitemap.ts` and its robots test.
- **Change.** Add the agents the owner picks from one UTC day of Workers Observability CPU by user agent, measured after A4 ships.
- **Not planned:** per-story static prerender. A deploy per story update fights the 30-minute ingest. The cross-colo tier now covers stories and archives (perf/cpu-1210, objects gzipped); add an R2 lifecycle rule expiring `html/` after 3 days before it deploys, so expired copies do not accumulate.

---

## Batch C: refactors and sweeps, one module at a time

Run `/architect` first where the Boundaries section says so. These units touch files that Batch A and B edit, so they start after both. Units in this batch that share a module run in the order given.

| ID | Unit | Files owned | Verify | Note |
|---|---|---|---|---|
| C1 | `llm.ts` split into transport, breaker, JSON, score, translate, TL;DR | `W/llm.ts` to `W/llm/*.ts`, importers, `T/llm.test.ts` | `pnpm --filter @aidr/web check-types && pnpm --filter @aidr/web test` | Boundary 1. No behaviour change, no changelog entry |
| C2 | One JSON extractor, one model-chain parser, the prompt fence leaves the paused review module | `W/jev-panel/executor.ts`, `W/translation-qa.ts`, `W/translation-review.ts`, new `W/llm/prompt-safety.ts` | same | After C1. `parseJudgment` (`executor.ts:153`) copies `parseJson` (`llm.ts:1219`) without the stray-closer repair. `parseModelChain` (`translation-qa.ts:220`) equals `parseModels` (`llm.ts:544`) |
| C3 | Admin router is a table with the gate applied once | `S/routes/api/admin.$.ts` (1,149 lines, 62 `segments[0] ===` branches), `W/admin/handlers.ts` (1,926 lines) to `W/admin/routes/*.ts` and `W/admin/handlers/*.ts`, `T/admin.test.ts` | `pnpm --filter @aidr/web exec vitest run worker/__tests__/admin.test.ts` plus a new test that every table entry is behind the gate and `/me` is the only exception | Boundary 3. After B6 |
| C4 | `SendResult` is a tagged union, Telegram fallback reasons are records | `W/notify/types.ts`, `index.ts`, `telegram.ts`, `facebook.ts`, `W/mail/send.ts`, `W/subscribe/send.ts`, tests | notify test files | Boundary 2. After A11, A12. Settles whether a thrown email send may have been delivered (`mail/send.ts:59-73`, suspected) |
| C5 | Cluster LLM calls leave `dedupe.ts` | `W/dedupe.ts` (1,225 lines, 19 exports), new `W/cluster-llm.ts`, `W/ingest/merge.ts`, `T/dedupe.test.ts` | `pnpm --filter @aidr/web exec vitest run worker/__tests__/dedupe.test.ts` | After A6. Move `clusterPrompt`, `requestClusters`, `clusterSimilar` (`:672-800`) |
| C6 | One story URL canonicaliser for ingest and submissions | `W/sources/registry.ts`, `W/ingest/dedupe.ts`, `W/submissions.ts`, tests | `pnpm --filter @aidr/web exec vitest run worker/__tests__/ingest-steps.test.ts` | Boundary 5. **Owner first:** a read-only D1 count of items whose URL has `utm_` or a fragment. Ids are `sha256(url)` (`W/ingest/dedupe.ts:122`), so a change can re-admit stored stories as new |
| C7 | One env resolver for 11 route files | the 11 files under `S/routes/api/`, `S/lib/system-api.ts` | `check-types` and `test` | After B4, B6. Keep the `?? {}` fallback in `webhooks.clerk.ts` |
| C8 | Tables that only grow get retention | new `W/retention.ts`, `W/workflow.ts`, tests | `pnpm --filter @aidr/web exec vitest run worker/__tests__/schedule.test.ts` | After B2. `notifications`, `workflow_runs`, `item_content_log`, `item_reads`, `admin_audit`, `translation_review_attempts` have none. Deleting rows needs the owner's windows |
| C9 | Model-chain comments match the chains, and the 6% id leaves second place | `apps/web/wrangler.toml`, `S/content/releases/algorithm.ts`, `apps/web/ALGORITHM.md` | `pnpm --filter @aidr/web exec vitest run src/content/releases/algorithm.test.ts` | `wrangler.toml:160-163` says openai ids 404, yet luna heads the TL;DR chain. `z-ai/glm-latest` finishes 5 of 85 cluster calls per the algorithm.ts entry and each miss waits the 20 s first-token cap. A chain change needs the eval key (#832, owner) |
| C10 | Exports nobody uses, legacy env names, system overview scans | see Delete groups 2 and 3, and `S/lib/system-queries.ts:884-897` | `check-types` and `test` | After C1, C3. P3 |

---

## After the iOS lanes merge

Files the three lanes own (from `git diff --stat master...<branch>`):

- **`feat/ios-r1-design`** (44 files): `apps/ios/AIDR/{App/RootView,Archive/*,Brief/Brief{CoverPage,EndPage,StoryPage,VideoPage},Story/{StoryHeader,StoryHero,StoryScreen},Today/*}.swift`, AIDRKit `ArchiveCalendar`, `ArchiveWeekEdition`, `BriefFreshness`, `BriefVideoLayout`, `FreshnessLabel`, `ShareCardStyle`, `ShareCardView`, `StoryDetail`, `StoryFreshness`, `TodayModel`, and their unit and UI tests.
- **`feat/ios-r1-reliability`** (37 files): `.github/workflows/ios.yml`, `apps/ios/project.yml`, `AIDRApp.swift`, `RootView.swift`, `BriefStore.swift`, `RootHost.swift`, `Settings/*`, `ShareComposer.swift`, AIDRKit `APIClient`, `AppStoreFixture`, `BriefVideo`, `ContentClient`, `DebugHooks`, `Models`, `NotifyScheduler`, `RefreshJob`, `AIDRUITests/*`, `AppStore/check-screenshots.py`, `plans/ios-improve-2026-12/README.md`.
- **`feat/ios-read-like`** (22 files): `Brief/{BriefCoverPage,BriefDayPage,BriefEndPage,BriefPager,BriefReadControls,BriefStoryPage,BriefTab,ReadingMarks}.swift`, `Story/{StoryActions,StoryLikeButton,StoryScreen}.swift`, `Today/StoryRow.swift`, AIDRKit `BriefReadFilter`, `ReadState`, `StoryLikes`, and tests.

The lanes overlap each other on `RootView.swift`, `StoryScreen.swift`, `StoryRow.swift`, `BriefCoverPage`, `BriefEndPage`, `BriefStoryPage` and four UI test files. Merge them one at a time and rebase the next.

### L1. A branch push runs build and unit tests only (P1, after `feat/ios-r1-reliability`)

- **Evidence (measured with `gh run list --limit 300`, 12-02 14:42 onward).** `ios` ran 69 times: median 62 minutes, 22 green, 20 failed, 27 cancelled. The last green master run (47147487222) spent 51.4 of 73 minutes in the UI journey (`ios.yml:152-154`). Pushes to `feat/ios-*` cancel each other. The repo is public, so the cost is feedback time and macOS queue wait, which is also what #1220 hit.
- **Files owned.** `.github/workflows/ios.yml`, `.github/workflows/ci.yml` (move the node and python script tests from `ios.yml:58-64` to Ubuntu).
- **Change.** Build and unit tests on branch pushes. UI journey and perf on master and on dispatch.
- **Verify.** `gh run list --workflow ios.yml --limit 20 --json createdAt,updatedAt,headBranch`: branch median under 15 minutes.
- **Risk.** A UI regression shows on master, not on the branch. iOS plan 010 (deterministic UI tests) lowers that.

### L2. One load-failed view (P3, after design and read-like)

`TodayView`, `StoryScreen`, `BriefTab` hold the same `wifi.slash` and "Thử lại" view, with variants in `BriefDayPage`, `DayScreen`, `WeekScreen`, `CalendarTab`. **Files owned:** new `apps/ios/AIDR/Common/LoadFailedView.swift` and those seven. **Verify:** `rg -c 'Thử lại' apps/ios/AIDR` drops from 4 to 1, and the UI journeys pass on CI. Leave the 214 inline `lang == .vi ?` ternaries alone: a string catalog is a separate decision.

### L3. The existing iOS plans

Plans 009 and 011 Part B wait for `feat/ios-read-like` (and `feat/ios-clerk` for 011 B), as their README says. Plans 001, 002, 006, 007, 008, 010, 013 and 004 (web only) can run now per that README, but 001, 002 and 010 share `RootHost.swift`, `DebugHooks.swift` and the UI tests with `feat/ios-r1-reliability`, so they are safer after it.

**Can run now, no lane overlap (P3):** `ReaderStyle.snapshot` at `apps/ios/AIDRKit/Sources/AIDRKit/ReaderPrefs.swift:144` is `nonisolated(unsafe)`, written on the main thread and read off it (suspected, worst case one wrong frame). Replace with `OSAllocatedUnfairLock<ReaderPrefs>`. Owns `ReaderPrefs.swift` and `AIDRKitTests/FontTests.swift`. Verification needs the macOS job.

---

## Delete

Bias: delete before anything else is built on top. Every row has the command that showed no caller.

**Group 1, unit A16 (confirmed, delete now).**

| File or symbol | Proof |
|---|---|
| `apps/web/worker/index.ts` | A copy of `scheduled()` and the DO exports in `S/server.ts:456-457,478`. `wrangler.toml:3` has `main = "src/server.ts"`. `git grep -n "worker/index" -- apps/web ':!*.md'` is empty (planner ran it) |
| `S/components/system/LlmSection.tsx` (124 lines) | `git grep -n LlmSection -- apps packages` shows only its own definition (planner ran it) |
| `S/lib/sources-fn.ts` | `git grep -nw fetchSourceNames` shows only the definition. Check `S/lib/server-fn-registry.ts` in the same commit |
| `S/lib/aidr-guide.ts` | One-line re-export, no importer. `aidr-guide.test.ts` never imports it; rename the test for what it reads |
| `W/jev-panel/index.ts` | Barrel, every consumer imports a submodule |
| `apps/web/scripts/sync-secrets.ts`, `check-migration-order.ts` | `rg -n "sync-secrets\|check-migration-order" -g '!node_modules' -g '!pnpm-lock.yaml' .` is empty. The live script is `check-migrations.ts --local-order` |
| `apps/web/smoke/issue-189-run-details.ts` | No caller in any script or workflow |
| `apps/web/public/design-preview.html` | A scratch page served in production. It links `/src/styles.css`, which the built site does not have. No reference |
| `docs/pr-previews/*` (8 PNG, 710 KB) | No reference |
| `packages/ui/header/AuthButtons.tsx`, `Icons.tsx`, `ui/dropdown-menu.tsx` and their `index.tsx` lines | App imports of `@aidr/ui` name only Badge, Button, Card, Input, Separator, Sheet, Skeleton, Table, Tabs, ErrorBoundary |
| `AidrGlassGroup`, `apps/ios/AIDR/App/AidrCompat.swift:88-99` | `rg -n -w AidrGlassGroup --glob '*.swift' apps/ios` shows only the definition. No lane touches the file |
| `validateSubmission` (`S/lib/submit-fn.ts:25`), `validateSuggestion` (`S/lib/suggest-fn.ts:34`) and their tests | `rg -n "validateSubmission\|validateSuggestion" src worker scripts --glob '!*.test.*'` shows the two definitions. The real server functions use `.validator((input) => input)` (`:57`, `:60`), so add a real shape check there in the same commit. Keep `validateSuggestionText` and `validateSubmissionUrl` |

**Group 2, unit C10 (confirmed, wait for the modules to settle).**

- No caller anywhere: `inferTranslationDirection` (`W/translation-qa.ts:114`), `titleSimilarity` (`W/dedupe.ts:233`, test only), `getLearnedKeywords`, `getClientLang`, `publicReadTool`, `openWeekHasStories`, `openWeekStoryCount`, `openWeekLead`, `NEWS_SITEMAP_CONTENT_TYPE`, `SpriteIcon`, `EXTENSION_URL`, `IOS_URL`.
- Exported for tests only, decide one by one: `shouldRunJevDebate`, `trendingBudget`, `storyPhotoUrl`, `MAIL_LOGO_URL`, `parseSourceInsertRows`, `attachLlmCallsToRuns`, `QA_CRITERIA_VERSION`, `_parseTranslateRowsForTests` (`W/llm.ts:1755`, a test hook in production code).
- About 150 more names are exported and used only inside their own file. Not worth chasing by hand. If wanted, add `knip` as a CI check and let it hold the line.
- Dead by config: `ANYROUTER_DECISION_MODEL = ""` since 2026-10-16 keeps `decisionModelId`, `SCORE_DECISION_TIMEOUT_MS` and a 15 s reservation in `scoreChatTimeoutMs` (`W/llm.ts:1444`) alive for a hop that never runs.

**Group 3, owner decides, then delete.**

| Item | Size | What the owner has to say |
|---|---|---|
| JEV review panel: `W/jev-panel/**`, `AdminJevVerdicts.tsx`, 4 test files | about 3,041 lines | `JEV_PANEL_ENABLED` is in no `wrangler.toml` var and `scripts/sync-env.ts` syncs none of `JEV_PANEL_*`. Is it set as a production secret? If not, cut it, debate mode first. Leave the table |
| Paused translation review: `W/translation-qa.ts` (1,773), `translation-review.ts` (1,157), `translation-review-queue.ts` (444) | about 3,400 lines | Only `ensureEnglishCandidates` and `escapePromptPayload` are live. Plan 005 is the rollout. Resume it or cut the paused path |
| Legacy env names: `TELEGRAM_CHAT_ID` (`W/notify/telegram.ts:993-1005`, `W/admin/handlers.ts:792`), `ANYROUTER_QA_MODEL` (`W/translation-qa.ts:244-250`), `CLERK_SIGN_IN_URL` and friends and `BUGSINK_API_TOKEN` in `.env.example` | small | Which names does production hold? If only `TELEGRAM_CHAT_ID` exists, removing the fallback stops the Vietnamese broadcast |
| `contributor_emails`, `contributor_email_sends` (migration 0040) | 2 tables, 4 indexes | No code reads or writes them. Confirm they are empty on remote D1, then a drop migration |
| `apps/web/scripts/clean-stored-titles.ts` | 140 lines | Did the cleanup run? Keep `unmerge-pairs-728.ts` and `fixtures/unmerge-728` until the #733 apply |
| `videos/releases/*/index.html` | 24 files, 1.2 MB each | Generated by `videos/releases/scripts/build.mjs:661` from `film.json`, while `videos/README.md` says "Sources only". Untrack if the build regenerates them offline. `videos/` is 57 MB of the 61 MB tracked (measured with `git ls-files | du`), and 17.6 MB is byte-identical copies between `aidr-launch` and `aidr-launch-9x16`. Do not rewrite history |
| `.audit/` (untracked, 8 todo files) | n/a | Seven are unchecked skeletons whose issues are closed or merged. Move the live wishes (comment sweep, 4K launch video, daily video variety, Vietnamese voice eval) to issues, then delete. It is not in git, so deletion is final |
| `idx_items_status`, `idx_items_category_published_at` | 2 indexes | Suspected redundant. Run `EXPLAIN QUERY PLAN` first |

**Comment noise.** Measured 15,597 comment lines to 131,128 code lines (10.6%). Worst files: `W/sources/catalog.ts` 25%, `S/lib/seo.ts` 24%, `W/notify/telegram.ts` 21%, `W/telegram-iv.ts` 19%, `W/dedupe.ts` 18%. 145 comment lines cite issue numbers. Commit #1009 already did a pass. No sweep unit: trim history comments in a file when a unit already owns it.

---

## Boundaries

Where `/architect` should run before code. Each entry gives the shape that crosses the boundary today and why it hurts.

1. **`W/llm.ts` and its callers (unit C1).** 2,479 lines hold transport (`streamCompletion`, `raceTimeout`), the breaker maps, the call log, prompts and parsers. `callAnyrouter` takes a bag of 12 optional fields with two overlapping callbacks: `accept` (`:1054`) skips `recordRunOutcome`, `validate` (`:1080`) records `bad_output`. The breaker keys by `task+model` for a 404 and by `model` alone for a 429, which is the cross-talk between review and TL;DR that `wrangler.toml` comments describe. `TranslateInput`, `EnSummaryInput` and `ScoreInput` are near-copies of `{ i, title, summary }`, hand-built by each backfill.
2. **Delivery result (unit C4).** `SendResult` (`W/notify/types.ts`) is a set of exclusive booleans (`ambiguous`, `quiet`, `budgetExhausted`, `withheld`). Callers branch on four flags (`W/notify/index.ts:1327-1361`, `telegram.ts:1120`). Target: a tagged union of sent, rejected, unknown, deferred, withheld. Telegram fallback reasons are a `string[]` of hand-built `reason@host` strings parsed back with `startsWith` (`telegram.ts:173-176`, `:1092`). Target: `{ code, host, detail }`.
3. **Admin surface (unit C3).** REST and MCP both cast bodies "as" handler types (`W/admin/mcp.ts:134-178`, `S/routes/api/admin.$.ts:271,283,305`), so there is no shared parser and no route table. `ClerkPayload` is an index-signature bag used for admin decisions (`W/admin/clerk.ts:3-9`).
4. **Workflow step payloads.** `safeStep` returns the same value for "found nothing" and "failed, here is the fallback" (A6 patches the three worst callers; the type should carry the difference). `MergePlan` crosses `step.do` as `SerializedMergePlan` arrays with optional fields kept for old replays (`W/ingest/merge.ts:64,271-274`), and `NewRow[]` and `Map<string, ItemScore>` cross as arrays rebuilt with `jsonMap`. `IngestContext.steps` is a mutable array written from 20 or more files, and a step outcome is an (action, reason) string pair that `W/health.ts` parses again. `plans/README.md` rejected splitting `NewsIngestWorkflow` without characterization tests. That still holds: architect the payload types first.
5. **Story identity (unit C6).** `FetchedItem.url` is both identity and display. Ingest hashes the raw string, submissions canonicalise first (`W/submissions.ts:100-106`).
6. **`FeedItem`.** One type covers full and collapsed rows: `stripItemDetail` (`S/lib/feed-fn.ts:36-48`) nulls `summary`, `summary_vi` and `sources`, so a consumer cannot tell "no summary" from "stripped". It has no `source_lang`, so `S/lib/day-card-pick.ts` guesses the language from diacritics. That is the open half of plan 025 and it means editing every feed SELECT.
7. **Edge cache and routes.** The cache key does not know which params a route reads (A4 patches it with an allow-list; the route definition should be the source). `x-aidr-edge-fresh` is an internal hint carried on the Response, and a response path that skips the strip step leaks it.
8. **Subscriber token.** `unsubscribe_token` is one bearer string for unsubscribe, preference read and write, feedback votes and settings confirm, and it sits in URLs (`/api/subscribe?token=`, `/feedback?t=`). `subscribe()` takes 12 positional `unknown` arguments (`W/subscribe/handlers.ts:141-154`).
9. **Rank signal read.** `RANK_SIGNAL_JOIN` returns `merged_members` as a JSON string built over all merged items and serves both the bulk re-rank and the single-story vote (A8 adds the narrow read).
10. **Daily reel state.** Split across the Actions cache (`STATUS.json`, evicted after about 7 days), the Worker's `day_video_posts` and the day page. `videos/daily-news/scripts/publish.mjs:614` decides from the local rows only, while the watchdog reads D1 (`W/day-video-watchdog.ts:307`). A cache miss fails safe today (a missed post, not a double).
11. **Extension.** `newtab.js` passes the whole settings object and raw story JSON (`title_vi`, `summary_vi`) into about 80 renderers, and the language rule is applied per renderer, not once at a normalise step.

---

## Issues

All 29 open issues, read with `gh issue list --state open` on 2026-12-04.

| Issue | Maps to | Owner action |
|---|---|---|
| #1220 ios red on master | A17, then L1 | None if the rerun is green. Intake closes it |
| #1218 deploy-web red on master | A1 | **Rerun the deploy now** (`gh run rerun 47148745156`): master is not deployed |
| #1209 to #1212, #1214 video look PR3 to PR8 | No unit. The issue chain is the plan (PR3 first). `videos/daily-news/**` overlaps no unit here | None |
| #1213 video look PR7 | Owner-blocked | Confirm the music licence (#1015) |
| #1144, #1143 Telegram media rejected | A12 | After A12 ships, read one alert with the host, then decide to block or proxy that host |
| #1142 Facebook unknown outcome | Code fixed in `96f7299e`; A11 covers the 5xx branch | Give the Page token feed read permission |
| #1140 crawler CPU | A4, B10 | Measure CPU by path and user agent for one UTC day after A4. Decide on AI crawlers |
| #1139 JsonCut | Owner-blocked. The research comment says do not adopt | Close, or supply an account and key |
| #1027 sources blocking the Worker | Owner-blocked | The Bugsink events need a login to read |
| #1015 launch film follow-ups | Owner-blocked | Upload after the YouTube token is re-minted; music provenance |
| #962, #635 daily video missing | Code side done per the issue comments. Boundary 10 is the remaining design debt | Re-mint the YouTube token, publish the OAuth consent screen, set `YOUTUBE_BROKER_URL` |
| #919, #918 scorer signals | Owner-blocked. Measured on 12-03 (`docs/evals/score-signals-2026-12-03.md`): no variant beat production | Needs the eval key (#832) |
| #837 per-post stats | A2 unblocks the code that exists: `syncFacebookPostStats` runs only from the alarm that A2 fixes | YouTube Data API key and a page-insights token |
| #832 importance bands | Owner-blocked | Provision `ANYROUTER_LOCAL_API_KEY`. Never share the production key (#656) |
| #797, #793, #791, #758, #733, #728 unmerge chain | Owner-blocked. All need a remote D1 apply or a labelling decision | Decide the 145 held stories, approve the applies. Keep the unmerge scripts until then |
| #704 privacy and consent | Privacy page done per the 12-03 audit comment | Consent and region gating decision |
| #9 Dependency Dashboard | A19 | None |

### M1. Plan and issue bookkeeping (manager, P2)

The auditor checked each open plan against the code. `plans/README.md` is the manager's file; this plan does not edit it.

| Plan | Status in code | Proof |
|---|---|---|
| 005 | Landed | `0023`, `0024`, `0025` exist in order; `check:migrations` at `apps/web/package.json:12`. The review path itself is paused (Delete group 3) |
| 024 | Done | `W/ingest/write.ts:212-250,340-363` |
| 025 | Still partial | `looksVietnamese` in `weekly.ts:220,230,287`, `W/notify/story-summary.ts:126`. See Boundary 6 |
| 026 | Done | `W/mail/campaigns.ts:289,325-328,362-363` |
| 027 | Done | `W/suggestions.ts:1353` writes `needs_review` |
| 028 | Done | `W/admin/handlers.ts:401-406` |
| 029 | Done | `W/source-health.ts:130-136,172` |
| 030 | Done | `migrations/0050_subscriber_token_and_source_indexes.sql` |
| 031 | Done | `W/rate-limit.ts:67-80`, called at `W/workflow.ts:190` |
| 032 | Done | `S/lib/clerk-auth-fn.test.ts` |
| 033 | Done | `rg remixicon apps/web/src apps/web/worker` is empty |
| 034 | Todo | Themes, untouched |

- Flip those rows and close #420 and #422 to #429 (not #421).
- Held list: the JWKS-from-issuer gap is gone (`W/admin/clerk.ts:80-91`), the MCP failure counter gap is gone (`W/admin/mcp.ts:243-249`), the subscriber overwrite is fixed apart from the race A5 closes, the `svix-id` gap is B5.
- Rejected list: the `llm_calls` "older column shapes" line is stale (`W/llm-call-log.ts:85-95` is one INSERT), and the vote-join reason is gone (A8).

---

## Owner decisions in one place

1. Rerun the failed deploy (#1218). Approve each migration and deploy: 0081 to 0085.
2. Provision the offline eval key (#832). It unblocks #918, #919, C9 and any model-chain change.
3. Say which production secrets exist: `JEV_PANEL_*`, `TELEGRAM_CHAT_ID`, `ANYROUTER_QA_MODEL`. That decides about 6,400 lines in Delete group 3.
4. YouTube token, consent screen and `YOUTUBE_BROKER_URL` (#962, #635). Facebook Page token feed permission (#1142).
5. Unmerge applies and the 145 held stories (#733 chain).
6. Zone HSTS setting and the CSP policy (A23). Retention windows (C8). Crawler list (B10). Extension VI-mode title rule (A24). Confirm flow, one click or two (B4).
7. IP hashes: `W/rate-limit.ts:56-58` stores a bare SHA-256 of the IP in three tables, which can be reversed for IPv4 by enumeration. An HMAC needs a new Worker secret through `pnpm sync-env`. No unit until the owner agrees to add the secret.

## Considered and not planned

- Per-story static prerender for crawlers (#1140): see B10.
- Splitting `NewsIngestWorkflow`: still needs characterization tests first (Boundary 4).
- A comment sweep, and a hand sweep of the 150 file-local exports: low value, see Delete.
- Per-isolate Telegram host memory (`W/notify/telegram-host-health.ts:13-16`): only worth a KV or D1 table if alert counts stay high after A12.
- Pinning actions to digests: all are pinned by tag. No `pull_request_target`, no `workflow_run`, no untrusted `github.event` text in a `run:` step. Worth doing with a Renovate rule, P3, not a unit yet.
- The cluster call includes rows that later score below the relevance threshold (`W/workflow.ts:254`) and sends up to 300 existing titles each run. Suspected small. Measure `llm_calls` by task before planning it.
- Unscored items publishing at neutral relevance: withdrawn by the auditor. They are weak in the TL;DR pick (`W/digest/select.ts:160`) and excluded from trending (`W/notify/index.ts:546`).

## Not audited

Said plainly so nobody assumes coverage: `W/unmerge/plan.ts` (2,154 lines), `W/freshness/*`, `W/ingest/day-card.ts`, `W/telegram-iv.ts`, `W/media.ts` beyond its private-host checks, `W/mail/render.ts`, `W/mail/campaigns.ts` beyond plan 026, campaign AI output, source-adapter config as an SSRF path (admin-only), bundle weight (no current build to measure), `videos/**` scripts, and the vendored catalogs under `.agents/skills/`. iOS Swift findings come from reading, since tests run only on macOS CI.

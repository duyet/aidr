# Pipeline health, 2026-12-12

Status (2026-12-14, chore/plans-sweep): PARTIAL. Healthy at write time; code fixes shipped, the cluster gate is now verifiable (008c1557, sweep); the TL;DR chain is in flight, the rest is owner-only.

Item status (2026-12-14):

- DONE: Verdict and #1296: issue closed.
- OWNER-ONLY: Missing `GITHUB_ALERT_TOKEN` (four symptoms): secret; #1027 open, #1319 closed.
- DONE: Thumbnail dispatch warning: `worker/ingest/dispatch-thumbs.ts:13`, e73f3f9f.
- DONE: backfill-translate "kept the stored text": `worker/ingest/backfill.ts:59`, 7d982e1b.
- OWNER-ONLY: Gemma heads translate chain (32% served, 26 s wait): same call as model-prompt-upgrade decision 1.
- DONE: Cluster chain timeout, glm second id: removed in 6f5c014d.
- DONE: Cluster-unrelated gate verifiable: `agent audit` prints `clusterGate` (008c1557, sweep).
- IN FLIGHT: TL;DR is a one-id chain: `fix/tldr-chain` lane.
- OWNER-ONLY: Translation QA review paused: needs `ANYROUTER_LOCAL_API_KEY`, or keep it off.
- OWNER-ONLY: techcrunch-ai fails every run: disable it in the catalog (needs a migration) or choose another feed.
- OWNER-ONLY: #1144 images.ft.com and #1142 Facebook timeout: both needs-owner.
- DONE: backfill-en-summary, explain drain, stale sources: the doc says no action needed (not re-checked).

Window: `audit --runs 48` returned 30 runs (2026-12-11 16:10 to 12-12 05:40 UTC, about 13.5 h; 28 still have LLM attempt rows), read at 05:45 UTC. Every per-run count below covers that span only. Only the `diagnose` alert history and the `gh run list` counts reach back 48 h or more. Read-only: `verify-aidr doctor`, `verify-aidr pipeline`, `agent audit --runs 48`, `agent diagnose`, `gh` on #1296, #1319, #1027, #1144 and #1142.

## Verdict

Healthy now, degraded in places. Doctor passes: 50 runs in 24h, 0 failed tldr, 0 AnyRouter chain exhausted, last run clean, last digest and trending posts 1.5 h old, no failed notifications. #1296 describes 2026-12-10 and no longer reproduces; the monitor will close it.

## One missing secret explains four symptoms

`GITHUB_ALERT_TOKEN` is not set on the Worker (owner item). Everything the Worker would start on GitHub waits for a GitHub cron instead, and GitHub fires these crons a few times a day (measured with `gh run list`):

| Symptom                                                   | Evidence                                                                                                                              | Why                                                                                              |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| #1319 thumbnails: 0 of 8 newest resized                   | Story Thumbnails ran once a day on 12-10, 12-11 and 12-12 (one manual dispatch, two cron) against 48 ingest runs a day                | `dispatchThumbRender` returned silently without the token                                        |
| `day-video-missing` alert at 03:12 UTC on 12-11 and 12-12 | Daily Reel cron created 12-09 17:09, 12-10 18:42, 12-11 19:56 UTC, 14 to 16 h after the 03:30 cron slot; four failures 12-05 to 12-08 | the Worker's reel dispatch logs "token is not set" and relies on the cron                        |
| #1027 `source-blocked:release-*`                          | 4 alerts on 12-11 and 12-12 for codex, vllm, ollama, transformers; `failedRuns` is 0 or 1 now, so intermittent                        | unauthenticated `api.github.com` quota (60 an hour) shared with other Workers on the same egress |
| No `aidr-alert` GitHub issues from the Worker             | the owner-alerts path logs the same warning                                                                                           | Telegram DM is the only report                                                                   |

Fix: set `GITHUB_ALERT_TOKEN` (Actions read/write on `duyet/aidr`, Issues read/write) with `pnpm sync-env`. No code change replaces it. The thumbnail gap is now logged on every publishing run (commit below).

## Code fixes on this branch

| Commit                                                                    | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fix(web): warn when the thumbnail dispatch has no GitHub token`          | `dispatchThumbRender` warned nothing without the token; it now logs the same kind of line as the daily-reel path, only on a publishing, non-dry run. Test added.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `fix(web): stop calling a recheck without a better draft a batch failure` | `backfill-translate` wrote `translateItems.batch_failed` whenever it wrote 0 rows, and the run dashboard read `translated 0/N` as a failed step. 4 of 30 runs showed it (`translated 0/1`, `0/2`). In all four, every translate-task failure was followed by a served call and DeepSeek never failed, so a failed slice is unlikely, but the audit does not attribute calls to the backfill step, so a recheck that kept the stored text is inferred, not proven. The step now says `kept the stored text of N rows`, with no failure reason and state ok, unless a slice really failed (`titled < rows`). Test covers the dashboard state. |

## Provider and quota, not code

| Finding                                                                    | Evidence                                                                                                                                                                                                   | Note                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `google/gemma-latest` heads the translate chain and is mostly rate limited | 34 attempts in 28 runs: 11 ok, 20 `rate_limited`, 2 provider errors, 1 timeout; p50 26 s per attempt. The `deepseek/deepseek-v4-flash` fallback served 54 of 54 at p50 4.4 s. `summarize` on gemma: 0 of 3 | Each translate batch pays about 26 s before the fallback. Gemma first was an owner directive for Vietnamese quality (2026-11-07). Whether 32% served is worth 26 s is an owner call; reordering needs an `algorithm.ts` entry. |
| Cluster chain fully timed out once                                         | run 8a7a3820 (12-11 18:40 UTC): deepseek, glm-latest and gpt-5.6-luna all hit the 20 s cap, `llm-task-failing:cluster`; later runs fine. `z-ai/glm-latest` served 0 of 3 as second id                      | The title-similarity pass still ran. Stories from that run may need the `unmerge`/merge tooling if twins published.                                                                                                            |
| `cluster-unrelated:deepseek/deepseek-v4-flash`                             | alert on 12-11 10:10; `clusterRefs` in the 30 runs show `existingAnswered` equal to `existingKept` every time                                                                                              | The alert reads `stats.clusterGate`, which `agent audit` does not print. Not verifiable from here.                                                                                                                             |
| tldr is a one-id chain                                                     | `gpt-5.6-luna` 21 of 23 (1 timeout, 1 invalid response, max 50 s). Doctor 12-10 saw 1 failed tldr and 1 chain exhausted                                                                                    | By design (wrangler.toml comments). Adding a fallback needs the local bench key.                                                                                                                                               |
| `typesafe/jev` score                                                       | 109 of 124 ok, 15 `provider_error`, fallback to deepseek 8 of 8                                                                                                                                            | Fine.                                                                                                                                                                                                                          |
| Translation QA review is paused                                            | `TRANSLATION_REVIEW_ENABLED = "false"` since 2026-10-13 (#655/#656); `qa-translations: review paused` in 28 of 30 runs                                                                                     | No post-hoc translation scoring for two months. Needs `ANYROUTER_LOCAL_API_KEY` and a measured reviewer probe.                                                                                                                 |
| `techcrunch-ai` fails every run                                            | `failedRuns` 1307 (27 days), `source-blocked:techcrunch-ai` about every 6 h; no items in 7 d image coverage. From this host the feed answers 200                                                           | Cloudflare wall against Worker egress, like the sources disabled in 0057. Options: disable it in the catalog with a migration (silences about 4 DMs a day), or find another feed. Owner call; not changed here.                |
| #1144 `images.ft.com` HTTP 400                                             | last Bugsink event 12-02; host refuses Telegram and the Worker                                                                                                                                             | needs-owner, unchanged.                                                                                                                                                                                                        |
| #1142 Facebook trending timeout                                            | one event; the dispatcher never retries by design                                                                                                                                                          | needs-owner (Page read permission for reconcile).                                                                                                                                                                              |

## Quality notes, no action needed

- `backfill-en-summary`: 10 of 30 runs rejected 1 summary (206 to 293 characters against the new 200 cap, 12-11). Each row gets 3 tries then a 6 h cooldown; only 1 row is older than 24 h in the queue. 34 rows are settled as "no fact beyond the title".
- `explain` wrote 8 of 31 due in the latest run and 1 of 32 in another (model chain unavailable, retry next run). It drains.
- Stale sources in `diagnose`: `release-ollama` (2778 empty runs), `hf-models-moonshotai`, `hf-models-zai-org`, `hf-models-mistralai`, `hf-models-deepseek`, `cloudflare-blog`, `lastweekin-ai`. They are quiet publishers or sparse feeds; `release-ollama` is also hit by the GitHub quota above.

## Not verified

- The Worker's exact error text for `techcrunch-ai` and the `release-*` sources (Bugsink and Workers Logs need login).
- `stats.clusterGate` rates and the exact count of runs where cluster failed (only the 28 runs that still have `llm_calls` rows).
- Whether the 4 `backfill-translate` zeros were rechecks or real slice failures (no per-step call attribution).
- 24 to 48 h of per-run data: the audit gave 13.5 h.
- No deploy, no remote writes, no `check-types` (lead runs it).

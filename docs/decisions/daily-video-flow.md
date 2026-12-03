# Daily video flow: audit and redesign

Status: the redesign's in-repo parts are on branch `feat/video-flow`. Owner
actions are listed at the end. Written 2026-12-03.

Goal: the video for edition D is generated, reviewed, uploaded, attached to
`day_videos` and posted early in the local day, by about 08:00 to 09:00
Asia/Ho_Chi_Minh (ICT, UTC+7), right after the morning digest. It then
shows in every feed surface.

## Evidence

`gh run list -w daily-reel.yml -R duyet/aidr --limit 40` on 2026-12-03:

- None of the 40 runs from 10-25 to 12-03 succeeded. 39 failed and 1 (11-19) was cancelled.
- The `30 2 * * *` cron (09:30 ICT) started 5 to 22 hours late. In October
  it started 07:46 to 08:54 UTC. In November it started 09:07 to 12:50 UTC.
  The 12-01 cron ran at 12-01 19:48 UTC, which is 12-02 02:48 ICT. The 12-02
  cron ran at 12-03 00:56 UTC, which is 07:56 ICT.
- The run resolves its date when it starts (`TZ=Asia/Ho_Chi_Minh date +%F`).
  So a cron that fires past local midnight renders the next day before its
  digest. 12-01 got no run, and 12-02 and 12-03 each got one that started
  before 08:00 ICT.
- Run 47007411783 (12-03) failed on YouTube with "Token has been expired or
  revoked". `YOUTUBE_BROKER_URL` is empty in that run's env, so
  `yt-upload-api.mjs` skipped the Worker broker and used the direct refresh
  with the 11-30 secrets (`.agents/skills/aidr-youtube-upload/bin/yt-upload-api.mjs:87`).
  The visub cut failed too. Its Vietnamese YouTube description chain got
  `upstream_exhausted` (502) from `google/gemma-latest`. The English
  Telegram post and the Reel went out.
- The two runs before it failed on the visub cut (12-01 19:48 UTC) and on
  the Reel (11-30 12:07 UTC).

## Current flow (master 233f3cd5)

| # | Step | Owner | When | Evidence |
|---|---|---|---|---|
| 1 | Ingest writes the day's `tldr_snapshots` row | Worker, a Durable Object alarm every 30 min | all day | `apps/web/wrangler.toml:46` |
| 2 | Email digest | Worker `subscribe` | 07:00 ICT (00:00 UTC) | `worker/subscribe/send.ts:87` |
| 3 | Telegram and Facebook digest | Worker `notify` | 08:00 ICT (01:00 UTC) | `worker/notify/index.ts:113` |
| 4 | `daily-reel.yml` starts | GitHub cron `30 2 * * *` | 09:30 ICT nominal, really 14:46 ICT to 07:56 ICT the next day | `.github/workflows/daily-reel.yml:17`, Evidence |
| 5 | Resolve the date, restore `STATUS.json` from the Actions cache | runner | start of run | `daily-reel.yml:81-86` |
| 6 | `auto-script.mjs` fetches `/api/public?lang=en` and writes `script.json` (model chain, else a template) | runner | +5 min | `videos/daily-news/config.json:3` |
| 7 | Render 9:16 and 16:9 (ElevenLabs voice), then the gate. The gate is the only review in the automated path. | runner | +5 to 40 min | `daily-reel.yml` "Render", "Gate" |
| 8 | YouTube upload, then `agent day-video` writes `day_videos` | runner, `continue-on-error` | +40 min | `daily-reel.yml:161` |
| 9 | Facebook Reel | runner, `continue-on-error` | after 8 | `daily-reel.yml:172` |
| 10 | Telegram en `sendVideo`, recorded in `day_video_posts` | runner | after 9 | `daily-reel.yml:178` |
| 11 | visub cut: render, YouTube, Vietnamese day page, Telegram vi | runner | +45 to 100 min | `daily-reel.yml:194-215` |
| 12 | Setting a video edits the sent Telegram digest to add "▶ YouTube" | Worker admin API | at step 8 | `ALGORITHM.md:549-558` |
| 13 | Watchdog confirms every target, or DMs the owner once | Worker health check | 20:00 to 23:00 ICT | `worker/day-video-watchdog.ts:29-30` |

Surfaces before this branch:

- The day page `/date/D` shows the video (`src/routes/date.$date.tsx:192`).
- The homepage does not.
- `/api/feed` does not carry it. `getFeed` never reads `day_videos`
  (`src/lib/feed-queries.ts:430`).
- The iOS Brief makes a second request to `/date/D.md` and parses its
  "## Video" section (`AIDRKit/BriefVideo.swift:4,97`, `AIDR/Brief/BriefStore.swift:73`).
- The email digest shows a "Today's/Yesterday's video brief" card when a
  video exists at send time (`ALGORITHM.md:2559`). At 07:00 there is never
  one for today.

## Failure points

1. The GitHub cron is 5 to 22 hours late, and a fire past midnight renders
   the wrong day before its digest. This is the root cause of the evening
   video.
2. YouTube auth: the broker URL variable is unset, so runs use the direct
   refresh token. Google rejected it as expired or revoked on 12-03, 3 days
   after the secrets were updated on 11-30.
3. The visub translation has a single model in practice, so one upstream
   outage fails the Vietnamese cut.
4. Duplicate runs re-voice on a fresh runner. ElevenLabs had 37,495
   characters left on 12-03, and a run uses about 600.
5. The watchdog alerts at 20:00. That is 11 hours after the target time,
   too late to rerun and still hit the morning.
6. No review between render and publish beyond the automated gate.
   `aidr-video-review` is manual only.

## Manual steps

- A rerun after a miss:
  `gh workflow run daily-reel.yml -R duyet/aidr -f dry_run=false -f date=D`.
- Telegram on a `HAND_PUBLISHED` day:
  `node scripts/publish.mjs D --lang en|visub --steps telegram --prod`.
- YouTube re-auth (one-click mail or `yt-oauth.mjs`) and backfill
  (`youtube-backfill.yml`).

## Redesign

Target timeline for edition D (ICT):

| Time | Step | Hand-off |
|---|---|---|
| 07:00 | Email digest | |
| 08:00 | Telegram and Facebook digest (notify) | the same ingest run's health check |
| 08:05-08:35 | Worker `workflow_dispatch` of `daily-reel.yml` with `dry_run=false` and `date=D`, at the end of the first ingest run after 08:00. It retries each run until 10:00. | GitHub API |
| 09:00-10:15 | Render, gate, YouTube, `day_videos`, Reel, Telegram en, visub. A run takes 45 to 100 minutes, and most take 70 to 100. | `agent day-video`, `day_video_posts` |
| at attach | The digest gets its "▶ YouTube" button. `/api/feed`, the homepage and `/date/D` show the video. | D1 read |
| 10:00-14:00 | The watchdog confirms each target, or alerts once with the rerun command | owner DM / issue |
| 10:30 UTC+7 nominal | Cron backstop. It skips before 08:00 and when a live dispatched run of D exists. | |

This lands the video about 09:00 to 10:15, not the full 08:00 to 09:00
target. To hit that target, set `DISPATCH_HOUR_START = 7` in
`worker/daily-reel-dispatch.ts`, right after the 07:00 email digest:

- The video lands about 08:15 to 09:15.
- A fast run attaches the video before the 08:00 Telegram digest, which then
  gets its button when it is sent.
- The cost is that the video follows the 07:00 snapshot rather than the
  Telegram digest's.
- The test that pins the start to notify's `DIGEST_LOCAL_HOUR` changes with
  it.

This is the owner's call. The branch keeps 08:00, "right after the morning
digest".

Idempotency:

- The dispatch records `daily-reel-dispatch:D` in the run's
  `stats.alerts`. Before it posts, it also looks on GitHub for a run
  titled `Daily Reel D`. Either one stops a second dispatch.
- The backstop applies the same title test, so the Worker and the cron never
  both render a day.
- Every publish step already skips work it has done. `STATUS.json` is
  cached per date, and the day page and the Page's Reels are checked live.
  A rerun of D fills only the gaps.
- The date is an explicit input. A run never renders a day other than the
  one that was dispatched.

Feeds:

- `/api/feed` days carry `videos: { en, vi }`, each
  `{ youtube_id, short_id, title }` or `null`. This is an additive
  snake_case field read in the same D1 batch.
- The homepage shows the newest day's video above the lead story.
- Telegram keeps its `sendVideo` post, and the digest button edit now lands
  within the hour.
- Facebook keeps the Reel from the workflow.

Later work, not on this branch:

- An automatic rerun once at the watchdog's first check when a target is
  missing and no run is going. This needs a retry budget because of voice
  cost.
- A second model in the visub chain.
- A review gate (`aidr-video-review`) as an Actions step before the public
  steps.

## Changed on `feat/video-flow`

| Change | File |
|---|---|
| The Worker dispatches the day's run, 08:00 to 10:00 local | `apps/web/worker/daily-reel-dispatch.ts`, `worker/health.ts` |
| The cron moves to 03:30 UTC and becomes a backstop with a `plan` job guard | `.github/workflows/daily-reel.yml` |
| The watchdog window moves from 20-23h to 10-14h local | `worker/day-video-watchdog.ts` |
| `days[].videos` on `/api/feed` | `src/lib/feed-queries.ts`, `src/lib/types.ts` |
| The homepage video | `src/components/FeedDays.tsx` |
| Docs | `ALGORITHM.md`, `videos/daily-news/README.md`, `.agents/skills/aidr-daily-news/SKILL.md` |

No `algorithm.ts` entry: nothing here changes ranking, scoring,
clustering, prompts or a model chain.

## Owner actions

1. Give the Worker secret `GITHUB_ALERT_TOKEN` Actions read and write on
   `duyet/aidr`. It needs a fine-grained token, and it may not be set at
   all yet. Without the token, the Worker only logs a line and the cron
   backstop still runs late. With the token unset, no GitHub issues are
   filed either.
2. Set the repository variable `YOUTUBE_BROKER_URL` to the Worker's
   `/api/internal/youtube-token` URL. Uploads then use the Worker's
   token, which the health check keeps alive. If the Worker's own token is
   rejected too, re-auth through the one-click mail
   (`youtube-token-invalid`). No such issue is open on GitHub, but issues
   are filed only when `GITHUB_ALERT_TOKEN` is set.
3. Nothing to sequence on deploy. A master push deploys the Worker through
   CI, so the dispatch and the workflow guard ship together.

## iOS (not changed here)

- `AIDRKit/Models.swift` `Day`: decode `videos` as an optional
  `[String: DayVideoJSON?]`, where `DayVideoJSON` has `youtube_id`,
  `short_id` and `title`. Decode it with `try?` like `categoryCounts`.
- `AIDR/Brief/BriefStore.swift:73`: take the video from
  `feed.days.first { $0.date == date }?.videos[lang]`. A Short wins over
  the 16:9 video, as `BriefVideo.parse` does now. Keep `dayVideo(date:lang:)`
  only for `AIDR_BRIEF_VIDEO_DATE` days outside the feed window.
- This removes a request per refresh, and the Brief's video appears with the
  same feed fetch that shows the day.

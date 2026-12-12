# Daily video flow: audit and redesign

Status: shipped. The dispatch, the workflow guard, `days[].videos` and the homepage video are in master. What remains is the owner actions, the iOS follow-up and the later work below.

Goal: the video for edition D is generated, reviewed, uploaded, attached to
`day_videos` and posted early in the local day, by about 08:00 to 09:00
Asia/Ho_Chi_Minh (ICT, UTC+7), right after the morning digest. It then
shows in every feed surface.

## Manual steps

- A rerun after a miss:
  `gh workflow run daily-reel.yml -R duyet/aidr -f dry_run=false -f date=D`.
- Telegram on a `HAND_PUBLISHED` day:
  `node scripts/publish.mjs D --lang en|visub --steps telegram --prod`.
- YouTube re-auth (one-click mail or `yt-oauth.mjs`) and backfill
  (`youtube-backfill.yml`).

## Redesign

The GitHub cron ran 5 to 22 hours late, and a run that fires past local midnight renders the wrong day before its digest. So the Worker dispatches the day's run itself. From 12-09 the cron fired past midnight every day, its `plan` job skipped it as green, and nothing posted. The cron is gone. `daily-reel-kick.yml` dispatches the same run with the repository's own token, so the Worker's token is optional. Timeline for edition D (ICT):

| Time        | Step                                                                                                                                                               | Hand-off                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| 07:00       | Email digest                                                                                                                                                       |                                      |
| 08:00       | Telegram and Facebook digest (notify)                                                                                                                              | the same ingest run's health check   |
| 08:05-08:35 | Worker `workflow_dispatch` of `daily-reel.yml` with `dry_run=false` and `date=D`, at the end of the first ingest run after 08:00. It retries each run until 10:00. | GitHub API                           |
| 09:00-10:15 | Render, gate, YouTube, `day_videos`, Reel, Telegram en, visub. A run takes 45 to 100 minutes, and most take 70 to 100.                                             | `agent day-video`, `day_video_posts` |
| at attach   | The digest gets its "▶ YouTube" button. `/api/feed`, the homepage and `/date/D` show the video.                                                                    | D1 read                              |
| 10:00-14:00 | The watchdog confirms each target, or alerts once with the rerun command                                                                                           | owner DM / issue                     |
| from 08:00  | `daily-reel-kick.yml`, four crons an hour. Dispatches the run when none is titled `Daily Reel D`, until 20:00.                                                     | GitHub Actions                       |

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
- The kick applies the same title test, so the Worker and the kick never
  both render a day (a few seconds of race remain).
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

## Owner actions

1. Give the Worker secret `GITHUB_ALERT_TOKEN` Actions read and write on
   `duyet/aidr`. It needs a fine-grained token, and it may not be set at
   all yet. Without the token, the Worker only logs a line and the kick
   dispatches the run on its first fire after 08:00. With the token unset, no
   GitHub issues are filed either.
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

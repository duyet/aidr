# aidr.today — Feed Algorithm

How each `NewsIngestWorkflow` run turns raw sources into the ranked,
bilingual feed.

- [Overview](#overview)
- [Scheduling & coalesce](#scheduling--coalesce)
- [Audience metrics (GA4 snapshot)](#audience-metrics-ga4-snapshot)
- [Ingest HTTP / D1 contract](#ingest-http--d1-contract)
- [Dry runs, reruns and previews (admin / MCP)](#dry-runs-reruns-and-previews-admin--mcp)
- [Agent read surfaces](#agent-read-surfaces)
- [Ops pitfalls](#ops-pitfalls)
- [Pipeline (per ingest run)](#pipeline-per-ingest-run)
  - [1. Fetch](#1-fetch)
  - [1b. Per-source health + staleness](#1b-per-source-health--staleness)
  - [2. Dedupe](#2-dedupe)
  - [3. Enrich](#3-enrich)
  - [4. Score (decision router, then Jev, then LLM)](#4-score-decision-router-then-jev-then-llm)
  - [5. Merge (LLM + title similarity)](#5-merge-llm--title-similarity)
  - [5b. Semantic matching (embeddings, off)](#5b-semantic-matching-embeddings-off)
  - [6. Translate (LLM)](#6-translate-llm)
  - [7. Rank (pure code, `worker/ranking.ts`)](#7-rank-pure-code-workerrankingts)
  - [8. Write](#8-write)
  - [9. Backfill](#9-backfill)
  - [10. TL;DR (LLM)](#10-tldr-llm)
  - [10b. Weekly edition (LLM)](#10b-weekly-edition-llm)
  - [10d. Day card pre-render](#10d-day-card-pre-render)
  - [10e. Paper of the day (LLM)](#10e-paper-of-the-day-llm)
  - [10f. Explain (LLM)](#10f-explain-llm)
  - [10g. Related stories (no LLM)](#10g-related-stories-no-llm)
  - [10h. Story questions (LLM, off)](#10h-story-questions-llm-off)
  - [11. Email digest](#11-email-digest)
  - [12. Notify (`worker/notify/`)](#12-notify-workernotify)
  - [13. Review gates (LLM, rating ≥ 0.6)](#13-review-gates-llm-rating--06)
- [LLM transport](#llm-transport)
- [Note on "system prompt"](#note-on-system-prompt)

## Overview

One ingest run does three jobs. The scheduler starts one every 30 minutes, with a 25-minute coalesce (`INGEST_MIN_INTERVAL_MS`). Prompts live in `worker/llm/`; the steps live in `worker/ingest/` (one module per step), run in order by `worker/workflow.ts`.

| Phase   | What it writes                                                                                     | Where                                                     |
| ------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Consume | Source rows become `items` (fetch, dedupe, enrich)                                                 | `worker/sources/`, `worker/dedupe.ts`, `worker/enrich.ts` |
| Rank    | Scores, translations, `rank_score`, then today's `tldr_snapshots` row (`bullets_en`, `bullets_vi`) | `worker/llm/`, `worker/ranking.ts`, `worker/tldr.ts`      |
| Publish | The same edition, per language, with no cross-language fill-in                                     | `worker/digest/edition.ts`                                |

Publish has two deliveries and they do not share a clock or a table:

- **Email** (`worker/subscribe/send.ts`) — two lanes, English and Vietnamese. From 07:00 in each subscriber's timezone. Size 3/5/10 (default 5) and layout (`no-images`, `design`, `large` or `text`, see `src/lib/mail-format.ts`) and headline font (`sans` or `serif`, see `src/lib/mail-font.ts`, `subscribers.mail_font`) come from that subscriber. The subject leads with the top headlines plus "+N more"; the preheader is written, not story text (§11). Idempotency is `subscribers.last_sent_date`. Subscribers with `frequency = weekly` skip these lanes and get the weekly edition on Monday morning instead (§11, idempotency `last_weekly_sent`). A browser preview through the same `renderEditionEmail` is `GET /api/subscribe/preview?lang=&n=&format=&font=`.
- **Telegram** (`worker/notify/`) — VI (`telegram`) and EN (`telegram-en`), from 08:00 `Asia/Ho_Chi_Minh`, one message with the day card's 6 stories, once per channel per local date in `notifications`. Trending stories use the same caps on every notifier.
- **Facebook** (`worker/notify/facebook.ts`) — English Page (`facebook-en`) when `FACEBOOK_PAGE_ID` and `FACEBOOK_PAGE_ACCESS_TOKEN` are set. Same digest hour and the same trending bar, cap and gap. One Graph `/{page-id}/feed` link post per send. Facebook scrapes that site for the preview. The Worker uploads no photo or video. Unset Page id and token leave the channel off. A policy or auth error is not retried. A POST with no answer, or a 5xx, reads the Page feed once (`pages_read_engagement`): a post found there counts as sent, otherwise the outcome stays unknown, is logged at info and is never retried; `last_error` carries Graph's reason when the feed cannot be read (code 10 means the token lacks that permission). `pnpm facebook:mint` writes a new Page token into `.env.local`. Story links carry `utm_content=post-<id8>` (Telegram: `button-<id8>`, `link-<id8>`), the story id's first 8 characters. Once a day, behind the ingest alarm, `worker/notify/facebook-insights.ts` reads `post_media_view` and `post_clicks` for the last 12 sent posts into `post_stats` (migration 0073). A token without `read_insights` ends the run with NULL rows and no retry that day. `worker/notify/youtube-stats.ts` does the same for YouTube (channel `youtube`): once a day it reads `statistics.viewCount` for every `day_videos` id of the last 28 days (16:9, Short, both languages) in one `videos.list` call with the Worker's own OAuth token (`getYoutubeAccessToken`, scope `youtube`, no extra key) and stores it in `post_stats.impressions`. `clicks` stays NULL, since the Data API has no click count. No YouTube credential writes nothing; an API or token error writes NULL rows for the day. `GET /api/system/reads` returns the latest row per post as `post_stats` (best 5 per channel, with the story title and the story's first-party opens from that channel), shown on /data as "Posts by channel".
- **RSS** (`src/lib/rss.ts`) — pulled, not pushed. `/feed.xml?lang=en|vi` (alias `/rss.xml`, short form `/feed` 301s to `/feed.xml`) renders the newest 100 feed items of the last 3 days on each request, title plus a summary cut at 600 characters, with no send table. Readers subscribe from `/subscribe?tab=rss`.

An empty `bullets_vi` or `bullets_en` means that language is not ready. The channel skips and the next run retries. Notifiers strip page chrome and a trailing outlet credit from each bullet (`stripEmbeddedChrome`), drop a bullet that strips to nothing, and only then take the top `DIGEST_MAX_BULLETS`. A snapshot whose every bullet strips to nothing skips as `empty_after_strip`, not `no_snapshot`. Email is not a `Notifier`: a notifier is one target plus a trending post.

## Scheduling & coalesce

Instances are started every 30 minutes by the `NewsIngestScheduler`
Durable Object alarm. That is not a Worker `[triggers]` cron (Free 5-cron
cap) and not Workflow `schedules` (paid-plan).

GitHub Actions (`.github/workflows/ingest.yml`, four independent crons at
:05/:20/:35/:50) POSTs `/api/admin/ingest` as a watchdog because GitHub
routinely delays or skips scheduled workflows.

Both paths coalesce: a new instance is skipped if one started in the last
25 minutes. The gate claims the window when it passes, not after the
Workflow `create()`, so two triggers that arrive together start one run; a
failed `create()` gives the window back. A skipped tick leaves the alarm
where it is (it only arms a missing one), so the watchdog cannot push the
alarm, and the GA4 and Facebook syncs on it, out. `POST
/api/admin/ingest?force=1` (workflow_dispatch) bypasses the window.

`INGEST_SCHEDULER_PAUSED=true` (a Worker var or secret) stops the
scheduler: the alarm deletes itself, and every start is skipped, forced
ones included. Use it to stop an old deployment publishing next to a new
one. Unset it and hit `/api/system` once to re-arm.

## Audience metrics (GA4 snapshot)

The `/data` **Audience** tab shows page views, DAU, MAU, where readers come
from, and the subscriber breakdowns. Traffic comes from GA4; subscribers come
from D1. They are never mixed.

- **GA4 is pulled, never read live.** The browser's GA4 events are not
  readable by the Worker, so `worker/ga4/insights.ts` signs a read-only
  service-account assertion and runs six `properties.runReport` calls: a
  90-day `date` series, a dimension-less 28-day totals row, top `pagePath`
  by views, and three 28-day acquisition tables ranked by `sessions` (with
  `activeUsers`): `sessionDefaultChannelGroup` (`channels`),
  `sessionSource` + `sessionMedium` (`sourceMedium`, named `telegram / social`),
  and `landingPage` (`landingPages`). The result is stored as one row in
  `ga4_insights` (migration 0028) and served by `GET /api/system/audience`.
  A page load never calls Google.
- **Landing pages are paths only.** The audience endpoint is public and the
  28-day window can hold hits recorded before URLs were scrubbed, so the sync
  asks for `landingPage` (never `landingPagePlusQueryString`) and both the
  sync and `parseGa4Snapshot` strip any `?query` or `#hash`. A snapshot
  stored before the acquisition tables existed parses with them empty.
- **The sync rides the ingest alarm.** `NewsIngestScheduler.alarm()` calls
  `maybeSyncGa4Insights` behind a 24-hour gate, because the account cannot
  spend Worker cron slots and GA4 does not resolve finer than a day. It is
  best-effort: a failed audience sync never fails the ingest alarm.
  `POST /api/admin/ga4-sync` forces one; on `status: "ok"` it also returns
  `rows` (`daily`, `topPages`, `channels`, `sourceMedium`, `landingPages`
  counts) so an operator can check the snapshot's shape after a deploy.
- **DAU is `activeUsers` on the latest day in the series; MAU is `totalUsers`
  over the trailing 28 days.** MAU is never a sum of daily `activeUsers` —
  a user active on three days is one monthly user, not three.
- **Every failure mode is a status, not a number.** `unconfigured` (no
  migration, no credential, or no sync has ever written a row), `error` (the
  read or the payload failed), and `stale` (snapshot older than 48h, still
  shown but dated). None of them may render as `0` — a confident zero
  audience over an unanswered question is the one number this surface must
  never show. A `runReport` that returns no totals row is an `error`, not a
  zero, and it leaves the previous snapshot untouched.
- Credentials: `GA4_PROPERTY_ID` (public, `[vars]`) and
  `GA4_SERVICE_ACCOUNT_JSON` (secret, Viewer on the property). The token
  endpoint is pinned to `https://oauth2.googleapis.com/token`; the
  `token_uri` inside the key file is ignored.

The Durable Object only gates the 25-minute coalesce and records
last-started.

## Ingest HTTP / D1 contract

HTTP `POST /api/admin/ingest` picks the instance uuid, **upserts
`workflow_runs` with `.run()` / `batch()`** (D1 writes do not populate
`.first()` / `.results`) **then lastRun-verifies** on the Worker D1
binding. The verify session is `first-primary`. The epoch-normalized query
is the same one `/api/system` uses:

```text
ORDER BY CASE WHEN started_at > 1e12 THEN started_at / 1000 ELSE started_at END DESC, id DESC LIMIT 1
```

Invoke `batch()` as a **method** on the binding (`db.batch(stmts)`).
Extracting `db.batch` or `batch.call(db, stmts)` throws `Illegal invocation`
on native Workers D1 (#1415 extract, #1417 `Function.prototype.call`
leftover — live force POST still HTTP 500).

A leftover millisecond `started_at` on `42d830a9-…` must not sort above a
newer seconds persist. A 2xx POST cannot happen unless that SELECT returns
the POST id. Then `NEWS_INGEST.create({ id })` from that isolate.

#1413's INSERT…RETURNING `.first()` 500'd the live force POST. #1411's
WHERE-id SELECT was 2xx for `5419a68e-…` while lastRun stayed
`42d830a9-…`.

`close-run` writes the finished row once (`worker/ingest/close-run.ts`). When D1
answers "overloaded" (a 10 second window), the step tries again after 15, 30 and
60 seconds; a plain write follows only if the step still failed.

D1 bills every row a query walks. The ingest queues, the X posts of a model page
and a lab's model rows have their own indexes (migration 0120). A partial index
is used only while its query keeps the same condition;
`worker/__tests__/read-cost.d1.test.ts` counts rows read on a real D1 and fails
when one drifts.

## Dry runs, reruns and previews (admin / MCP)

`POST /api/admin/ingest` takes an optional JSON body
`{ force?, dryRun?, steps? }` (`?force=1` still works; no body = normal
run). MCP `trigger_ingest` takes the same arguments. Bad input is a 400:
an unknown step name is rejected at the trigger and dropped (never a crash)
inside the Workflow. The mode travels as `create({ id, params })` and
`worker/ingest/mode.ts` owns the step names:
`fetch, dedupe, score, translate, write, backfill-content,
backfill-translate, backfill-en-summary, backfill-score, qa-translations, inbound-email,
review-suggestions, review-submissions, freshness, semantic-index, tldr, story-cards, explain, related, weekly, papers, paper-dossier, paper, day-card, email, notify, push, indexnow, paper-deck`. In a dry run
`inbound-email` only classifies the pending batch (no rows written, no
acknowledgements sent).

- **`dryRun: true`** — `sendEmailDigest` and `notifyChannels` return before
  calling `sendDailyTldr` / `dispatchStoryNotifications` and record
  `skipped` / `dry run: no email or telegram`. `day-card` records the same
  skip and renders nothing (no R2 writes). The TL;DR step runs as
  `tldr-preview`: same items, LLM, fallbacks and keep rule as `ensureDailyTldr`
  (a kept model digest reports `kept`, rated degraded like the live run, and its
  bullets show in the preview, not headlines), no
  `tldr_snapshots` upsert; `stats.tldrPreview` keeps the bullet count and
  the first 3 bullets per language. The weekly step runs as
  `weekly-preview`: it builds last closed week's edition, ignores the gate,
  writes no `weekly_snapshots` row, and keeps a bounded `stats.weeklyPreview`
  (`agent rerun weekly --wait`). `runHealthCheck` returns before any
  Bugsink health alert, owner Telegram DM, GitHub alert issue or daily
  summary. Stats carry `mode: "dry-run"`.
- **`steps: [...]`** — only those steps run; the rest record `skipped` /
  `not selected`. `fetch → dedupe → score → translate → write` is a chain:
  a chain step runs only when every earlier one is selected (otherwise
  `needs …`), so a rerun never writes unscored rows. Stats carry
  `selectedSteps`. `rerun tldr` = `steps: ["tldr"]`.
- **Scheduling** — dry and partial runs go through the 25-minute coalesce
  gate like any trigger (`force` bypasses it) but never call `markStarted`
  and never push the 30-minute alarm back, so they do not delay the next real
  run. A forced dry run can still overlap a real run.
- **History** — health-check history and the source empty-run streak carry
  skip dry-run rows (`NOT_DRY_RUN_SQL`), as do the 24h English-in-Vietnamese
  window and the daily summary (a dry run translates and writes D1, so its
  `stats.viEnglish` and `items_new` would inflate both). `sourceHealth` is only stored when
  the chain reached translate.

What a dry run **still does** (it gates distribution, not D1):

- `write` inserts fetched items and re-ranks today: new items appear on the
  site, API, MCP and feeds at once, and the next real run's notify step can
  post them to Telegram / email (notify reads D1).
- `review-submissions` / `review-suggestions` can approve user input;
  `qa-translations`, backfills, topic learning and vendor-source seeding
  write D1. Pick `steps` to avoid them.
- LLM calls are logged to `llm_calls`; step exceptions still reach Bugsink
  through `safeStep` (real bugs).
- The run row becomes `/api/system` lastRun (the verified create persist
  requires it).

Read-only previews: `GET /api/admin/preview/ranking?limit=N`
(`preview_ranking`: last-24h published items by stored `rank_score`, with
`rankScore` inputs and the score if re-ranked now) and
`POST /api/admin/preview/tldr` (`preview_tldr`: en/vi bullets, LLM calls
under a `tldr-preview-…` operation id, no D1 writes besides `llm_calls`).

Admin regenerate: `POST /api/admin/tldr/regenerate` (today) or
`POST /api/admin/tldr/regenerate/YYYY-MM-DD` (a date up to 14 days back,
not after today ICT; else 400), optional body `{ dryRun? }`
(`regenerateDailyTldr` in `worker/tldr.ts`). It skips the refresh gate and
composes from that date's window: the rolling 24h up to now for today,
capped at the end of the ICT day, and the whole ICT calendar day for a closed
date (the same stories as /date/<d>). It upserts the row
(`fallback = 0`, `sent_at` kept) only for a model digest in both
languages: each column at the useful floor, VI in Vietnamese, no headline
fallback. Anything else leaves the stored row
exactly as it was, whatever it holds, and the response says why
(`written: false`). A dry run returns the bullets and writes nothing. It
never sends: notify and email read only the current local day's row on their
own schedule, and dedupe per channel or subscriber and date.

To inspect the stored row before or after a regenerate, query D1 with
Wrangler (`cf d1 query` currently returns 403), from `apps/web`:
`pnpm exec wrangler d1 execute DB --remote --command "SELECT date, fallback, created_at FROM tldr_snapshots WHERE date = '2026-10-13'"`.

Ranking replay: `pnpm --filter @aidr/web rank-replay [--days 14] [--cache f]
[--formulas base,base+K1,production] [--gold f]` reads the last 14 days of
published items, merged members, vote nets and TL;DR snapshots from prod D1
(`cf d1 query`, falling back to `wrangler d1 execute --remote`; SELECT only,
no writes) and recomputes rank at hourly `now` for each named formula.
`production` is the live `rankScore`; `base` is the 2026-10-16 formula frozen
with its own constants, and lever patches (`E1` floor-adjusted engagement,
`K1` the first kind table, `K4` the shipped one, `K2`/`K3`/`K5`/`K6`/`K7`
other tables, `R` drama words, `B75`/`BK` breaking variants) stack on it
with `+`. Every kind table is a literal. On startup the script asserts that
`base` plus `PRODUCTION_LEVERS` equals `rankScore` on every live item-hour
and that its kind table equals `STORY_KIND_WEIGHTS` key for key, so a
formula edit or a retune the script does not describe fails loudly.
It prints the gold-set shares (rise and fall stories in the top 10, rise in
the top 30, mean best position of rise stories; `scripts/fixtures/rank-kinds/
gold.json` by default; then rise in the top 10 split by the gold row's
`kind`), TL;DR overlap of the hourly top 8, duplicate-event
slots and age of the top 30, hours-to-top-10 for importance 8+, top-10
overlap with `base`, and how far one vote moves an item.
`--gold-candidates` lists the stories a new gold set must label. Points and votes are
their final values, not their values at each hour, and the TL;DR snapshot was
picked under the formula live then, so treat it as a comparison between
formulas, not a forecast. Run it before changing `worker/ranking.ts`.

Local CLI: `pnpm --filter @aidr/web agent <audit|ranking|tldr-preview|tldr-regenerate|run|rerun|unmerge>`
(`apps/web/scripts/aidr-agent.ts`). `run` / `rerun` are dry unless `--live`.
`tldr-regenerate [--date YYYY-MM-DD] [--dry-run]` always calls the dated
route, which a server without it answers 404.

### Reader reports

One table, `reader_reports` (0094), takes every report a reader can send from
the iPhone app or the website: a wrong summary or translation, a bad picture or
video, a broken link, a wrong Explain answer, or free-text feedback. `POST
/api/report` (`worker/reader-reports.ts`) parses three bodies: v2
(`{ v: 2, target, reason, item_id?, lang?, length?, prompt_version?, media_url?,
explain_kind?, provenance?, note? }`) and the two bodies installed iPhone builds
still send, `{ item_id, kind: "image" | "video", url }` and
`{ item_id, kind: "explain", lang, explain_kind, provenance }`. Targets and their
reasons are fixed lists (`REPORT_REASONS`); an unknown key is a 400, so answer
text cannot arrive by accident (privacy rule C6).

- **Who can post.** The iPhone, by its client header. The website, by
  `Sec-Fetch-Site: same-origin` and the site's `Origin`. A cross-site browser
  post is a 403, any other client a silent 204. No CORS is added.
- **Limits.** 30 reports and 3 notes a day for each reporter (the IP hash; the
  raw IP is never stored), a 4 KB body, a published story. A repeat of the same
  thing is a no-op; feedback is never deduplicated.
- **Notes.** Only `feedback` carries one, 500 characters at most. A note is never
  sent to a model or copied into a public issue. The run that prunes old rows
  nulls notes after 90 days and deletes reports after 365.
- **Effect.** Reports change nothing on their own for ranking, the picture pick
  or any post. Reports on a summary or translation can rewrite or hide that one
  version (9c, repairs from reports). The owner and agents read them with
  `GET /api/admin/reports?days=7&target=&status=` (or `list_reader_reports`),
  grouped per story, target, language, length and status with a distinct
  reporter count, the reasons, row ids and the newest three notes, and mark rows
  with `POST /api/admin/reports/decide` (`decide_reader_reports`:
  `{ ids, status: "acted" | "dismissed" | "filed", issue? }`).
- **Old tables.** `media_reports` and `explain_reports` were copied into
  `reader_reports` by 0094. Nothing reads or writes them any more; a later
  migration drops them.

### Unmerge (admin)

`POST /api/admin/unmerge` with `{ pairs, dryRun? }` reverses wrong cluster
merges (#733); each pair is `{ canonicalId, mergedId, group? }`, and pairs
sharing a `group` under one canonical are one story (aggregator twins). It
is a dry run unless `dryRun: false`. `agent unmerge <pairs.json>` plans
locally from production D1 through `wrangler d1 execute`, SELECT only, and
`--apply` posts to the endpoint. `worker/unmerge/` holds the planner.

- A restored group is replayed through the merge planner and
  `planNewItemWrite` as ingest would have written it without the wrong
  canonical: one lead row, its twins merged into it, its own sources and
  media. Its status follows the relevance bar, so a row under 0.4 comes back
  `rejected`. A VI-source lead gets its native `translations` row; others
  wait for `backfill-translate`. One rule is stricter than ingest: a lead
  with a picture of its own keeps it and takes no twin's picture, so a
  twin's better-tier image (an expiring `pbs.twimg.com/card_img`) never
  replaces the lead's working card.
- A restored story can already be live: the aggregator twin that arrived
  after the wrong merge publishes on its own, since ingest clusters only
  against published rows. Before restoring a group, the plan reads the live
  rows within `TWIN_WINDOW_SEC` (96h) of it (`worker/unmerge/twins.ts`):
  published rows, and rows merged into a published root (their
  `duplicate_of` chain ends at a published row). The rows the request
  itself moves are left out. A row with the same URL, the same
  huggingnews/marketbrief slug hash, the same vnexpress article id, or the
  same normalized title from another source within `MERGE_LOOKBACK_SEC` is
  the same story: the group stays `merged`, re-pointed to the published
  root (`repoint`), which takes the group's sources, topics, reader
  engagement and corroboration as ingest's merge into a published canonical
  would. A live row with a picture of its own keeps it. The URL key ignores
  the scheme, `www.`, the fragment, tracking keys and a trailing slash, and
  keeps the query (HN's `item?id=`); source attribution uses the same key.
- A merged copy unlike its root (no identity and no near-duplicate title
  with it) is likely a wrong merge itself, so identity with it holds the
  group as `needs-decision` instead of re-pointing it under an unrelated
  story.
- A row that is only likely the same event waits as `needs-decision`, and
  its candidates are the published roots, which a `sameAs` can name. Likely
  is the title pass's near-duplicate rule, or four shared evidence words
  (`evidenceTokens`: names, numbers with units, uncommon words), within
  96h, a day past the merge lookback. A Vietnamese row and an English row
  compare in English through the stored `translations` title (lang `en`),
  as the trending guard does (#786); the translation is model output, so
  it never makes identity. The group waits until the pairs file says
  `"sameAs": "<id>"` (re-point to that row) or `"distinctFrom": ["<id>"]`
  (a different story; publish unless another live row matches). A group
  under the relevance bar restores as `rejected` and needs no decision. A
  live twin inside the quiet window, written by another batch of the
  request, or restored by an earlier group of the same request defers the
  group to a rerun.
- Before any group is planned, the groups of the request that are a live
  story's copy (a `sameAs`, or identity with a live row or with another
  such group) join the live rows under the published root they name. A
  near-duplicate of such a group then waits as `needs-decision` with that
  root as its candidate, whichever group is planned first (#798). Its rows
  count even when its own re-point waits for a rerun (`twin-busy`).
- `"distinct": true` says only that the group is not its canonical's story:
  it overrules an identity match with the canonical (`twin-is-canonical`)
  and nothing else. The live-row check above still runs for every group, so
  a `distinct` row that is live as another id re-points or waits, and never
  publishes a second copy. An identity match with a live row other than the
  canonical is never overruled, not even by `distinctFrom`. Until #790 the
  plan skipped the live-row check for a `distinct` pair, and the #749
  fixture, all `distinct`, was applied that way.
- The canonical loses the sources, assets, tags and points attributable to
  the removed items. Source rows are attributed by URL, by an HN/Lobsters
  discussion's `posted_at`, and by position (a tweet run belongs to the
  member whose appended URL row ends it). Rows it cannot attribute stay on
  the canonical and are reported as ambiguous. Assets are matched on the
  stored manifests as written plus `image_url`, never the parsed form,
  which hides a share card next to a photo and every avatar the merge
  still copied.
- Scores: stored scores of old rows were frozen by earlier formulas, so new
  scores are fresh `rankScore` values at the 72h point times a stored/fresh
  scale (the canonical's own for the canonical, the plan's median for
  restored rows).
- Sends nothing. A group whose canonical or rows were published inside
  `UNMERGE_QUIET_SEC` (8 days: the rolling weekly mail lists D-7..D-1,
  trending and Facebook read 24-48h) is skipped until it ages out. Writes no
  `notifications`, `tldr_snapshots`, digest or weekly rows.
- One D1 batch per canonical. It opens with one `admin_audit` insert per
  write target (`unmerge.row`, `unmerge.sources`, `unmerge.translation`),
  each holding the target's before and after. The insert's `action` is
  `(SELECT ? WHERE <guard>)`, and the guard is every value the plan read: an
  `items` row's `status`, `duplicate_of`, `points`, `comments`, `tags`,
  `image_url`, `media_manifest` and `rank_score`; an item's whole
  `item_sources` list; the absence of the VI `translations` row. If any
  target changed after the plan read it, `action` is NULL, the NOT NULL
  constraint fails, and D1 rolls back the whole batch, so a stale plan
  writes nothing. The response lists those canonicals in `stale`; a rerun
  re-plans them. An `unmerge.canonical` row closes the batch with the pair
  outcomes and lossy notes. A repeat run is a no-op.
- Every audit row of one request has the same `ts`, returned as
  `applied.batchId`. `POST /api/admin/unmerge/undo` with
  `{ batchId, canonicalIds?, dryRun? }` (`agent unmerge --undo <batchId>
  [--canonical <id,...>] [--apply]`, a dry run by default) writes each
  target's before back through the same guarded batch, as `unmerge.undo.*`
  rows. `canonicalIds` (full ids only) limits the undo to those canonicals'
  change sets. The apply wrote each canonical as its own atomic batch, so one
  can be undone without the rest. An id the batch did not write is a 400,
  and the CLI refuses any flag its command does not read, so a typo never
  undoes the whole batch (#795). With `--canonical`, `--apply` first asks
  the deployed endpoint for a dry run and stops unless it plans exactly the
  named canonicals. A canonical is undone only while every
  target still holds what the apply wrote (`undo`); one already back is a
  `noop`, and anything else is a `conflict` that writes nothing. Undo does
  not touch what later jobs wrote, such as `backfill-translate` and
  `backfill-en-summary` rows for the restored items. Each apply request is
  its own batch, and a later batch can write rows an earlier one wrote (a
  rerun re-points into a lead the first batch restored), so undo the newest
  batch first. A batch that fails for a reason other than a guard stops the
  request; the response still carries `batchId` and names the canonical in
  `failed`. If a response is lost, the batch ids are
  `SELECT DISTINCT ts FROM admin_audit WHERE action LIKE 'unmerge.%' ORDER BY ts DESC`.
  A target the apply only guarded (a live twin that gained merged rows and
  no new values) holds both values, so it never blocks an `undo` or a
  `noop`.
- A restored row that turns out to be live next to another copy of its
  story: undo its canonical (`--canonical`), which puts the row back under
  that canonical as `merged`, then run a pairs entry for it with `sameAs`
  naming the live copy, which re-points it there as ingest would have. A
  `sameAs` pair alone does nothing while the row is `published`
  (`noop:already-unmerged`).

#### Dangling merges (#791)

Until `049e36df` (2026-10-03) `normalizeClusters` kept any id the cluster
call returned, so a made-up id (`abc123`, `ghi789`, `22`) became
`duplicate_of`. The merge also wrote the cluster's source union under that
id. Those rows are hidden and no row holds their story.
`POST /api/admin/unmerge` with `{ dangling: true, decisions?, dryRun? }`
restores them (`agent unmerge --dangling [decisions.json] [--apply]`, a dry
run by default, the same SELECT-only local plan). It finds every merged row
whose `duplicate_of` names no item and needs no pairs file.

- Stories: rows are one story when `sameStoryRule` says so (one URL, one
  aggregator slug hash, one article id, an exact title from another
  source). Among rows that one cluster call gave the same made-up id, a
  near-duplicate title (`isLikelySameEvent`, the title pass's rule) joins
  two such stories. It joins each story at most once, so similarity never
  chains unrelated headlines in a 28-row cluster.
- Each story is routed and written as an unmerge group: the same live-twin
  check (identity re-points to the live row, a near-duplicate of a live row
  waits as `needs-decision`), the same relevance bar (`rejected` under
  0.4), the same quiet window, the same replay through the merge planner
  and `planNewItemWrite`. The scale for scores is the median `storedScale`
  over the published rows of the same days.
- Decisions: `{ mergedId, sameAs }` or `{ mergedId, distinctFrom: [...] }`
  on any row of a story settles it as a pair's decision settles its group.
  A bare `distinct` is refused: there is no canonical to be distinct from.
  An id that names no item is refused, so a typo fails loudly. A row that
  is no longer dangling was restored by an earlier apply, so a rerun with
  the same file passes. Two different decisions on one story hold it. A
  `sameAs` story counts as a live copy of the row it names, so a
  near-duplicate story waits for its own decision against that row. The
  apply posts the same decisions, so it plans what the dry run printed.
- Sources: `attributeSources` with no canonical reads the rows under the
  made-up id. A leading run belongs to the member whose URL row ends it.
  The union was capped at 8 rows per made-up id, so most rows sharing a
  busy id (`abc123`) have no source row left; the plan lists them as
  lossy. The rows under the made-up id are read, never written, so every
  story's batch is independent. They stay behind, inert.
- One batch per story, keyed by its first row id, with the unmerge's
  guards, audit rows and undo. A rerun finds only the rows still dangling.
- Model check (#797): the title rules miss reworded headlines and late
  re-reports, so a story publishes only when a stored model verdict clears
  it. Without one it waits as `needs-model-check`; an apply writes it
  later. `POST /api/admin/unmerge/check` with
  `{ confirmLlm: true, decisions?, maxCalls? }`
  (`agent unmerge --dangling [decisions.json] --model-check --confirm-llm`)
  is the only step that calls a model. It judges each waiting story
  against the published rows within `CHECK_WINDOW_SEC` (7 days) of it,
  with ingest's cluster prompt on the production chain (task
  `unmerge-dup-check` in `llm_calls`, run id `unmerge-check-…`), then
  ingest's cluster gate (`gateLlmClusters`), split per story so only a
  story's own headlines back its links. Only live rows a story's headlines
  back are sent, since the gate drops every other link; a story no live row
  backs is cleared without a call. Stories are batched oldest first within
  ingest's per-call limits (100 new titles, 300 live rows).
  - Verdicts go to `unmerge_checks` (migration 0063), one row per story,
    keyed by its sorted row ids, with the kept matches, the links the gate
    or the 7-day window dropped, the live rows the model nearly named
    (`near-miss`: an answer that is a sent alias only once trimmed and
    uppercased, such as `e13`), the ids sent, the model and the operation
    id. Each request also returns `refs`, the counts of
    `worker/cluster-refs.ts` summed over its calls. A story whose rows
    change, or a verdict of another `CHECK_VERSION`, reads as no verdict.
    `CHECK_VERSION` is a hash of the cluster prompt and
    `CLUSTER_GATE_VERSION`, so a prompt change re-checks every story with
    no hand bump; a test pins the gate's decisions on the #728 labels, so
    a gate change fails it until `CLUSTER_GATE_VERSION` is bumped (#802).
    The live rows are not part of the key: an apply that publishes a
    restored story does not make other verdicts stale.
  - A kept match holds the story as `needs-decision` with the matched
    published story as its candidate. It never re-points: a model match is
    evidence, not identity. `sameAs` or `distinctFrom` settles it;
    `distinctFrom` overrules a match only with the stories it names. A
    failed call, an exhausted chain or an answer with no `clusters` array
    stores nothing, so it never reads as clear.
  - A request makes at most `maxCalls` calls (default 3, at most 10),
    starts no batch after 120 s, and stops after any 429 (#656) or chain
    failure, storing only whole batches. A rerun skips stories with a
    current verdict, so a check with nothing new calls no model. The CLI
    prints the call estimate from SELECTs first and needs `--confirm-llm`;
    it repeats requests until no story waits or `--max-calls` (default:
    the estimate) is spent, and after a 429 waits 150 s (past the chain's
    2-minute skip of that model), doubling up to 15 min, and gives up
    after three 429 stops in a row.
  - Replay: `scripts/unmerge-check-eval.ts` runs the planner, prefilter,
    batching and gate on a cached snapshot with a stub in place of the
    model, or on verdicts exported from `unmerge_checks`.

### Tag backfill (admin)

`POST /api/admin/tags/backfill` with `{ dryRun? }` re-tags published
stories stored with `tags = '[]'` before ingest had fallback tags. It also
re-tags the canonicals an unmerge leaves untagged (#758), so run it after an
unmerge apply reports `untaggedCanonicals`. It is a dry run unless
`dryRun: false`. `agent backfill-tags` plans locally from production D1
through `wrangler d1 execute`, SELECT only, and `--apply` posts to the
endpoint, which re-plans from live rows. Neither calls a model.

- Each untagged published story gets `fallbackTags` on its own title and
  source. The plan sorts the stories into three lists:
  - `tag`: stories it names something for, with the tags to write;
  - `noMatch`: stories it names nothing for, which stay `[]`;
  - `recent`: stories younger than `RANK_RECOMPUTE_WINDOW_SEC` (72h).
    Every ingest rewrites their `rank_score`, which would turn their undo
    into a conflict, so they wait for a rerun after they age out.
- The apply writes only `items.tags`. It uses the unmerge's guarded batch
  (`changeSetStatements`), one batch per story under one batch id. Each
  story gets an `unmerge.row` audit row whose guard holds every
  `ROW_STATE_COLUMNS` value, and an `unmerge.canonical` row with
  `tagBackfill`. A story changed after the plan read it is not written
  and is listed in `stale`. A rerun finds only the stories still untagged.
- Undo is `agent unmerge --undo <batchId> [--apply]`, the same endpoint as
  an unmerge undo. It puts `[]` back on each story that still holds the
  tags the backfill wrote. A story a later write changed (a merge added
  tags) is a `conflict` and is left alone.
- Not written, so undo does not touch them either: `topics` counts,
  `topic_daily`, `learned_keywords` and `/trends`. A story counts there on
  the day ingest saw it. `?tag=` filters, card topics, title highlight,
  RSS categories and trending chips read `items.tags`, so they change.
- After a backfill re-tags an unmerge's canonical, that unmerge's undo
  reports `conflict` for it until the backfill batch is undone. Undo the
  newest batch first, as for unmerges.

## Day archive (`/date/YYYY-MM-DD`)

Read-only page per **audience day** (`Asia/Ho_Chi_Minh`, the key
`tldr_snapshots.date` and the Telegram/email editions use, §10–12): the
snapshot stored under that date, then every published item with
`published_at` inside that ICT day ordered by `rank_score` (one group,
bounded to 500, no source-share cap), plus the nearest earlier/later day with
stories. The homepage feed buckets that same ICT day (`groupByDay` via
`archiveDateOfSec`), and `before` pages end at that day's ICT midnight, so a
heading's Full day link is the archive that contains the story. `getDayArchive`
(`src/lib/feed-queries.ts`) never writes — unlike `getFeed` it does not
rebuild a snapshot. 404 for a malformed date, a date after today (ICT), or a
day with neither stories nor a snapshot. With `?lang=`, days older than 3
days (ranks frozen, §7) cache for a day at the edge; recent days for 5
minutes. Without `?lang=` the response is private, like story pages;
both forms sit in the Worker cache (`edge-cache.ts`) keyed by the explicit or
resolved language, as story pages do. The same applies to `/week/YYYY-Www`.

`getDayArchive` reads stories, snapshot, both neighbours and the `day_videos`
row in one D1 batch, and that coupling is deliberate (#893). A batch is
all-or-nothing, so a failing video statement fails the whole page; but the
only way that SELECT fails on its own is a missing table or column, which
`check:migrations` refuses to deploy past, and a transient D1 error hits the
whole batch whichever statement it names. Row content cannot fail it:
`parseDayVideoRow` drops malformed ids. A separate read would add a primary
round trip (about 300 ms from a far colo) to every day page to guard a case
the deploy gate already rules out. A failed batch rejects, and the route
answers 500 with no-store rather than a 404 or a page without stories. A new
`day_videos` column must ship in a migration that is applied before the code
that selects it.

Optional media lives in `day_videos` (`date` PK, `youtube_id` 16:9 shown on
md+, `short_id` 9:16 shown on mobile, `title`, the same three as `*_vi`,
`added_by`, timestamps; at least one of the four ids). Each language shows only
its own columns: no fallback between `en` and `vi`. Within a language each id
falls back to the other at the other breakpoint; breakpoints are CSS, so SSR
HTML stays cacheable. Set with `PUT /api/admin/day-videos/:date`
`{ lang?: "en"|"vi", video?, short?, title? }` (YouTube URL or 11-char id;
`null` clears a field, omitted keeps it; `lang` defaults to `en`), remove with
`DELETE` (`?lang=` clears one language), or the `set_day_video` /
`delete_day_video` admin MCP tools, or
`agent day-video <date> [--lang vi] --video … --short …`. Ids are validated
server-side. Post a language's video to Telegram with
`POST /api/admin/day-videos/:date/telegram` `{ lang, chat_id? }` (default chat
`TELEGRAM_EN_CHAT_ID` / `TELEGRAM_VI_CHAT_ID`; `sendPhoto` of the maxres
thumbnail, text fallback), the `send_day_video_telegram` MCP tool, or
`agent day-video-telegram <date> --lang en|vi [--chat <id>]`. The player is a
click-to-play `youtube-nocookie.com` facade.

`/api/feed` carries the same row on each day as `days[].videos`
(`{ en, vi }`, each `{ youtube_id, short_id, title }` or `null`), read by
one more statement in the feed's single D1 batch (the same coupling as
above). The homepage shows the newest day's video in the reader's language
above the lead story, the 16:9 cut on phones too (a full-height Short would
push the stories below the fold); the iOS Feed tab can read it from the
same field.

The Telegram digest gets a second button, "▶ YouTube"
(`https://youtu.be/<id>`, the language's 16:9 id, else its Short), when the
day has a video in that channel's language. The Worker starts the video run
right after the 08:00 digest (see "Daily video dispatch"), so the video
lands after the digest, and a set (and a post to the language's own channel,
not a `chat_id` override) also edits the sent digest with
`editMessageReplyMarkup`, using the chat and message id on the digest's
`notifications` row (`status = 'sent'`). Clearing the video removes the
button; `DELETE` does not touch it. "message is not modified" counts as done,
and a failed edit never fails the admin call: the response says what happened
in `digest_button` (`updated`, `no sent digest`, `edit failed: …`).

## Story share cards (og.aidr.today)

A story card (1200×630 PNG, `src/lib/story-og.tsx`) draws title, host, date,
category and photo, nothing else: no points or comments, so a card is a pure
function of `storyOgHash` (every `storyOgCopy` field, the photo candidate
URLs, `STORY_OG_RENDER_VERSION`). The Worker never renders a card on the
normal path (Workers Free, 10 ms CPU):

- `.github/workflows/og-cards.yml` runs `scripts/render-og-cards.ts` at :10
  and :40 (and on `workflow_dispatch` / `repository_dispatch: og-cards`). The
  cron really fires about 5 times a day, so a run that publishes stories also
  dispatches it (`worker/ingest/dispatch-images.ts`, needs `GITHUB_ALERT_TOKEN`
  with Actions: write). It
  reads `GET /api/admin/og-cards/candidates` (admin bearer; raw rows of
  published stories of the last 14 days with their rendered state, no
  hashing on the Worker), hashes them itself, picks cards whose rendered hash
  differs from the current one or whose photoless try is older than 7 days,
  draws en and vi with the same renderer,
  PUTs each PNG to `/api/admin/og-cards/<hash>/<lang>.png` (admin bearer,
  at most 2 MiB), which the Worker stores once at `og-story/<hash>/<lang>.png`
  in the `aidr-og` bucket through its R2 binding, with
  `Cache-Control: public, max-age=31536000, immutable`. A stored key is never
  replaced, and the job needs no R2 API keys. It then acks via
  `POST /api/admin/og-cards/ack` into `story_og_cards` (migration 0078).
- A card whose photo could not be drawn is acked as photoless and not
  uploaded: a retry may draw the photo under the same key.
- The story page names `https://og.aidr.today/og-story/<hash>/<lang>.png`
  only when the stored hash equals the story's current hash and the card is
  not photoless. Otherwise (new story, late VI title, admin edit) it names
  `/api/og/<id>.png`, the slow path that renders on demand and caches in R2
  under `og-story/<hash>/<lang>` (no `.png`), so it never overwrites a
  static card. It serves the static card instead once one is stored: that is a
  palette PNG, while a card drawn on the Worker is full color and up to 765 KB. Day cards and the sitemap/thumb links are unchanged.
- The slow path renders only stories inside the renderer's 14-day window.
  An older story with no stored card gets a 302 to the home card
  (`/og-home.jpg`), because archive crawlers asked for ~200 such renders an
  hour at ~490 ms CPU each (measured 2026-10-30).
- A bulk crawler (Kakao search, Amazonbot, SEO and AI crawlers; not KakaoTalk, Telegram, X,
  Slack or Facebook previews) gets the same 302 on a miss, with
  `private, max-age=3600`. A stored card is still served. Crawlers were ~97%
  of slow-path calls, ~1.5M CPU-ms a day (measured 2026-10-31).

## Edition cache

- `content_version` (migration 0097) is one row: `version` goes up at each
  content change, `purged_version` is the last version whose Workers Cache
  purge succeeded (`src/lib/content-version.ts`).
- An ingest run announces a change after it writes new stories
  (`edge-purge-items`, only when it published or merged), before email,
  Telegram and push (`edge-purge-content`), and once more after
  `close-run` without a new version (`edge-purge-final`). Editors announce
  one from `items.update` and `unmerge`. A dry run announces nothing.
- The announcement is `POST /api/admin/content/changed` on the Worker's own
  default entrypoint (`worker/ingest/announce-content.ts`): a purge only
  reaches responses of the entrypoint that calls it. It bumps the version,
  purges the `edition` tag and records the purge
  (`src/lib/edge-policy.ts`).
- Edition routes (`/`, `/api/feed`, `/feed.json`, `/api/public`,
  `/api/feed/freshness`, `/feed.xml`, `/rss.xml`) carry `Cache-Tag: edition`.
  While the purge for the current version is on record they also carry
  `Cloudflare-CDN-Cache-Control: max-age=900, stale-while-revalidate=300`;
  otherwise the edge keeps the route's own `s-maxage`. Browsers always get
  the route's own Cache-Control.
- The Worker cache keys `/` and the RSS feeds by the version (`__c`), so a
  copy stops matching at the change. Its R2 copy keeps one object per page
  and checks the version from metadata.
- `/api/feed` and `/api/public` hash their ETag without the `updatedAt`
  render time, so two renders of one edition share a tag.
- `bench:cf` prints the feed's edge age against the last change and fails
  when the edge copy predates it.

## Feed thumbnails

Rows, the digest and the iOS app load a story picture through
`/api/thumb/{id}?u=<image_url>`, a 144 px square WebP. It is resized once and
kept in the `aidr-og` bucket at `thumb/v1/<sha256 of u>.webp`:

- `scripts/render-thumbs.ts` (`story-thumbs.yml`) draws it with sharp,
  off the Worker and without a Cloudflare Images transformation. It checks the
  200 newest candidate stories (`thumb_scan` on `workflow_dispatch`, up to
  the 14-day window, backfills), skips a key that `og.aidr.today` already
  answers, and uploads through `PUT /api/admin/thumbs/{id}?u=`, which refuses
  a picture the story does not carry and never replaces a key.
- A run that publishes stories dispatches the workflow
  (`worker/ingest/dispatch-images.ts`, needs `GITHUB_ALERT_TOKEN` with
  Actions: write). Its cron fires only a few times a day.
- The route serves the R2 copy. A picture not drawn yet is resized through the
  Images binding while the monthly quota lasts and stored the same way;
  otherwise the answer is a 302 to the publisher, cached 5 minutes.
- A publisher that refuses a server fetch of its resizer URL
  (`/dims3/` or `/dims4/` paths with a `url=` original, Politico's 403)
  is retried on the original file the `url` names, if that is a safe image
  URL (`originalBehindResizer`). The thumbnail keeps the key of the story's
  own URL, so the route finds it. The route keeps its 8 MB, 5 s source limits;
  the render job allows 32 MB, because a wire-photo original is 8.8 MB. A
  story with no fetchable picture falls back to the 302 above, which the
  publisher may still refuse.
- Feed bullets: a TL;DR bullet takes its picture from the first cited story
  that has one. `/api/feed`, the day archive and `/api/public` read a cited
  story the response's own window does not list by id
  (`src/lib/tldr-image-lookup.ts`), so `?days=1` does not drop it.
- Objects are kept. At about 3.3 KB each and 3,500 pictured stories a month
  they add about 140 MB a year. A lifecycle rule on `thumb/` would be safe:
  a missing object falls back as above. A taken-down picture stays at its
  hashed og.aidr.today key until the object is deleted.

## Agent read surfaces

Agents read the published edition. They never trigger a run. Every surface
renders from the same D1 reads as the pages, one language per response, with
no fill-in from the other language.

- Markdown twins: `/index.md` (the homepage, from `getPublicDigest`),
  `/date/YYYY-MM-DD.md` (TL;DR, video, up to 100 ranked stories with host and
  a summary for the top ten, capped at 44,000 bytes and the rest counted),
  `/week/YYYY-Www.md`, and `/api/story/{id}.md` (alias `/{id}.md`).
- `Accept: text/markdown` on `/`, `/date/…`, `/week/…` or `/{id}` returns the
  twin when Markdown ranks at least as high as HTML (`src/lib/markdown-negotiation.ts`).
  Both variants of those paths carry `Vary: Accept`, because Workers Cache
  keys on Vary and serves hits before the Worker runs.
- Anonymous MCP read tools (`POST /api/mcp`, also WebMCP): `latest_ai_news`,
  `search_news`, `get_story`, `get_ai_digest`, `get_day_edition`. The
  contract is `src/lib/public-read-tools.ts`; arguments are validated before
  any D1 read. `get_day_edition` returns the same Markdown as
  `/date/{date}.md`.
- `/llms.txt` lists the entry points; `/llms-full.txt` appends today's
  homepage Markdown.

### Usage counters (Analytics Engine)

`src/lib/usage.ts` writes one data point per request to the `USAGE` binding
(dataset `aidr_usage`, `[[analytics_engine_datasets]]` in `wrangler.toml`).
`src/server.ts` records RSS (`/feed.xml`, `/rss.xml`, `/feed.json`),
`llms.txt`, `llms-full.txt`, the Markdown twins (including `Accept:
text/markdown` negotiation) and the public `/api/public`, `/api/feed`,
`/api/story/{id}`, `/api/week/{week}`, `/api/thumb/{id}` routes. `worker/admin/mcp.ts` records one
point per MCP `tools/call`. Routes outside that allowlist are not counted, so
scanners cannot grow the dataset. Layout: `blob1` surface, `blob2` route
template (ids, dates and weeks replaced, no query), `blob3` MCP tool (or empty),
`blob4` client bucket (`ios-app`, `chrome-extension`, `web`, `mcp-client`,
`feed-reader`, `browser`, `bot`, `other`), `blob5` app version (only for
`ios-app` and `chrome-extension`, else empty; rows from before it existed read
it as empty), `blob6` the iOS open marker (`d`, `dm`, `n`, else empty; see
"iOS active users" below), `double1` 1, `double2` HTTP status, `index1` surface. No IP, user agent or
query string is stored. Without the binding the code is a no-op, and a
`writeDataPoint` error is swallowed. A negotiated Markdown response counts only
for the negotiable pages (`/`, a story id, `/date/:date`, `/week/:week`); any
other path that answers `text/markdown`, such as a 404, writes nothing.

The counts are a floor, not request totals. Workers Cache (`[cache] enabled`)
answers `/api/public`, `/api/feed`, `/api/story/{id}` and `llms.txt` before the
Worker runs, so those count about once per cache TTL per key per location.
`/feed.xml` is served from the Worker's own `cachedLocaleResponse` inside the
wrapper, so feed hits do count. Compare surfaces week over week, not as
absolute traffic.

Closed days are also copied to Basin, table `default.aidr_analytics` in the
`aidr-analytics` bucket on the AI;DR account (`worker/analytics-archive.ts`).
That copy is the forever store. Analytics Engine stays the live window, which
is cheaper than keeping every point there. `fetchClientUsage` and
`fetchTraffic` add the Basin rows to the live query. The same account and key
keeps the live row, so a day is not counted twice. A different account is
summed, which is how the old account's history stays visible after the Worker
moves. Worker request hours (requests, errors, response time) use the same
rule. The 30-minute alarm appends one settled UTC day when `BASIN_INGEST_URL`
is set. Without `BASIN_SQL_TOKEN` the reads stay live-only. A Basin query
returns at most 10,000 rows, so a longer read goes on from the last bucket, up
to 10 pages. Past that, or when a page fails, the read counts as failed rather
than showing a history with its oldest days missing.

The Worker's own cache (`edge-cache.ts`) keeps an SSR entry fresh for the
page's `s-maxage`, then serves it stale for up to `EDGE_CACHE_STALE_S` (1h)
while one background render per key per isolate refreshes it, so a colo
re-renders off the request path instead of on it. For the homepage policy
(`s-maxage=300, stale-while-revalidate=600`) a reader without a browser copy
sees a render at most 80 minutes old: 5m fresh + 1h stale in the Worker, then
5m + 10m at the CDN. `Server-Timing: aidr-cache`
reports `HIT`, `STALE`, `R2` or `MISS`; web-vitals splits by the same value.
The same header carries the request's stages (`request-timing.ts`): `cache`
(the Worker cache lookup), `d1` (through the end of the feed batch), `ssr` (the rest of the render, left out when it waited on no I/O, as on a homepage miss where `d1` already holds the wait), then
`total` and `iso` (this isolate's request count). Each `dur` is the I/O
waited on since the previous mark.

Homepage, story and archive pages also have a tier shared by every colo: R2
(`OG_CACHE`, objects under `html/`, `global-html-cache.ts`) holds the same
stored entry, gzipped, for keys in exactly one language
(`isGloballyCachedKey`): bare `/` and `/?lang=`, the homepage with a blanked
facet, story pages and day and week archives. `?q=` and any other param stay
local. The homepage's `?tag=` and `?category=` keep their name with an empty
value in the key and the render (`normalizedCacheUrl`): the loader ignores
them and `routes/index.tsx` applies the filter after hydration, so every tag
view shares one copy per language. That copy is still faceted (`noindex,
follow`) and apart from the plain homepage, and stays fresh
`HOME_FACET_FRESH_S` (30 min): crawlers following story tag links were more
than half of the homepage's renders. There is one object per key, overwritten
in place. Its custom metadata is `{version, expiresAt, encoding, settled?}`: a
copy is read only while `expiresAt` (render time + fresh +
`EDGE_CACHE_STALE_S`) holds and either `version` equals this deployment's id
(`CF_VERSION_METADATA`) or the render was settled. A settled page (a story
past its 72h rank window, a past day, both marked with
`EDGE_FRESH_HINT_HEADER`) is fresh for `EDGE_CACHE_SETTLED_FRESH_S` (36h), a
settled story for `STORY_SETTLED_FRESH_S` (7 days), and both survive deploys:
their HTML names chunks the deploy carries for `ASSET_RETENTION_MS` (9 days)
after the build that rendered it was replaced, and
`html-cache.test.ts` holds every layer's sum inside that. A colo keeps a
shared key at most `EDGE_CACHE_FRESH_MAX_S` (1h) before it asks R2 again, and
offers Workers Cache only the part of that hour that is left (a stale copy
goes out with the page's own `s-maxage`), so
an admin reject, restore or re-rate and an unmerge apply drop the story's R2
copies (`purgeStoryHtml`, free deletes) and every colo shows the change
within about an hour. A settled story's R2 copy is also dropped when the
story has an `item_content_log` row newer than the copy (one indexed D1 read
per R2 hit), so title and summary edits show within the hour too; changes that
log no row (a backfilled image, tags) show within the 7 days. Day pages that
list a rejected story keep it up to their 36h settled window. Bump `EDGE_CACHE_VERSION`
to drop every copy at once. A story's key (`edgeCacheVersion`) also names the
story page code that rendered it: `__v` is `3.<render>`, with `<render>` the
hash `scripts/story-render-version.ts` takes of the story route and the
components it reaches. A settled copy rendered by older story page code is
therefore never read, so a story page UI change reaches every story at once
instead of after the 7 days. The Worker stamps each story render with
`x-aidr-story-render`, which the static page capture reads
(`plans/static-pages-2026-12.md`, Render version). A colo with no usable local copy reads R2 before it renders: a
fresh or stale copy is served as `R2` and copied into the local cache with
its original `x-aidr-stored-at`, so the fresh and stale windows still count
from the render. A local STALE entry checks R2 first and takes a fresh copy
without rendering. Every render of a 200 for a shared key writes R2, except a
story still in its rank window (fresh for minutes, rarely read back), since a
render only happens when neither the colo nor R2 holds a fresh copy: writes
stay near one per key per fresh window, about 4 homepage keys x 288 a day
plus one per story or day render that found no copy, against R2's
1M free writes a month. A request served by the local cache costs no R2
operation; a cold colo costs one read. A failed read or write is swallowed:
that colo falls back to its own cache and renders. Each document served
through the Worker cache logs one
`{ event: "html-cache", state, path, lang, age, global }` line to Workers
Logs (no cookie, URL or user agent).

Which client pulls the news (`classifyClient` in `usage.ts`) is decided in this
order: the `X-AIDR-Client: <app>/<version>` header our own apps send
(`ios/0.1.0+12` from `apps/ios/.../APIClient.swift`, `extension/<manifest
version>` from `apps/extension/js/client-header.js`; the app name is a closed
set and the version a short semver-like value, anything else is ignored), then an
`Origin` of `chrome-extension://`, then a same-origin browser request from the
site (`Sec-Fetch-Site: same-origin` or `Origin: https://aidr.today`, bucket
`web`), then the User-Agent buckets. Every signal but the User-Agent is
client-supplied, so the buckets are telemetry, not proof, and a spoofed header
only moves one request between buckets. Only the bucket and the validated
version are stored, never the header, the User-Agent or an identifier. The
extension sends the header only from a real extension (a web preview would need
a CORS preflight). The iOS app's list thumbnails load through `AsyncImage`,
which cannot add a header, so `/api/thumb` hits from the app count under
`other`; use the feed routes to read app usage.

#### iOS active users (no identifier)

The app adds `X-AIDR-Seen` to the first API request of a new UTC day:
`d` (first open today), `dm` (also first this month) or `n` (first ever,
which counts as both). Every other request carries no header. The app keeps
three UserDefaults flags (last day, last month, ever) and stores them only
after a 2xx (or a 304 revalidation, which is real activity), so a failed request announces again; the
requests of one open share one mark (`SeenMarker.swift`). There is no UUID, no
device id and no time finer than the day. The Worker (`parseSeenHeader` in
`usage.ts`) accepts exactly `n`, `d`, `dm`, only when the client bucket is
`ios-app`, and writes it as `blob6`, next to the route and status. Nothing
else is stored with it: no IP, header text or user agent. Per UTC day:
DAU = `d` + `dm` + `n`; MAU-proxy = `dm` + `n` (add up a calendar month for
MAU); new installs = `n`. They are in `active` of `GET /api/admin/clients`
and in `agent clients` (`CLIENT_ACTIVE_SQL`). Workers Cache can answer an API
route before the Worker runs, so a day's marker can be lost on a cached hit: all
three are a floor. The marker stays in the App Store label's "Other Usage Data,
not linked" category because it holds no identifier (`apps/ios/AppStore/privacy.md`, C9).

#### iOS product analytics (`POST /api/e`)

Separate from the counters above, the iPhone app sends anonymous product events
(`app_open`, `story_open`, `read_original`, `open_aidr_page`, `share`, `like`,
`language_switch`, `notify_toggle`, `signin`, `explain_feedback`, `timeline_switch`, `interview`, `taste_signal`; the last two carry only a step or a signal kind, never a story, topic, tag or source). The app has no analytics SDK and
no third-party domain. `AnalyticsClient` queues up to 50 events in memory and
posts at most 20 at a time to `POST /api/e` (`src/routes/api/e.ts`,
`worker/ios-events.ts`) when the app goes to the background and every 30 s while
active. The Worker reads only the `ios-app` client bucket (`X-AIDR-Client`), caps
the body at 4 KB and a batch at 20 events, rate-limits per IP with
`EVENTS_LIMITER` (6 a minute), keeps only names and params listed in
`IOS_EVENTS` (`src/lib/analytics/events.ts`; enum values only, an event with a
missing or unlisted required value is dropped), and forwards the rest with
`ctx.waitUntil` to PostHog's `/batch/` endpoint. Each forwarded event carries
`platform: "ios"`, `app_version`, the app's random install id as `distinct_id`,
`$process_person_profile: false` and `$geoip_disable: true`. The client IP is not
forwarded, but PostHog also sees the Worker's request: turn on "Discard client IP
data" in the PostHog project settings. `POSTHOG_PROJECT_TOKEN` and
`POSTHOG_HOST` (the website's `VITE_POSTHOG_*` values) are Worker vars; either one
unset makes the endpoint accept and drop (204). The website's PostHog project is
shared, so **website dashboards, funnels and retention must filter on
`platform`** (web events have none or `surface: "web"`; iOS events have
`platform = ios`). iOS names never repeat a web event name
(`ios-events.test.ts`), and the Swift list (`AnalyticsEvent.swift`) is tested
against `IOS_EVENTS`. The App Store privacy answers for this are in
`apps/ios/AppStore/privacy.md` (C10 to C14).

`GET /api/admin/clients` (`worker/client-usage.ts`, `agent clients`, the
"API clients" section of the admin panel) reads the last 14 days from the SQL API
with `CF_ANALYTICS_API_TOKEN`: hits per client per UTC day and the app versions
seen with their hits and last time. Without the token it answers
`{ "status": "unconfigured", … }`, never zeros. Other totals can be read
directly, for example weekly totals against the Analytics Engine SQL
API (`POST /client/v4/accounts/{id}/analytics_engine/sql`):

```sql
SELECT toStartOfWeek(timestamp) AS week, blob1 AS surface, blob2 AS route,
       blob3 AS tool, blob4 AS client, SUM(_sample_interval * double1) AS hits
FROM aidr_usage
WHERE timestamp > NOW() - INTERVAL '90' DAY
GROUP BY week, surface, route, tool, client
ORDER BY week DESC, hits DESC
```

## Ops pitfalls

- **Migrations are additive only.** `deploy-web.yml` applies D1 migrations
  (`migrate` job) before the Worker deploy, and a failed post-deploy smoke
  runs `wrangler rollback` to the version recorded before the deploy. The old
  code then runs on the new schema. A migration that drops or renames a
  column or table, or adds a NOT NULL column with no default, breaks that
  rollback: ship it in two deploys, with the code that stops using the old
  shape first and the destructive migration after.
- `LLM_STEP` and `BACKFILL_TRANSLATE_STEP` use `retries: 0` and a 5-minute
  timeout, above `TRANSLATE_TIMEOUT_MS`, so a slow translate can return and
  write. `TLDR_STEP` uses one retry (`limit: 1`, `delay: 10_000`) and a
  4-minute timeout, because a Durable Object reset used to fail the edition
  for the rest of the hour. A failed score/TL;DR call must not abort close-run.
- Just before close-run, the `health-check` step (`worker/health.ts`)
  reports to Sentry/Bugsink when: a Telegram channel has no post for >26h
  (a missed daily digest; checked during local 09–23h), >50% of the run's
  LLM chain calls (min 4) exhausted every fallback (a call that a later model served is a success; chain-down per task still counts attempts), TL;DR failed 3 runs in a row, a step failed, or the run errored. Fired keys go
  in `stats.alerts`; the same key is silent for 6h. External uptime
  monitors poll `GET /api/health` (503 when the newest run is down).
- English left in Vietnamese (`worker/translation-english.ts`, same step,
  no model call): the translate and backfill-translate steps count the
  EN→VI rows they write per served model (a kept repair counts for the
  repair's model) in `stats.viEnglish`, with the rows whose **summary** has
  no Vietnamese diacritics (`looksVietnamese`). Titles are not judged: the
  prompt keeps a paper title it cannot render, and product names with
  versions, in English on purpose, and those cluster by source (arxiv-research,
  hf-papers) and swing with the day's mix. The blind spot is a model that
  leaves every title English under a Vietnamese summary; a half-translated
  summary is not counted either. The check sums
  the last 24h of live runs plus this one and raises
  `translation-english:<model>` (warning; Telegram DM, and a GitHub issue in
  `duyet/aidr` only when `GITHUB_ALERT_TOKEN` is set, see below)
  when a model wrote ≥ 40 rows and > 10% kept English (5 of 40, 9 of 80, 13 of 120). A key fires once per
  24h: the check reads the window's `stats.alerts`, not the 6h cooldown.
  Baseline, 7 days to 2026-10-14, items attributed by fetch run, summaries
  only: gemini 1/558 (0.2%), Laguna 2/78 (2.6%), gemma-latest 0/36. Judging
  titles too read 7/558 (1.3%), 5/78 (6.4%) and 3/36 (8.3%); all the
  difference was kept titles, so a paper-heavy day could have false-alerted.
  No 24h window reached 10% either way. At 10% a model whose true rate is 2.6% false-fires 0.37% of 40-row windows and 0.024% of 80-row windows, while one at 10% fires 37-41% of them (15% would catch it only 5-10%). The daily summary lists each
  model's 24h count.
- Cluster model linking unrelated stories (`worker/cluster-gate.ts`, same
  step, no model call): the check sums `stats.clusterGate` over the same
  24h window plus this run and raises `cluster-unrelated:<model>`
  (warning, routed to `duyet/aidr`) when a model proposed ≥ 20 links to
  existing stories and the gate rejected > 10% of them. Once per model
  per 24h, like `translation-english`. Baseline from rolling 24h windows
  every 30 min with 20+ links, 2026-09-28 to 10-14. The denominator is
  links into existing stories that merged, title-pass links included, not
  the links the model proposed. `llm_calls` starts 10-07, so links before
  it count as Laguna (every recorded cluster call before #541 is
  Laguna). Laguna over the whole era: median 6%, p90 25%, max 36%, above
  10% in 172 of 494 windows, all ending between 09-30 18:00 and 10-04
  11:30 UTC (the merges of 09-30 to 10-03). Laguna
  attributed by `llm_calls` (10-07 to 10-10): median 2.6%, max exactly
  10%, so this rule would not have fired then. gemma-latest: median 0%,
  max 2.7%, 1 of 95 links overall. A model at 1.1% false-fires 0.12% of
  20-link windows; one at Laguna's era mean (10.4%) fires 35-51% of them,
  one at 25% fires 91-99%. Re-measured with the #745 gate over 09-30 to
  10-14 (431 links): Laguna windows above 10% rise from 63 to 120 of 371,
  Laguna by `llm_calls` (10-07 to 10-10) max 6.7% -> 9.1%, and the
  windows from 10-10 14:00 (gemma-latest, glm-latest) stay at median 0%,
  max 4.3%, none above 10%.
- Image coverage collapse (`worker/image-coverage.ts`, same step, no model
  call): one D1 read per run gives each source's published items with a
  usable image over 24h and 7 days. Usable is `image_url` set, or a media
  manifest with an image asset or a video with a poster (the Telegram photo
  path's test). A source is eligible when it has ≥ 21 items in 7 days and
  ≥ 60% coverage over them. It raises `image-coverage:<source>` (warning,
  routed to `duyet/aidr`) when it has ≥ 4 items in 24h and the 24h share is
  under half its 7-day share. Once per source per 24h, like
  `translation-english`: the check reads the window's `stats.alerts`, not
  just the 6h cooldown. Sources that rarely have pictures sit under the 60%
  bar and never alert. Baseline, 7 days to 2026-10-16 (24h / 7d coverage,
  items a day): marketbrief 100% / 100% (27), huggingnews 100% / 100% (16),
  techmeme 100% / 100% (15), hn 83% / 80% (13), techcrunch-ai 100% / 98% (7),
  theverge-ai 100% / 100% (4), the-decoder n/a / 96% (3); exempt by baseline:
  lobsters 44% / 54% (7), hf-papers n/a / 53% (5), arxiv-research 83% / 38%
  (3), simonwillison 0% / 36% (2), openai 0% / 0% (1). `agent audit` prints
  every source's two shares under `imageCoverage` (from
  `/api/system/sources`) and counts the ones that would alert now. The
  7-day share includes the 24h being judged, so a total collapse of a
  high-volume source barely moves its own baseline.
- Dangling merge (`worker/dangling-merges.ts`, same step, no model call, #791):
  one D1 read per run counts `merged` rows whose `duplicate_of` is no `items`
  row, first fetched in the last 2 days. It raises `dangling-merge` (error)
  once per 24h, like image coverage, with up to 5 sample rows. The window
  keeps the 386 September rows that wait on labels (#793) from firing it on
  every run. The merge guard (`normalizeClusters` only maps exact sent
  aliases to row ids) makes a new row a regression. A row merged through the
  upsert long after its first fetch is not counted.
- Traffic and response time (`worker/traffic.ts`, same step, no model call):
  one Cloudflare GraphQL read of `workersInvocationsAdaptive` (script `aidr`,
  hourly, by invocation status) over the last 48 settled hours plus the 7
  days before them. An hour is read once it ended 10 minutes ago
  (`TRAFFIC_SETTLE_MS`), so ingestion lag cannot look like a quiet hour; an
  hour with no row is 0 requests. Each hour's baseline is the median of the
  same UTC hour on the 7 days before. `traffic-low` fires when each of the
  last 3 settled hours has under 40% of its baseline's requests;
  `traffic-slow` when each has a response p99 (`requestDurationP99`, time to
  deliver the response) over 2x its baseline's. Hours whose baseline is under
  300 requests never fire. Warning, routed to `duyet/aidr`, once per key per
  24h like `translation-english`. Needs the `CF_ANALYTICS_API_TOKEN` secret
  (Account Analytics: Read); unset or refused, the check logs one
  `health-check traffic skipped` line per run and raises nothing.
  Baseline, read in 9-day windows like the check's own read (the counts
  are sampled estimates: a 30-day read rounds them to tens and moved one
  hour's median from 969 to 770): 23,024 to 37,574 requests a UTC day from
  10-09 to 10-16. On 10-16 22:00 to 10-17 05:00 UTC each hour ran 450 to
  707 against same-hour medians of 809 to 1,274, a low of 40% at 22:00 and
  44% and 49% after it, so the 40% rule stays quiet on that dip and a 50%
  rule would have fired once. Over the 273 hours from 2026-10-02 17:00 to
  10-17 05:00 UTC with a full baseline of at least 300: 5 single hours were
  under 40% and no 3-hour run was (0 alerts); at 50%, 15 hours and 1 run;
  at 60%, 34 hours and 4 runs. Response p99 passed 2x in 6 hours and fired
  once, 10-05 16:00 to 18:00 (4.3 to 4.5 s against about 2.2 s, on 250 to
  310 requests an hour). Wall-time p99 is not used: it counts `waitUntil`
  work and the ingest Workflow's steps (hourly wall p99 up to 275 s against
  a 3.3 s median), passed 2x in 24 hours, and would have fired 3 times. What this cannot see: bots
  and agents are not separated from readers; the counts include Workflow
  and Durable Object alarm invocations and leave out pages Workers Cache
  answers before the Worker runs; and a Worker that cannot run cannot raise
  this alert (external monitors on `GET /api/health` cover that).
- `GET /api/admin/diagnostics` (MCP `get_diagnostics`, `agent diagnose`,
  `worker/diagnostics.ts`) is the one read for "why is it slow or quiet":
  verdicts plus the last 10 live runs, 48h of `stats.alerts`, source
  streaks, `traffic` (above) and `stuck` counts. `stuck.enSummaryNoText`
  counts the rows the English summary step skips for having no text;
  `enSummaryOver24h`, `translateOver24h` and `unscoredOver24h` count rows
  still in each backfill queue 24h after they were first fetched, from the
  step's own SELECT (newest 1,000 rows each). That SELECT is counted without
  the attempt cap, so a row the model keeps refusing shows up there.
  `verdicts.stuckRows` sums those three; the no-text rows are settled and
  left out. `ingest.stuckRun` is the newest run
  when it is still unfinished past the 25-minute coalesce window; the
  longest closed run over 2026-10-14 to 10-17 took 17 minutes. Recovery
  stays with the GitHub Actions watchdog (Scheduling & coalesce); the
  report only makes a stuck run visible.
- Source fetch failing (`worker/health.ts`, same step, no model call):
  `fetch-<id> step failed` is one line per failed source step, carrying the
  error name and message with URL query strings dropped
  (`describeFetchError`, not `sanitizeError`, which turns every non-LLM
  message into "Provider request failed"). A source whose
  `sourceHealth.failedRuns` reaches 3 (its fetch step failed in 3 runs in a
  row, this one included) raises `source-failing:<id>` (warning, kind
  `health`, so Bugsink triage treats it as worker-owned). When the latest
  failure is `blocked` the key is `source-blocked:<id>` and the title reads
  "Source blocking the Worker", so a wall is told apart from an outage. The 6h cooldown
  applies, so one source reports at most 4 times a day. The streak is the one
  the dashboard's 48-run `failing` flag reads; only the threshold differs.
  Baseline, Workers Logs 2026-10-19, per 24h (48 runs): the four `release-*`
  rows each failed 6 to 15 runs; `cloudflare-blog`, `hf-papers`, `hf-blog`,
  `genk-ai` and `hf-models-*` a few. False positives, an estimate that
  assumes failures are independent (clustering would make it worse): at 6 of
  48 runs a source completes a 3-run streak about 0.08 times a day, at 15 of
  48 about once a day. So until the release rows stop failing, the worst one
  can alert roughly daily; a few failures a day on the other sources almost
  never do. A source that fails once and recovers never alerts. Disabled and
  `push` rows hold `failedRuns` at 0. A run that ended before its fetch
  outcome settled passes no source health and raises nothing.
- Owner alerts (`worker/owner-alerts.ts`, same durable step, both optional):
  `TELEGRAM_OWNER_CHAT_ID` DMs each freshly fired alert (same 6h cooldown)
  with evidence and the run link, plus one daily summary in the first run
  between 09–12h local (`daily-summary:<date>` in `stats.alerts` makes it
  once per day). `GITHUB_ALERT_TOKEN` (fine-grained PAT, Issues read/write on `duyet/aidr` and
  `duyet/anyrouter`)
  files `aidr-alert` issues, and only when it is set (it is not set on the
  Worker today, so the Telegram DM is the only report; a run that fires
  alerts logs one `GITHUB_ALERT_TOKEN is not set` warning naming them): LLM keys → `duyet/anyrouter`, others →
  `duyet/aidr`. An open issue with the same fingerprint gets a comment at
  most once per 24h instead; max 3 GitHub writes per run. Errors are logged
  and sent to Sentry, never fail the step.
- Owner DMs take only a Telegram user id (positive digits): `@name` and
  negative group or channel ids are refused without a call. The
  new-subscriber ping (`worker/subscribe/owner-notify.ts`) carries the
  subscriber's email, so it uses the same `sendOwnerDm` and never a language
  channel id; with `TELEGRAM_OWNER_CHAT_ID` unset only the
  `OWNER_NOTIFY_EMAIL` email goes out.
- Daily video dispatch (`worker/daily-reel-dispatch.ts`, same step): from
  08:00 to 10:00 local (01:00–03:00 UTC), after notify has sent the digest,
  it starts the day's live `daily-reel.yml` run with `workflow_dispatch`
  (`ref: master`, `dry_run: "false"`, `date`) using `GITHUB_ALERT_TOKEN`
  (needs Actions read and write on the repo). It first lists the workflow's
  dispatched runs and does nothing when one is titled `Daily Reel <date>`
  (a dry run's title ends in `(dry run)`), since a second run re-voices the
  cut on a fresh runner. A started or found run records
  `daily-reel-dispatch:<date>` in `stats.alerts`, which stops the retries;
  the window stays inside the 12-run history that holds it. No token only
  logs. A refused token (401, 403, 404, 422) raises
  `daily-reel-dispatch-failed` with the manual command; any other failure
  retries on the next run. GitHub fired the workflow's own 02:30 UTC cron 5
  to 22 hours late from 10-25 to 12-03, once past local midnight, where it
  rendered the next day before its digest. The workflow has no cron now. The
  Worker may have no token, so `.github/workflows/daily-reel-kick.yml` (four
  crons an hour, like `ingest.yml`) dispatches the same run with the
  repository's own token: from 08:00 to 20:00 local, once `/api/public`
  carries today's date, and not when a dispatched run titled
  `Daily Reel <date>` exists. The Worker's dispatch and the kick share that
  title test, so the first one wins.
- Daily video watchdog (`worker/day-video-watchdog.ts`, same step): during
  10–14h local (03:00–07:00 UTC) it confirms the day's video against each
  record: `day_videos.youtube_id`, `short_id` and `youtube_id_vi` (the
  Vietnamese page's video, the subtitled or the Vietnamese-voice cut), a
  Page Reel whose caption mentions `aidr.today/date/<date>` (Graph, the
  Worker's Page token), and a `day_video_posts` row per Telegram channel
  (`telegram-en`, `telegram-vi`; migration 0062). Telegram cannot be read
  back, so the post path writes that row: `publish.mjs --steps telegram
  --prod` after each channel post (`agent day-video-posted` →
  `PUT /api/admin/day-videos/:date/posts`, an upsert; every --prod run
  records the posts already in `STATUS.json` again, so a failed record is
  filled in by the next run), and the Worker's card post
  (`POST /api/admin/day-videos/:date/telegram` without `chat_id`). The
  10h start is the deadline: the dispatch starts the run from 08:00 and a
  run takes 45 to 100 minutes (timeout 120), so by 10:00 every target is
  posted or its run is still going. The window ends at 14h so it stays
  inside the 12-run health history (about 6 hours) that holds its markers;
  a kick that GitHub fires hours late can land after it. The
  `daily-reel.yml` runs of the date (GitHub API, with `GITHUB_ALERT_TOKEN`
  when set, else without a token from shared Cloudflare IPs) are context
  only: the latest run's link in the alert, and a live run (not titled
  `(dry run)`) still in progress waits. A run's date is the `date` input in
  its `run-name`, else the local day it was created. A failed GitHub lookup
  only loses that context. Once every target is confirmed,
  `day-video-ok:<date>` in `stats.alerts` skips the rest of the day's
  checks. A missing target raises `day-video-missing` once a day, with the
  rerun command
  (`gh workflow run daily-reel.yml -R duyet/aidr -f dry_run=false -f date=<date>`).
  A failed lookup, or a run of the date still in progress, waits for the
  window's last check (the first run whose next ingest starts after 14h);
  if that run never comes, it is not reported. The rerun skips every post
  already made (the cached `STATUS.json`, the day page, the Page's Reels),
  so it fills only the gaps; rerun before local midnight, since a past date
  needs a committed `videos/daily-news/editions/<date>/edition.json`. On a
  hand-published day (`HAND_PUBLISHED`) the workflow skips Telegram, so a
  missing Telegram post there is posted by hand:
  `node scripts/publish.mjs <date> --lang en --steps telegram --prod`
  (`--lang visub` for the Vietnamese channel), which records it.
  Each missing target also counts its streak from the same tables (and the
  Page's Reel captions), six days back: `YouTube Short: not on the day page
  (missing 3 days in a row)`, `7+` when the whole window is empty. A streak
  of two or more adds the credentials to check (`YOUTUBE_*`,
  `FACEBOOK_PAGE_*`, `TELEGRAM_*`), because a rerun cannot fix an expired
  token: 10-16 to 10-20 raised the same alert five evenings, and the 10-20
  run log shows a revoked YouTube refresh token and a Facebook permission
  error.
- `run()` still upserts at start **before** `pruneLlmCalls` / fetch / LLM.
  Do not wrap `open-run` in `safeStep`.
- Per-model caps in `worker/llm/timeouts.ts`: score `SCORE_SLICE_MAX_MS` 70s, TL;DR
  `TLDR_SLICE_MAX_MS` 135s, translate first token `TRANSLATE_FIRST_TOKEN_MS`
  35s. Cluster (`worker/cluster-llm.ts`): `CLUSTER_SLICE_MAX_MS` 45s inside the
  120s `CLUSTER_TIMEOUT_MS`. Served cluster calls finish within 30s; at 90s
  a stalled first hop left each later id 13.3s, under the 20s first-token
  cutoff (#672). Each extra chain id also holds back a fallback floor: with
  `anyrouter/auto` as a fifth id, the last id got 18.3s after a stalled
  first hop; without it, 35s.
- Do not treat GitHub Actions SUCCESS as a finished ingest. Poll
  `GET /api/system` (no-store) until `lastRun.id` matches the POST `id`
  (or at least is no longer the previous id) and `runsToday > 0`.
- Do not invent a `:05/:20/:35/:50` schedule fire.

## YouTube credentials (token broker)

The daily video uploads to YouTube from GitHub Actions. The OAuth credentials
live in Cloudflare; Actions only holds a bearer for the broker.

- `worker/youtube-token.ts` `getYoutubeAccessToken(env)` refreshes against the
  pinned `https://oauth2.googleapis.com/token` with the Worker secrets
  `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN`. The
  access token is cached in D1 (`yt:access`) until 5 minutes before it
  expires. All YouTube state is rows of the `yt_state` table (`worker/yt-state.ts`;
  `key`, `value`, `expires_at` in ms): reads ignore an expired row and every write
  deletes the expired ones. There is no KV namespace.
- `POST /api/internal/youtube-token` (`Authorization: Bearer
  YOUTUBE_BROKER_SECRET`, constant-time compare) returns
  `{access_token, expires_in}`, `Cache-Control: no-store`. It is a 404 while the
  secret is unset and never returns the refresh token or client secret.
  `yt-upload-api.mjs` calls it when `YOUTUBE_BROKER_URL` and
  `YOUTUBE_BROKER_SECRET` are set; the direct refresh with the old trio is a
  fallback for the transition only.
- Rotation: if Google returns a new refresh token it is stored in `yt:refresh`
  (with `yt:refresh-base`, a hash of the Worker secret it replaced) and read
  first. Putting a new `YOUTUBE_REFRESH_TOKEN` on the Worker (a re-mint) wins
  over the stored one.
- `invalid_grant` is a typed error. `yt:status` keeps the last ok time and
  last error code. The `health-check` step (`keepYoutubeTokenAlive`) forces a
  refresh once a day so the token never idles; on `invalid_grant` it raises the
  `youtube-token-invalid` alert with the fix. Other failures only update
  `yt:status`. No token or Google response body is logged or returned.

### One-click re-auth

A Testing-mode OAuth app expires refresh tokens 7 days after they are minted, and
no API mints one without a person. So the Worker asks for a new one before the old
one dies, and a single click does it.

- `keepYoutubeTokenAlive` emails `OWNER_NOTIFY_EMAIL` (from the notes From, through
  the `EMAIL` binding) when the token is rejected (`invalid_grant`) or when the
  one-click token is `YOUTUBE_TOKEN_MAX_AGE_DAYS` old (default 5). At most one
  mail per 24 hours per reason (`yt:mail:<reason>`). It never throws and never
  blocks ingest.
- The mail holds `/api/internal/youtube-auth/start?t=<token>`: an HMAC-SHA256
  (key derived from `YOUTUBE_BROKER_SECRET`, constant-time check) over
  `{purpose, exp (24 h), nonce}`. The nonce is a `yt_state` row, burned on first use, so
  the link works once (a mail scanner that opens it uses it up; the next daily
  warning sends a fresh one). `start` redirects to Google's pinned authorize URL
  (`access_type=offline`, `prompt=consent`, `include_granted_scopes=false`, a signed
  single-use `state`).
- `/api/internal/youtube-auth/callback` verifies the state, exchanges the code at
  the pinned token URL with `YOUTUBE_WEB_CLIENT_ID`/`SECRET` (fallback:
  `YOUTUBE_CLIENT_ID`/`SECRET`), calls `channels.list?part=id&mine=true` and
  requires `YOUTUBE_CHANNEL_ID` (default `UCGDB5uD8znydgMg2XLOj04w`). Only then it
  stores `yt:refresh`, `yt:refresh-base` (so it wins over the env token),
  `yt:client` (the client that minted it; a refresh must use the same one) and
  `yt:minted`, and clears `yt:access` and the error status. Both routes are 404 while
  `YOUTUBE_BROKER_SECRET` is unset. No token or code is logged or shown.
- No `yt:minted` record (the token came from `wrangler secret put`): age is
  unknown and nothing warns until the first one-click sign-in.
- `YOUTUBE_TOKEN_MAX_AGE_DAYS=0` turns the warnings off once the app is in production.

**Owner steps for one-click, once.** In Google Cloud, create an OAuth client of type
"Web application"; add the redirect URI
`https://aidr.today/api/internal/youtube-auth/callback`; add the channel owner as a
test user. Then `wrangler secret put` `YOUTUBE_WEB_CLIENT_ID`,
`YOUTUBE_WEB_CLIENT_SECRET` and `OWNER_NOTIFY_EMAIL` (and `YOUTUBE_BROKER_SECRET` if
not set). The first sign-in is the first email, or sign the link yourself by hand.

**Owner steps, once.** The refresh token keeps dying (#962, #635), most likely
because the Google OAuth consent screen is in Testing mode, where refresh
tokens expire after 7 days.

1. Google Cloud console, OAuth consent screen: publish the app to "In production".
2. Re-mint the token as the channel owner: `node .agents/skills/aidr-youtube-upload/bin/yt-oauth.mjs`.
3. `wrangler secret put YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN`
   (and `YOUTUBE_BROKER_SECRET`, any long random string).
4. GitHub: secret `YOUTUBE_BROKER_SECRET` (same value), variable
   `YOUTUBE_BROKER_URL` = `https://aidr.today/api/internal/youtube-token`.
5. After a green run, delete the old three secrets from GitHub Actions.

## Pipeline (per ingest run)

### 1. Fetch

Each enabled source row (`sources` table) maps to an adapter
(`worker/sources/registry.ts`): HN via Algolia: the front page plus every
story at `popularMinPoints` (20, migration 0069) or more in the window,
kept when the title passes the AI-keyword pre-filter. No search sends an
Algolia `query`, and a `query` key in the row is ignored: HN Algolia
requires every query word, so `AI OR LLM` required the word `OR` and
matched nothing (#873). An unfloored keyword search would add over 250 AI
posts a day, 70% of them under 5 points, so there is none. Over 48h on
2026-10-16 the 20 floor added at most 14 stories the front page had missed,
under one per run, so HN has no `maxItems` (newest-first would cut the late
risers the floor exists for),
HuggingNews via its `__data.json` (+ per-story detail for body/sources),
Lobsters via `/t/{tag}.json` (`ai` / `ml` / `vibecoding` by default; broad
`filteredTags` such as `programming` keep only AI-keyword titles),
generic RSS (`openai`, `google-ai`, `hf-blog` feeds), Anthropic Newsroom
HTML (`/news` listing — no official RSS), xAI News via sitemap
(`https://x.ai/sitemap.xml` `/news/<slug>` locs + `/news` listing titles),
MarketBrief AI hub via `/{topic}/__data.json` (default topic `ai`;
war/politics stay out; + per-story detail for body and its key-source
tweets, stored in `item_sources` like HuggingNews). Extra RSS: `deepmind`, `aws-ml`, `google-dev`,
plus lab/vendor blogs and newsletters added in migration 0044 (`mistral`,
`nvidia-blog`, `nvidia-dev`, `microsoft-research`, `apple-ml`,
`together-ai`, `github-ai`, `latent-space`, `interconnects`, `import-ai`,
`bens-bites`, `ahead-of-ai`; broad feeds use `keywordFilter: "ai"`, each
has a 2–4 `maxItems` cap). Migration 0058 (2026-10-11) disables the sources
that refuse Workers egress and adds the probation sources in the table below.

#### Source table (migration 0058 changes)

| id                                                                        | adapter                                          | family             | state                | decision                                                                                                                                                                                       |
| ------------------------------------------------------------------------- | ------------------------------------------------ | ------------------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reddit-ml`, `reddit-localllama`, `reddit-singularity`                    | `rss`                                            | `reddit`           | disabled             | Reddit refuses Workers egress: `fetch_failed` on all 135+ runs, 0 items.                                                                                                                       |
| `xai`                                                                     | `xai`                                            | n/a                | disabled             | x.ai answers the Worker with HTTP 403: 517 runs, 0 items.                                                                                                                                      |
| `ahead-of-ai`                                                             | `rss`                                            | n/a                | disabled             | 0 items in 409 runs. The feed is alive (newest post 2026-09-29, one every two to three weeks), so this is a quiet-feed call.                                                                   |
| `arstechnica-ai`                                                          | `rss`                                            | n/a                | enabled              | Re-pointed to `feeds.arstechnica.com/arstechnica/technology-lab` with `keywordFilter: "ai"`; the old URL failed on 517 runs. 7 of 20 titles pass the filter.                                   |
| `mistral`                                                                 | `rss`                                            | n/a                | unchanged            | No code bug. The feed parses (89 items); its only post since seeding, Mistral Large 4, was already stored from `docs.mistral.ai`.                                                              |
| `release-ollama`, `release-vllm`, `release-transformers`, `release-codex` | `githubreleases`                                 | `oss-release`      | probation, 1 per run | GitHub REST API, `x.y.0` tags only.                                                                                                                                                            |
| `hf-papers`                                                               | `hfpapers`                                       | `hf`               | probation, 2 per run | Daily papers, top by upvotes; upvotes are not engagement.                                                                                                                                      |
| `openrouter-models`                                                       | `openrouter`                                     | `openrouter`       | probation, 2 per run | Models with `created` inside the since-window; `:variant` ids and `~` aliases (`~google/gemini-flash-latest`, a redirect to a family's newest model) skipped.                                  |
| `hf-models-qwen`, `-deepseek`, `-moonshotai`, `-zai-org`, `-mistralai`    | `hfmodels`                                       | `hf-models`        | probation, 2 per run | New release repos of one organization; quantized, adapter, SAE, draft, conversion and ComfyUI repos skipped.                                                                                   |
| `hf-trending` (migration 0064)                                            | `hftrending`                                     | `hf-models`        | probation, 2 per run | Release repos on the Hugging Face trending list, created within 14 days, ranked by `trendingScore` and sent 2 per run in a rotating window; the score, likes and downloads are not engagement. |
| `ai2`                                                                     | `rss`                                            | n/a                | probation, official  | `allenai.org/rss.xml`.                                                                                                                                                                         |
| `genk-ai`                                                                 | `rss` (`sourceLang: "vi"`, `timezone: "+07:00"`) | `vi-press`         | probation, 2 per run | Second Vietnamese row, so the VI→EN path runs again while `vnexpress-tech` is off.                                                                                                             |
| `niemanlab`, `pressgazette` (migration 0096)                              | `rss` (`keywordFilter: "ai"`)                    | `journalism-press` | probation, 2 per run | AI in newsrooms, for readers who pick News (#1332). The AI title filter keeps the trade feed's other stories out.                                                                              |
| `digiday`, `martech`, `adexchanger` (migration 0096)                      | `rss` (`keywordFilter: "ai"`)                    | `marketing-press`  | probation, 2 per run | AI in marketing and ads, for readers who pick Marketing (#1332).                                                                                                                               |

Decisions behind the table:

- **GitHub releases use the API, not `releases.atom`.** `github.com/robots.txt`
  disallows `/*.atom$` for `User-agent: *`, and no source may fetch what a
  robots.txt disallows. `api.github.com` serves no robots.txt. Titles are
  `"<project> <tag>"` (a bare tag gives the scorer nothing); the body is the
  summary. llama.cpp is not added (its tags are build numbers such as
  `b11552`, so no minor release can be told apart) and neither is Claude Code
  (`2.1.N`, a minor bump almost never happens). The four `release-*` rows
  (vllm, transformers, ollama, codex) logged `fetch-<id> step failed` 6 to 15
  times each in 24h (Workers Logs, 2026-10-19). The likely cause is the
  unauthenticated API limit (60 requests an hour per egress IP) because
  `GITHUB_ALERT_TOKEN` is not set on the Worker. That is unverified: the old
  log line kept no error text. The line now carries it; a `returned 403` or
  `returned 429` there confirms it, and setting the token fixes it.
- **Shared hosts.** `sourceSpecForUrl` maps a link to the registry row whose
  `homepage` or `feed` host serves it. The github, huggingface and openrouter
  rows therefore carry no `feed` or `homepage` (they use `repo`, `author`),
  and none is `official`; an HN link to any github.com page keeps `hn`.
- **Trending covers the organizations no org feed names.** The five
  `hf-models-*` feeds stored 2 rows in the 7 days to 2026-10-16. That day, 6
  of the top 15 trending models were release repos created in the previous 16
  days, none was stored, and 5 came from organizations no feed names
  (openbmb, LiquidAI, fishaudio, speridlabs). `hf-trending` keeps a repo
  created within 14 days, because a model trends days after upload and the
  26h since-window would miss it. `published_at` is the upload date, so a
  trending row older than 24h never enters the edition window on its own; it
  adds a source to a story when it merges into a live cluster (the existing
  canonical keeps its date) and otherwise lands on its upload day's archive.
  The 14-day gate is a cut-off, not a guarantee: drama-3, uploaded
  2026-10-01, was already past it on 2026-10-16. The cap is applied before
  ingest drops already-stored URLs, and the adapter keeps no state, so a
  head-only cap would re-send the same top 2 every run. Instead the 2-item
  window starts at `(slot * 2) mod n`, one slot per 30-minute ingest
  interval, and wraps: every candidate is sent within `ceil(n / 2)` runs and
  a repeat is dropped as already stored. Ties are ordered by id so the window
  does not shift when the API returns them in another order.
- **OpenRouter keeps no cursor.** Adapters get only `(config, sinceEpochSec)`
  and none persists state, so "new since the last run" is `created` inside the
  26h since-window; a model seen on a previous run has the same URL and
  ingest drops it as already stored.
- **Timezone.** `timezone` is a fixed UTC offset applied only to a date that
  has no zone; `Date.parse` is never used for those, because it reads the host
  timezone. GenK's live feed already says `+07`, so the key is a guard.

#### Probation

A new source starts with `probation: true` in the catalog. The rule, held by
`worker/__tests__/source-catalog.test.ts`:

- at most 2 items per run (1 for the `oss-release` family);
- no `engagement: "reader"`, and no `points` or `comments` from the adapter;
- `official` only for a first-party feed on its own host (it makes a row the
  canonical over aggregator rewrites, so a shared-host row never gets it);
- a `family` for related feeds, so they count once in `sourceCount` and in
  `pickDiverse`.

A probation source graduates by deleting the flag, once it has delivered
accepted stories on its own for two weeks (`/api/system/sources`:
`accepted` against `fetched`). A source that is `failing` or `stale` in that
time is disabled instead.

The set of sources is **declarative**: one list in
`worker/sources/catalog.ts` generates the runtime seed, the migration, and
the `/api/system/sources` + `/data` surfaces, so a source cannot reach one
and miss the others. The seed upserts name, type and config (never
`enabled`) at the start of each ingest. Nothing later in the ingest writes
`sources` rows, so nothing can undo the seed (#871). An operator can also add or enable an `rss` row at
runtime through `upsert_source` with no deploy — see
[`worker/README.md`](worker/README.md) → "Add a source without a deploy".

- **Flood gate.** A high-volume feed is cut before the scorer sees it, in
  this order: event promos drop (see the next bullet), an optional named title pre-filter (`keywordFilter: "ai"`,
  the same regex HN uses; it admits inflections such as agents,
  fine-tuning, LLMs and benchmarks, and named frameworks, platforms and
  data tooling such as LangGraph, Workers AI, vector databases and
  embeddings, but never bare words like sdk, data or tools), then a hard newest-first `maxItems` cap applied
  after the since-window filter. The Vietnamese newsroom and the four AI
  newsrooms are capped at 6 items per run each, and so are the
  `marketbrief` / `huggingnews` mirror pair (their adapters go through
  the same `applyFloodGate` in `registry.ts`). Newest-first is what makes
  the cap safe: the 26h window means the head of the feed at the next run
  is exactly what was published since the last one, so the cap samples the
  live edge and dedupe drops the rest.
- **Event-promo gate.** Every adapter's output also drops TechCrunch
  event sales before dedupe (`worker/sources/event-promo.ts`, applied first
  in `applyFloodGate` so promos never take a `maxItems` slot, and again in
  `registry.ts` `normalized` for adapters with no gate; `fetched` in source
  health counts what is left after the drop): a `techcrunch.com` URL whose title pairs
  pass/ticket with a sale word (save, deal, early bird, last chance, pay
  more), "Exhibit at ...", a "N days/hours to Disrupt" countdown, or a
  `/events/` path. Other hosts are never touched. Measured 2026-10-16 over
  14 days of stored rows (3,230): 10 hits, all TechCrunch Disrupt or Founder
  Summit sales on `techcrunch-ai` (7 published, 2 merged, 1 rejected), 0 false positives; "Tesla Registers 43 Cybercabs" and
  "One Way Tickets to Saudi Arabia" stay in. Speaker, agenda, lineup and
  recap posts (#852) still pass to the scorer: some announce a lab's news.
- **Feed share cap.** The flood gate only bounds new rows, and a source
  that omits `maxItems` can still dominate the served feed. `marketbrief`
  is already capped at 6 by the flood gate. `getFeed`
  (`src/lib/feed-queries.ts`, `capSourceShare`) therefore also keeps each
  source family's top-`rank_score` rows so none exceeds 25% of the served
  feed (skipped below 4 distinct families; family as in the top-list cap
  below, so the mirrored aggregators share one 25%). It runs at read time, so historic
  rows are covered.
- **Top-list family cap.** The short ranked lists — homepage top stories
  (`PUBLIC_STORY_LIMIT`) and the trending pick — go
  through `pickDiverse` (`worker/source-diversity.ts`): at most
  `ceil(0.3 × list size)` rows per source _family_ (8 → 3, 16 → 5). The
  TL;DR's 16 use the same cap through `selectEdition`, which lets one
  importance-8+ story per family past it (at most 6 of 16; see "10.
  TL;DR"). A
  family is `SourceSpec.family` in the catalog, else the source id;
  `huggingnews` and `marketbrief` share `aggregator` because they publish
  the same stories under the same slugs (they held 47 of the 24h top 50 on
  2026-10-01). Each list reads a wider ranked pool (homepage 120 rows,
  TL;DR the whole 24h window up to 300) so the cap has other stories to
  take; if the pool still runs short, the best skipped rows fill the tail
  rather than shrinking the list. Trending counts families across the
  local day (today's sent posts seed the count, 1 per family while
  another family qualifies); when only one family qualifies it still
  posts.
- **Public digest `stories` (`getPublicDigest`).** `GET /api/public`
  returns the top `PUBLIC_STORY_LIMIT` (8) stories plus every published
  item cited by a returned TL;DR bullet in either language (up to 16
  bullets x 8 `item_ids`), deduped and loaded by id (no 48h window),
  capped at `PUBLIC_STORY_MAX` (30) in total. Consumers can always resolve
  a bullet's `item_ids` in `stories`; ids past the cap or unpublished stay
  unresolved. The 50 KB body cap still trims tail stories. The homepage SSR
  payload is separate and unchanged.
- **Host pacing.** A row may set `minRequestIntervalMs` to serialise
  same-host fetches; the first request to a host is never delayed.
- **Explicit source language.** A row with `sourceLang: "vi"` puts its
  items on the VI→EN translation-QA path below. It is declared metadata,
  never inferred from diacritics.
- A source that returns a non-2xx, or a 200 that is really an HTML page,
  throws a typed `SourceFetchError` so the run records `fetch_failed` /
  `parse_failed` / `blocked` rather than reporting a quiet feed. `blocked`
  (`worker/sources/block.ts`) is the host refusing the Worker: HTTP 401, 403,
  429 or 451, a `cf-mitigated` header, or an HTML answer that reads as a
  challenge page ("Just a moment", captcha). The message ends
  `(blocked: <why>)`, which is how the reason survives the Workflow's
  structured clone. The GitHub releases 403 (the unauthenticated rate limit
  behind the `fetch-release-*` failures) is a `blocked`.
- A feed where no item has a date used to lose every item: an undated item is
  dropped because its age is unknown. `developers.googleblog.com/rss/` is
  one (20 items, no date tag), and `google-dev` fetched nothing for 646 runs
  (13 days) while `failedRuns` stayed 0. Such a feed now keeps its first 3
  items (newest first) stamped with the fetch time (`inSinceWindow`); dedupe
  drops what an earlier run stored. In a feed with some dated items an
  undated one is still dropped.

### 1b. Per-source health + staleness

Every source row gets a record in
`workflow_runs.stats.sourceHealth`: `fetched` / `scored` / `accepted` /
`rejected` / `merged`, a structured skip reason (`fetch_failed`, `blocked`,
`parse_failed`, `empty`, `all_rejected_below_relevance`, `disabled` — a
closed enum, never free text or a URL), and a count of consecutive
zero-item runs. The streak is **carried forward** from the previous run's
stats (one single-row read) rather than recomputed from run history, so
surfacing staleness on the read path costs nothing. A source at or over
its threshold is flagged stale in `/api/system/sources` and the `/data`
Algo tab: **336 consecutive runs** (7 days at the 30-minute cadence). That
number is measured, not round — 14 of the 21 registry feeds returned
nothing inside the 26h window when they were verified live, including
pre-existing ones that publish weekly, so the "e.g. 48 runs" in #230 would
have flagged healthy sources most of the weekend. A row may override it
with `staleAfterRuns` when a source's real cadence demands it; arXiv is
the known case (no weekend submissions, ~108 silent runs at 30 minutes) and is not in
the registry yet — see `ARXIV_NOT_ADDED_REASON` in
`worker/sources/catalog.ts`. A disabled source is reported `disabled`,
never `stale` — off is a decision, not a fault. This is observability
only: it changes no ranking, no prompt, and no LLM budget.

A second, shorter alarm covers broken fetches. `sourceHealth.failedRuns`
counts consecutive runs whose skip reason is `fetch_failed` or `blocked` (carried forward
like `emptyRuns`, reset by any other outcome). At **48 consecutive runs** (one
day; `FETCH_FAILED_ALERT_RUNS` in `worker/sources/catalog.ts`) the source is
listed in `failing` beside `stale` in `/api/system/sources`, flagged `failing`
in the `/data` sources table, and called out first in the Algo tab. The
336-run empty threshold missed this: a failed fetch is also an empty run, but
five sources sat at `fetch_failed` for 135 to 517 runs, so `xai` and
`arstechnica-ai` were flagged only after 336 runs and `reddit-*` never. A
quiet feed never sets `failedRuns`. Disabled and `push`
rows are exempt. Runs written before the field existed count from 0, so the
alarm arms about a day after the deploy.

### 2. Dedupe

Item id = `sha256(url)`; ids already in `items` are dropped. `publishedAt`
is normalized to epoch seconds and clamped to now (`toCandidates`): a feed
date in the future (no zone, wrong offset) would otherwise rank as brand new,
with the breaking boost, and stay in every 24h window for longer.

Exception: an official post already stored as a `merged` row (e.g. HN
linked it first, so the feed's copy has the same id) is re-run as a new
row when a fetch sees it again, it clears relevance, and it is a rewrite
match for its non-official canonical (see 5). It then takes the story over.

One run carries at most `MAX_NEW_ROWS_PER_RUN` (40) rows, so `write-d1`
stays under `WRITE_D1_MAX_STATEMENTS` (800) in its single batch. Pending
`status = 'new'` rows (submissions) keep their place. Fetched rows are taken
one source at a time, newest first, so one flooded source cannot starve the
rest. The run line reports the deferred count. The rest of a backlog
is still missing from `items`, so later runs pick it up while it is inside
the 26h fetch window.

### 3. Enrich

Missing summary/thumbnail filled from the article page
(`og:description` / `og:image` / Twitter / JSON-LD / supported video
poster fields), capped and failure-proof (`worker/enrich.ts`). The ordered,
bounded `media_manifest` is stored alongside the legacy `image_url`; video
posters stay nested on the video asset and are never emitted as extra image
candidates. HTML entities in media URLs (including double-escaped `&amp;`
in query strings) are decoded before storage, so thumbs are real article
images rather than a broken-src fallback.

- **The trigger is a missing picture, not missing media.** A new item is
  fetched when its summary is empty or cut off, or when it has no thumbnail
  (`primaryThumbnailUrl`): no image asset, and no poster on the first-ranked
  video. Posterless videos alone (the-decoder's
  feed gives `.mp4` files and no image) still fetch the page, whose
  `og:image` and video posters give the picture (#805).
- **arXiv has no og:image.** When an item is an `arxiv.org/abs/<id>` page
  and the merged manifest still has no image, enrich fetches
  `arxiv.org/html/<id>` (same safe fetch, timeout, and a 2 MB read cap)
  and takes the first `<img>` whose `src` starts with `<id>v<n>/`, resolved
  against the final URL. Figures drawn as SVG are `<object>` tags and never
  count (the thumb route refuses SVG), so the first raster figure can sit deep
  in the page: 2509.24372's is at byte 428,986. A paper with no HTML version,
  or with only SVG figures, stays imageless.

- **Media identity is the URL, not the content.** Duplicates are found by
  `mediaIdentityKey` and collapse to one asset, in one manifest, across
  sources, and when a cluster merges (`buildMediaManifest` over every
  member's assets). Rules: http and
  https of a host are one identity; tracking query keys (`utm_*`, `fbclid`,
  `ref`, ...) and CDN resize keys (`w`, `h`, `q`, `fit`, `auto`, ...) are
  ignored; image extension and size suffixes are ignored (WordPress
  `-1024x576` and `-scaled`, `.large`, `-resize-640`); a Jetpack Photon URL
  (`i0.wp.com/<host>/<path>`) equals its origin file; an image equal to a
  video's poster is dropped (the video shows it); a marketbrief or
  huggingnews `/story-media/<tweetId>/<key>` mirror whose last segment is a
  15-character tweet media key equals `pbs.twimg.com/media/<key>` (the mirror
  names the file by that key). Signed-CDN query keys and
  any other query stay part of the identity, so distinct files stay distinct.
  The story dialog applies the same keys to stored manifests, so no asset
  renders twice. No media is downloaded or hashed: apart from the tweet
  mirror rule, two different URLs that serve the same bytes (a mirror, a
  renamed copy) stay two assets.
- **Avatars are not story images.** `isGenericImageUrl` rejects a
  filename that is a logo/icon/avatar/placeholder, any `avatar`, `avatars`,
  or `profile_images` directory before the filename, and `pbs.twimg.com`
  `/profile_images/` and `/profile_banners/` paths. `pbs.twimg.com/media/…`
  tweet photos stay.
- **Every candidate is rated, and only relevant media stays**
  (`worker/media-rating.ts`). `buildMediaManifest` gives each image and
  video a relevance score from 0 to 1 out of its URL and the story's page
  URL. It drops a candidate under `MEDIA_RELEVANCE_THRESHOLD` (0.5) and
  orders the rest by score, then by the collected order. A clean candidate
  scores 0.8; rules only take away, so two clean candidates keep their
  order. Nothing is fetched and no model is called, so the same rule runs at
  ingest and on every read: stored rows are filtered when they are served
  (feed, story page, `/api/public`, the iPhone app, share cards, email,
  Telegram), with no migration and no D1 write. A story whose candidates all
  fail has no media; nothing is made up in their place.
  - Score 0: a tracker or ad host, Gravatar, a file under a `logo`,
    `logos`, `icons` or `favicon` directory, an image named after its own
    site (`google-1000x1000.png` on `blog.google`, `TheGuardian_AMP.png` on
    a Guardian story), a name with no word of its own (`Home_1200x630`,
    `default`, `monogram`) outside a post's directory.
  - A stated size takes away: shorter side under 200 px, 0.35 (the 96 px
    author box, a `?w=150` byline); 200 to 399 px, 0.1. A square box under
    300 px, or under 400 px with a person word, takes 0.25 more. A person
    word in the file name (`headshot`, `portrait`, `author`, `byline`) takes
    0.15 and an `.svg` 0.2; neither drops a picture alone. An unknown size is
    never a reason.
  - A video stays when its URL is a video file (`.mp4`, `.webm`, `.m3u8`,
    ...), a known player host (YouTube, Vimeo, Vox Volume, Mux, Cloudflare
    Stream, X) or a publisher's `/video/` or `/embed/` page. A "video" that
    is a `.json`, `.md`, `.txt` or `.pdf` file, a recommended-clips player
    (`ex.co`, Connatix, Primis, ...) or any other shape is dropped. A video
    whose poster fails the image rule keeps the video and loses the poster.
  - JSON-LD under `author`, `creator`, `editor`, `contributor`,
    `publisher`, `sponsor` or `logo` is no longer collected.
  - Why no model: a text model sees the same URL the rules see, and a vision
    model would cost a call for each of about 3,500 pictured stories a month
    to fix what the rules already catch. Measured on 5,010 published stories
    (2026-10-15 to 12-11, `scripts/media-rating-eval.ts`): images 5,987 to
    5,659, videos 213 to 204, pictured stories 4,487 to 4,462. Of the 260
    candidates the rating dropped, 255 were author pictures, logos, site
    defaults and non-video files, checked by hand; the 5 wrong ones were
    real pictures served at 150 px or smaller. 82 more left as fallback
    cards or duplicates (next rule). Of 150 kept assets drawn at random, one
    was a publisher's generic header.
  - Not caught: a site default with a name of its own (Mistral's
    `cover-mistral-sovereign` led 7 stories) and an author picture with no
    size in its URL. Both need a count across stories, which a pure rule
    cannot see.
- **Images are ranked in three tiers, and a manifest keeps only the best
  tier it has** (`withoutFallbackImages`). Tier 0 is real media. Tier 1 is
  an imgur upload (`isImageHostUpload`). Tier 2 is a generated share card,
  an image whose path is an OG generator (`/og/…`, `/api/og`,
  `og-image`/`og-card` file names, see `isGeneratedOgCard`). Since 2026-12-11 that
  tier also holds a Next.js `opengraph-image`, GitHub's drawn repo card
  (`opengraph.githubassets.com`), Hugging Face's `social-thumbnails` card,
  Substack's `post_preview` card and a site's own share card (`og.png`,
  `social-card.jpg`, `<site>-og.png`, see `isSiteShareCard`). They show a
  title or a brand, so they stay only when the story has no picture. So a real image
  drops both, and an imgur capture drops the card: it still shows the story,
  while the card only shows the headline. A video is never dropped. It
  ranks by its poster's tier, so a video whose poster is a share card sorts
  after an imgur image. A video without a poster gives no picture, so it
  does not count, and the best fallback image stays after it. When the best
  tier is the card tier, only the first (highest-ranked) card stays, since
  aggregator cards for one story are near-identical. MarketBrief and
  HuggingNews story cards (`marketbrief.now/og/…`, `huggingnews.com/og/…`)
  are not even a fallback: `isGenericImageUrl` drops them, so those stories
  take the upstream tweet image from the feed, else the source tweet's
  `og:image` (`findItemMedia`), else no image. The rule
  applies to merged cluster manifests too. Techmeme and HN posts link imgur
  screen captures that carry the capturing desktop's window bars and
  tooltips. A `Screenshot-…` file name is not a signal: publishers
  (TechCrunch, The Verge) use it for clean editorial images. The story
  dialog applies the same rule to stored manifests at render time.
- **The story's own page is not story media.** Every build that can see
  the article URL takes it: `buildMediaManifest(…, { articleUrls })`,
  `parseMediaManifest(raw, imageUrl, url)` and
  `primaryThumbnailUrl(…, url)`. That covers the RSS parse, `parseOgTags`
  (the fetched page), enrich (the item URL and its source-kind URL), the
  cluster merge, the D1 write and every read path. The page leaves before
  ranking, matched by `mediaIdentityKey`, so `?w=600` and `http://` variants
  go too. A video whose poster is the page keeps the video and loses the
  poster. Removing the page after the tier rule ran would drop an imgur
  image or a share card for an asset that is then removed as well.
- **A video poster is only URL-checked here.** At collection time the
  poster URL passes the same URL policy as any image and nothing is
  fetched. Its bytes are checked later, at Telegram send time (see Notify).
- **Feed thumbs are served resized, from the story's own media.** A 48 px
  TL;DR thumb loads `/api/thumb/<item id>?u=<image url>`
  (`src/routes/api/thumb.$id.ts`). It takes only a full 64-hex item id and
  refuses a `u` that published item does not carry (`image_url` or a
  manifest image asset). That ownership read runs on every request before
  the edge cache, so once a story drops an image the Worker answers 404 for
  it. The 404 alone does not hide the image: `StoryThumb` falls back to the
  publisher URL on any load error, 404 included. The image goes when the
  page stops carrying it, which takes up to about 2 hours for edge-cached
  HTML (`EDGE_CACHE_FRESH_MAX_S` plus `EDGE_CACHE_STALE_S`) and a reload
  for an open tab. A browser that already loaded the thumb can keep it up
  to a day (`max-age=86400`) and show it once more within the next day
  while it revalidates (`stale-while-revalidate`); `s-maxage` lets a shared
  proxy outside Cloudflare keep it up to 7 days. That header only reaches
  the browser because `/api/thumb/<id>` is on the public API allowlist in
  `src/lib/route-indexability.ts`; the Worker stamps `private, no-store`
  on every other `/api/*` path except `/api/subscribe/preview` with a
  query, where `applyQueryPolicy` decides, so a new public API route must be
  listed there or its own Cache-Control is lost (issue #891). Any response
  that carries `Set-Cookie`, such as a Clerk token refresh, goes out
  `private, no-store` whatever its route (issue #898). The edge copy is keyed
  on item id, canonical `u` and `THUMB_RENDER_VERSION` only, so extra query
  parameters cannot force a new publisher fetch. The source fetch is capped
  at 8 MB and 5 s including the body, and is resized through the Images
  binding to a 144 px square WebP. TL;DR bullets take their image only from
  published items (`IMAGES_SQL`), the same rule the route applies. The
  2026-10-16 homepage carried a 1.1 MB publisher hero for one such box;
  the six thumbs went from 2.08 MB to 25 KB. A miss (binding
  absent, publisher down, non-image) 302s to the publisher URL, and the
  client steps to that URL on a hard error, so the thumb never disappears.
  The 302 is stored under the same edge key for 5 minutes (`max-age=300`),
  so a source that always fails (about 10 of 95 on 2026-10-16: FT 400,
  axios, geekwire and marktechpost 403) costs one publisher fetch per edge
  location per 5 minutes, not a fetch of up to 5 s on every request.
  The lightbox and the story-page gallery still use the manifest URLs as
  written; only the feed-size copy is derived.

### 4. Score (decision router, then Jev, then LLM)

Batches of 5.

- `ANYROUTER_DECISION_MODEL` is an optional System One router (such as
  `anyrouter/decision`) tried on each item before Jev, with the same
  questions and a 15s cap. An answer is used only if the response's served
  `model` is Jev (`jev-*`) on a TypeSafe provider
  (`anyrouter_metadata.upstream.provider`). Anything else is a miss that
  costs a second call to Jev, because only Jev's levels are calibrated.
  `llm_calls` records the served model in `route` and `provider`. Empty
  var → score starts at Jev. Production leaves it empty (#854). Over the
  7 days to 2026-10-16, `anyrouter/decision` made 1734 score calls. It
  served Jev on 66 of them and failed on 188. The other 1480 answers came
  from `experiential-byok` `jev-latest` (763, same input-token counts as
  Jev on every run) and, since 2026-10-13, `hal-x` `THX-01` (717, 1.25×
  Jev's input tokens, so a different model). All 1480 were rejected and
  re-asked of Jev. The router failed in the same runs as Jev (177 router
  and 174 Jev failures in 25 runs), so it never covered for Jev. Turn it
  back on only after the bench (`decision` step with
  `--models anyrouter/decision`) shows it serving Jev.
- TypeSafe Jev (`typesafe/jev`) judges the items the router missed:
  relevance is P(AI/tech), importance is the probability-weighted level on
  a 1–10 scale anchored by the shared bands in `worker/importance-rubric.ts`
  (the chat rubric uses the same bands), quality is a 0–9 score level,
  category is one choice from the fixed 10-value enum (legal stories use
  Regulation), plus one entity tag and one theme tag from fixed 10-value
  enums (`none` is dropped).
- Neither System One hop emits a free-form tag list.
- Categories: chat picks one of 14 — ten core (Models, Regulation,
  Products, Agents, Research, Industry, Infra, Releases, Chips, Funding)
  and four builder categories for AI and data engineers (Tools,
  Frameworks, Data, Open Source). One-line definitions and the tie-break
  rule live in `CATEGORY_DEFINITIONS` and `CATEGORY_RULE`
  (`worker/llm/categories.ts`) and feed both scorers: a model of any license is
  Models; anything for developers is Tools; a library or SDK is
  Frameworks; Products is end-user apps; Open Source is an open code
  release where openness is the news; Releases is the last resort.
- TypeSafe rejects more than ten options per question, so Jev asks two
  choice questions: `category` (the ten core) and `builder` (none + the
  four builder categories). A non-none builder answer overrides the core
  pick and adds its theme tag (devtools, framework, data-engineering,
  open-source). Old rows keep their category; no backfill.
- Any item both hops miss (no key, non-2xx, timeout, non-Jev upstream, or
  incomplete answers) falls through to the chat rubric on the same fields,
  which still writes 3–6 free-form `tags`.
- Do not put `typesafe/jev` or `anyrouter/decision` on `ANYROUTER_MODEL`:
  chat completions reject Jev and route the decision router to an entity
  extractor.
- **Hide rule:** `relevance < 0.4` → status `rejected` (never shown).
  A row written unscored (its `score-N` batch failed, so it was stored at
  relevance 0.5) gets the same rule when `backfill-score` scores it later:
  a published row under 0.4 becomes `rejected`.
  `backfill-score` and the admin reprocess share one rescore
  (`worker/rescore.ts`): both apply this rule. Ingest already counted a
  row's stored tags and title entities in `topic_daily`, so a rescore counts
  only the canonical tags it adds, once per story, on the row's ingest
  (`fetched_at`) day, and never counts titles again.
- **Drex Max v2 shadow eval (2026-12-14, not switched).** `nace-ai/drex-max-v2`
  (Nace AI's multimodal decision model, $0.04 per 1M input tokens, platform
  route) takes the same `jevScoreQuestions` through `callSystemOne` with the
  model id changed; `POST /api/v1/decisions` and `/systemone` are one handler.
  `scripts/drex-eval.ts` (`fetch`, `run`, `report`) replays it read-only over
  production D1; `scripts/kind-eval.ts --model` reruns the #919 held-out set.
  Calls are capped per account and minute (5 on Go from a donated key, shared
  by every key of the account, so the runs paced themselves at 4 a minute).
  The numbers, same stories, last 7 days unless noted:
  - **Relevance gate.** With the production wording Drex hides 5 of the 38
    stories the hide rule rejected (Jev 38 of 38 by definition), because it
    reads market and politics stories as tech news; it hides 0 of 91 random
    published ones. Of 6 hand-checked disagreements the stored decision was
    right 4 times, both defensible 2, Drex never. A second wording with true/false criteria hides 24 of 38
    rejects and 1 of 60 random published ones, and on a hand-check of 14 of the
    disagreements Drex was right 8 times, the stored decision 5, both 1. Not as
    good as Jev, not switched.
  - **Importance and quality.** Importance Spearman 0.86 against the stored
    Jev scores (n 161); quality 0.59. On the 50 hand-banded stories of
    `fixtures/importance-eval.json`, Drex puts 38 in band and Jev run the same
    day 38 (Jev's September scores: 30). #918: of 231 published HN and Lobsters
    stories in 14 days, 138 (59.7%) are stored at quality 0; Drex scores 2.1% of
    a sample of those and 0% of the rest at 0 (1.3% weighted), and 42.6% of the
    stored zeros reach 4 or more. Ranking multiplies by quality, so this moves
    about 60% of reader-sourced stories and needs `rank-replay` first.
  - **Kind (#919), 219 held-out stories.** Drama at P >= 0.5: precision 95.6%
    (Wilson low 87.8, reweighted 88.5), recall 80.2%. At argmax the reweighted
    precision is 83.6%, under the 85% bar. Breaking: argmax reweighted
    precision 62.7%; at P >= 0.6 it is 92.9% with Wilson low 68.5 and recall
    44.8%, so it misses the bar. Adding `kind` moved importance by 0.09 on
    average and no category (15 of 15), inside the preregistered limits.
  - **Same event.** One `noul` question per pair: AUC 0.91 on 60 pairs from
    production, 0.97 on the 46 cluster-gold pairs. Of 14 disagreements with
    the stored merge decision Drex was right 9 times (it undid two wrong merges
    and found seven pairs the clusterer kept apart, one a gold-set negative), the stored decision once.
    It needs a candidate pair per call, so it is a gate, not a replacement for
    the batched cluster call.
  - **Latency and cost.** Drex 1.4 s p50, 3.2 s p95 from the local machine
    (Jev run the same day: 1.4 s). Input tokens per story: Drex 1,480, Jev
    1,974 (1,578 in production). At list that is $0.059 against $0.066 per 1,000
    stories, a wash; the chat fallback costs $0.019 per 1,000 but takes 10 s a
    batch. The cluster call costs about $0.066 per 1,000 stories; a pair gate
    at 267 tokens a pair is $0.011 per 1,000 pairs.
  - **Facets.** Stored `item_tags` scorer rows are too few in the window to
    compare modality or audience; category agrees with the stored value on
    77% of 161 stories. Of 5 hand-checked disagreements Drex was right once,
    the stored value twice, both twice.

  Nothing is on a chain. A switch needs the relevance gate answered (keep Jev
  for it, or accept the leak), a `rank-replay` of the new quality and
  importance, and `servedBy` in `scoreOneWithSystemOne` to accept the pinned
  model (it only accepts Jev today). The hand-checks are in
  `scripts/fixtures/drex-eval/handcheck.json`; they are one reviewer's calls on
  disagreements only.
- **Optional JEV review panel** (`worker/jev-panel/`), off unless
  `JEV_PANEL_ENABLED` is truthy. When on, two judges from different vendor
  families (`JEV_PANEL_RELEVANCE_MODEL`, `JEV_PANEL_SOURCE_QUALITY_MODEL`)
  review each scored row with an explicit quorum (`JEV_PANEL_QUORUM`,
  default 2) and at most one debate round. The panel can only lower
  relevance: `support` → `min(primary, panel mean)`, `oppose` → `0`,
  no decision → primary (or `0` with `JEV_PANEL_FAIL_MODE=closed`). Same
  model or same family for both roles is refused before any call; a bad
  config always keeps the primary score. Results are memoized per run id +
  item id, so a replayed step does not re-vote. An optional third judge
  (`JEV_PANEL_SAFETY_MODEL`) joins when set. Each non-replayed run writes
  an audit row to `jev_panel_verdicts` (admin `GET /api/admin/jev-verdicts`,
  human override at `POST /api/admin/jev-verdicts/<id>/override`, also in
  the admin panel). An `overturn` restores the pre-panel `llm_relevance`
  if the item still holds the panel's value. Judges run concurrently
  under the item budget. At most 10 items per scoring step go to the
  panel (`JEV_PANEL_MAX_ITEMS_PER_STEP`), in input order; the rest keep
  the primary score. Details: `worker/jev-panel/README.md`.
- Tags are then canonicalized (`normalizeTopics`) and captured into
  `topic_daily` each ingest (every 30 min). One mapping call asks about at
  most 100 unseen tags (`MAX_UNSEEN_TOPICS_IN_PROMPT`); tags past that
  become their own canonical, the same as after a failed call. The score
  prompt's canonical themes also name security, healthcare, jobs, education, science, energy, data-center, export-controls, image-generation, video-generation, music, journalism, marketing and advertising.
- **Fallback tags (#770).** Jev answers `none` for both entity and theme on
  about 9% of stories (Airbnb, Samsung, Vietnamese public-sector news),
  which used to publish with `tags = []` and drop out of `?tag=` pages and
  trending chips. `normalizeTopics` gives a story with no scorer tags
  `fallbackTags` (`worker/tag-fallback.ts`), so ingest, `backfill-score`
  and reprocess all apply it. It calls no model. It reads the `topics`
  rows normalize already loads and returns only names that are their own
  canonical, so the mapping call never sees them. The rules, in order:
  - headline names on a fixed entity list (labs, companies, products, a
    few people and countries), matched on capitalised ASCII words with the
    longest name first, so Vietnamese words never match;
  - six explicit aliases (iPhone → `apple`, Starship → `spacex`, AWS →
    `amazon`, …). `topics` alias rows are not used, because some are
    wrong for a headline (`autonomous-vehicles` → `waymo`);
  - English and Vietnamese theme keywords (`chips`, `robotics`,
    `data-center`, `smartphone`, `vietnam`, `innovation`, …);
  - `research` for arXiv and HF papers.

  At most 3 tags, entities first, because the card topic is `tags[0]`.
  A story it names nothing for stays `[]`. Fallback tags count in `topics`
  and reach `topic_daily` through learn-topics like scorer tags. Its
  entities can then become learned keywords and trending chips, as scorer
  entities can. Its themes cannot: each is on `LEARNING_THEME_DENYLIST`
  (`healthcare`, `education`, `smartphone`, `innovation` and `economy`
  were added for it), except `vietnam`, which is a country. When the
  normalize-topics step itself fails, a story keeps the scorer's tags
  (#773), and a story with none gets `fallbackTags` from a fresh read of
  `topics`. It stores `[]` only when that read also fails, or the fallback
  names nothing.
  Measured on production, 2026-10-15:
  - it tags 115 of the 233 untagged published stories;
  - on a random 40 of them, 52 of 55 tags were right, 54 counting a
    company the headline names only as a rival;
  - on 1,438 chat-rubric rows, 88% of its tags were already among the
    row's 3-6 tags.

  Keyword rules for `security`, `energy`, `stock-market` and `research`,
  and generic topic words (`model`, `cloud`, `memory`), were dropped as
  too often wrong.

  Measured again on 2026-10-16, over the week of published stories to
  that date (847 rows; the chat rubric answered 7 score batches that
  week, Jev the rest):
  - 5 of the 186 stories published after the fallback shipped have no
    tags (2.7%), against 37 of 661 before it (5.6%, 5.7% over the same
    sources). Jev still answers none/none for an inferred 14 to 23 of the
    186: 18 carry exactly the fallback's tags, 9 of them a tag outside
    Jev's vocabulary.
  - The untagged rows are essays with no named company ("Men Can't Stop
    Faking How Much They Know About AI"), TechCrunch Disrupt promos, and
    companies `topics` has no canonical for (Yandex, Dyson, Deezer,
    Omron). The fallback only returns existing canonicals, so it cannot
    name a company seen for the first time.
  - `uk` and `ukraine` joined the entity list then. In all 35 published
    headlines naming UK or Ukraine, the country is where the story happens
    or who acts in it. `world-labs` was left out: one of four headlines
    naming it was "Real World Labs", and a wrong tag is worse than none.
- Emerging entity/model names that clear a frequency/growth bar promote
  into `learned_keywords` for title highlight and growth-boosted
  homepage trending chips (`worker/topic-learning.ts`). Nothing retires a
  row: `status` only ever becomes `active`. The denylist is therefore also
  applied when keywords are read (`readableLearnedKeywords`): a row learned
  before its theme was denylisted ("Data Center", "Innovation") stays in D1
  but is not highlighted, and returns if the theme leaves the list.
- Homepage trending prefers versioned model/product names extracted
  from headlines (e.g. GPT-6 Astra, Fable 5.1) over generic themes like
  `llm` / `agent`. Headline extraction (`extractTitleEntities`) uses
  general rules, not only a family list: a capitalised name plus a
  version, mixed-case coined names (LangSmith, ChatGPT), a leading
  `Name:` and a short name after a launch verb. The generic version rule
  is skipped on Vietnamese headlines; business themes (stock sales,
  earnings, industry news) are denylisted.
  Extraction also names builder frameworks and platforms without a
  version (Workers AI, Agents SDK, Llama Stack, Pydantic AI, Mastra, DSPy)
  and the model name inside Workers AI ids (`@cf/<org>/<model>`).
- One topic, one key. `foldTopicText` (`worker/topics.ts`) runs before any
  name is keyed or extracted: NFKC, every dash variant (U+2010 to U+2015,
  U+2212) as `-`, whitespace collapsed. `normalizeTopicName`,
  `trendingKey` and `extractTitleEntities` all use it, so "GPT\u20116.3 Astra"
  counts with "GPT-6.3 Astra". Before it, the key stripped the non-breaking
  hyphen and the two were separate chips.
- A headline name is a run of capitalised words that holds no function word
  or headline verb. A hyphenated word that holds one ("Open-Sources") ends
  the run. A bare version after "under" is a licence ("Under Apache 2.0"),
  and an attribution kicker ("Source:", "Sources:") is not a leading name.
  Learned-keyword rows are shown from their `source_topic`
  (`displayKeywordFromTopic`), deduped by `trendingKey`, so a row stored as
  "Claude-opus-5.5" reads "Claude Opus 5.5" and nothing in D1 is rewritten.
- Chip weight is source-count (capped at 8) so a merged multi-outlet
  story outranks a single-source mention of the same name.
- Chips are ordered: models/products mentioned at least twice, then
  single mentions, then labs only as filler up to 8. A name counts as a
  model/product when a headline produced it or it carries a version;
  a hyphenated LLM tag alone (`daily-active-users`) does not.
- `pnpm --filter @aidr/web bench` (`scripts/quality-bench.ts`) scores
  trending, entity extraction, the keyword prefilter, source diversity
  and importance against frozen hand-labelled gold sets in
  `scripts/fixtures/quality-bench/`; keep a change only if it does not
  lower the composite.

### 4b. Content tags (typed facets)

Every story also carries typed tags in `item_tags` (migration 0106; plan:
`plans/content-tags-2026-12.md`). `items.tags` stays the free label list
above, as the compatibility list, until its readers move.

- One closed vocabulary per facet (`src/lib/tag-facets.ts`): entity (labs,
  companies, model families, products, people; ids are the `items.tags`
  slugs), kind (release, research, funding, policy, benchmark, open-source,
  tutorial, opinion, incident, people), modality (text, image, video, audio,
  code, agents, robotics), topic (the `interests.json` ids), audience
  (builder, researcher, business) and region (12). Aliases fold spellings;
  `normalizeFacetValue` returns null for anything else. English and
  Vietnamese labels are separate and never fall back to each other.
- `deriveFacets` (`worker/tag-facets.ts`) is pure, cheapest source first:
  registry (headline matched against `ENTITY_PATTERNS`; every model-release
  lab maps to a lab entity; a model adds its owner), rule (kind from headline,
  then source, then category; modality, audience, region and topic), then the
  scorer. Jev gets three more choice questions in the same request
  (`content_kind`, `modality`, `audience`); the chat rubric returns the same
  three fields. A Jev answer is kept at its probability when it is 0.5 or
  more, a chat answer at 0.6. A scorer kind is used only when no rule names
  one. No new model call.
- Ingest `write-d1` and rescore write the rows in the same batch as the item
  (`itemTagStatements`): rows the story lost are deleted, unchanged rows are
  not rewritten, so a rerun changes 0 rows. `day` is the UTC ingest day.
  Writers of `items.tags` that do not write `item_tags` yet: the merge into
  an existing canonical, the admin item edit, the tag backfill and unmerge.
  `scripts/content-tags-backfill.ts` (dry run by default; `--apply` is an
  owner step) repairs them and fills old rows.
- Ranking reads only rule kinds (`RANK_KIND_COLUMN`): `FACET_KIND_WEIGHTS`
  opinion 0.9, tutorial 0.95, benchmark 1.05, others 1. Only kinds the
  category cannot see are weighted, so nothing doubles `STORY_KIND_WEIGHTS`.
  Replay (`rank-replay` `base+K4+T3`, 14 days to 2026-12-14): 0 of 10
  top-10 positions changed at the noon edition on every day; breaking reach
  87% to 86%; duplicate slots, staleness and TL;DR overlap unchanged. Not
  shipped: incident 1.1 (`T1`, breaking reach 85%) and entity heat (`T2`,
  duplicate slots 0.62 to 0.65, five-vote reach 0.95 to 0.93). Scorer kinds
  stay out of ranking until `kind-eval` measures them at 85% precision (#919).
- Precision by hand on the last 14 days: entity 35/35, modality 24/25,
  region 20/20, rule kind 34/40. Coverage of 1915 published stories from
  rules and registries alone: entity 59.9%, kind 56.7%, modality 21.3%,
  audience 60.2%, region 16.8%, topic 100%.
- `GET /api/tags?days=7&lang=` returns published-story counts per facet value
  and `trending`: entity and kind values whose last 24 hours beat their 7-day
  daily mean (`tagVelocity`, both sides plus one, at least 3 stories).

### 5. Merge (LLM + title similarity)

One clustering call, plus a
deterministic pass.

- The clustering call compares new items (title, url, source) with the
  last 72h of published titles. It sees at most 100 new items
  (`MAX_NEW_ITEMS_IN_CLUSTER_PROMPT`, input order) and 300 published
  ones; new items past that are left to the title pass below.
- A deterministic title-similarity pass (`isTitleNearDuplicate`) runs
  alongside so same-story URLs the model misses still collapse. It merges
  equal normalized headlines, and headlines with high token overlap
  (3+ shared words at half overlap, or 2+ when the shorter one is 72%
  inside the longer) that also share one evidence token (the gate's
  tokens below). The evidence check can be skipped only when every word of
  a 3+ word headline is in the other ("'AI' is Not a Tool" in "'AI' Is
  Not a Tool by Rich Hickey"). Before #749 overlap on common words alone
  ("Show HN", "AI", "agent", "System One Model") and on Vietnamese
  fragments merged unrelated stories: normalization turned each diacritic
  into a space ("triệu" -> "trie u"); it now folds whole words
  ("trieu").
- The same pass merges two URLs of one publisher article whatever their
  headlines (`articleId`). vnexpress ends each URL in the article's
  numeric id and keeps it when it edits a headline under a new slug, or
  serves the event's live page (`-tong-thuat`): `586b7f43` "Thủ tướng:
  Nhiệm vụ khoa học công nghệ phải trả lời 4 câu hỏi" is `7afadede` "Thủ
  tướng: Phải đo đếm đóng góp của công nghệ vào tăng trưởng" under a new
  headline, and shares too few words for the title rule. Replayed over
  the 3,245 merges of 2026-08-15 to 10-14 the pass now splits 27 the old
  rule allowed (the 11 #749 pairs, 15 more different stories, and one
  pair of different articles on liability for rogue AI agents) and merges
  none it did not. Over 1.14M published pairs within 72h it flags 176 instead of
  185; the 9 dropped pairs are all different stories.
- Cluster gate (`worker/cluster-gate.ts`, #733): an existing id stays in
  a model cluster only when one of the cluster's new items shares
  evidence with it: a headline that names an org the other item is the
  official source of ("Google DeepMind …" against a deepmind post, also
  through an HN link's URL), or the item's title against the story's
  title or its stored translation (`translations.title` in the other
  language, read with the candidates): a near-duplicate (the title pass
  merges those anyway), or a shared evidence token. Tokens (#745): words
  of 3+ letters minus `COMMON_WORDS` (function words, and headline verbs
  and AI nouns such as "agent", "model", "launch", "data"); numbers of
  100+ that are not years; numbers with a unit ("13b", "b300"). In a
  Vietnamese title, diacritics fold per whole syllable ("triệu" ->
  "trieu"), a word with no diacritics that is not
  a Vietnamese syllable ("Google", "Gemini", "robot") counts alone as a
  name, and other syllables count as adjacent pairs ("thiet ke"), minus
  function syllables and common pairs ("mo hinh", "du lieu", "viet
  nam"). Company names stay evidence: dropping them blocked two correct
  #728 merges that share only "OpenAI". When some new items are in the
  story's language only those are judged. The gate then splits the
  model's cluster into the parts evidence holds together: two new items
  stay together when they share evidence, and an existing id joins only
  the new items that back it. Correctly paired twins still fold
  together; a part with no new item is dropped. Until then one backing
  item carried the whole cluster in, and new-only clusters were never
  judged: from 2026-10-15 to 10-19 gemma merged "Anthropic cushions its
  upcoming IPO…" into the Disney/Character.AI story beside a Character.AI
  twin, a GPT-6-Astra benchmark into the Bank of America/Mythos story, the
  Iambic IPO twins into the Harvey twins, and an Amazon Bee story into a
  Cloudflare post. Replayed over the 1,035 merges of 2026-10-10 to 10-21
  the split cuts 11 items, all different stories, and no correct merge
  (`detached` in the gate's result, logged per run). The Laguna era attached paired
  huggingnews/marketbrief twins to unrelated published stories. On the
  #728 hand labels (`scripts/cluster-gate-eval.ts`) the gate blocks 70 of
  86 wrong pairs (46 of 56 wrong canonicals fully) and 0 of 17 correct
  low-overlap pairs. Of the 136 links only the model made into existing
  stories from 2026-09-30 to 10-14 (431 links in all; the title and
  official passes made the rest) it blocks 27: 25 clearly different
  stories, 1 labelled unclear (`af4c8dc5`) and 1 judged different on
  review (`a7af6f12`, US and UK regulators vs the AI Safety Institute).
  Two random published titles pass 3.9% of the time in English (9.1%
  before #745), 2.9% in Vietnamese (28.1%) and 2.3-2.9% across languages
  (every pair before); on the half of titles the word lists were not
  drawn from, 4.8% (10.0%), 4.1% (21.5%, 38 Vietnamese titles) and
  2.9-3.4%. Misses are same-company stories that
  share the company name. Each rejection logs `cluster gate: <model>
  linked …` and counts in `stats.clusterGate` (per served model: links
  proposed, links rejected).
- The prompt names new items by index and existing rows by an alias in the
  order sent: `E`, the position padded to 3 digits and a Damm check digit
  (row 17 is `E0174`; `worker/cluster-alias.ts`). The parser maps each alias
  back to its row id with an exact lookup. Anything that is not exactly a
  sent alias is dropped, so a mistyped reference reads as no duplicate.
  With full 64-hex ids the model lost 22 of 66 links to existing stories
  (22 runs on `google/gemma-latest`, 2026-10-16). Every one-digit slip and
  every swap of two adjacent digits (`E0714` for `E0174`) spells no sent
  alias, and the fixed width means a dropped or added digit does not
  either (unpadded, `E174` minus its last digit was row 1's `E17`). Each
  is dropped and counted in `existingNearMiss`, never linked (#817).
  Residual risk: a model that names the wrong row with a valid alias. That
  is a wrong link only the cluster gate stops, and only when the two
  stories share no evidence.
  A cluster naming more than `MAX_EXISTING_PER_CLUSTER` (10) existing rows is
  dropped whole in the parser (#963). On 2026-11-30 and 12-01 gemma-latest
  answered one new item with 157 to 249 aliases in six runs, echoing the
  sent list; the gate rejected 92 to 100% of those links, and they alone put
  the model at 97% (155 of 159 in 24h) on `cluster-unrelated`. Any other run
  named 39 rows or fewer across all its clusters. The links the gate passed
  (one shared word each) would have merged unrelated stories, so the cluster
  is not sent to the gate, and `existingAnswered` above `existingKept` in
  `stats.clusterRefs` shows it.
  `stats.clusterRefs` counts, per served model, the `new` and `existing`
  entries answered and kept, the `existing` entries that were not
  strings, those shaped like an alias once trimmed and uppercased but not
  sent as written (`existingNearMiss`: `e0013`, `E30014`, a digit
  slip; before the aliases, ids within 2 edits or an 8+ character prefix of a sent id), and the
  clusters the drops left with fewer than 2 members. Numbers only: no
  model text is stored (#752). `agent audit` prints it per run.
- The prompt merges different outlets' first-day coverage of one
  announcement whatever the headline angle, and keeps later developments
  (market reaction, failed demo, wider rollout, a later benchmark)
  separate, with real Gemini 4 examples. Feed titles are fenced as
  untrusted data.
- A third, deterministic pass merges an official post with aggregator
  rewrites of it (`clusterOfficialRewrites`). A source is official when
  its catalog row lists `official` orgs (vendor newsrooms such as
  `cloudflare-blog`, `openai`, `deepmind`), or when an item's URL host is
  such a source's homepage or feed host (an HN link to the post, a
  reader's submission). It merges a pair only when:
  - the other item is from the aggregator family and was published
    within 36h;
  - its headline uses a launch verb and names one of the official orgs
    plus the product the official headline leads with
    ("Introducing Clef: …" → "clef");
  - neither headline carries a follow-up word (stocks, rollout, capacity,
    review, benchmark, analysis, lawsuit, outage, leak, halt, cancel,
    recap).
- Canonical: an official existing item stays canonical. Otherwise an
  official new item that passes relevance and is a rewrite match (rule
  above) for the would-be canonical takes over the cluster. Otherwise the
  existing item wins, else the highest-ranked new item that passes
  relevance; a cluster with none of those merges nothing. A takeover demotes the old
  canonical (`MergePlan.demoted`): it and everything merged into it point
  at the official item, its sources, topics and reader engagement fold in,
  and sent notifications move to the new id so nothing is posted twice. A
  merged id's permalink resolves to its canonical (`getStory`).
- Losers get status `merged` + `duplicate_of`. Their sources fold into
  the canonical, deduped by URL without tracking parameters, never
  repeating the canonical's own URL, official links first. Only reader
  engagement (see 7) folds into its points/comments (`worker/dedupe.ts`).

### 5b. Semantic matching (embeddings, off)

`worker/semantic/`, tables of migration 0118. Every part has its own var in
`wrangler.toml` and all are `"off"`: no embedding is computed, nothing is
queried and the pipeline is unchanged.

- **Model.** `@cf/google/embeddinggemma-2` on Workers AI (binding `AI`): 768
  dimensions, multilingual, 8,192 tokens of context, 154 neurons per million
  input tokens (pricing page, 2026-12-22). `embeddinggemma-300m` is
  deprecated since 2026-11-20 and has no listed price. A story is embedded as
  `title: … | text: …`, a search as `task: search result | query: …`.
- **Caps** (`usage.ts`, `semantic_usage`, per UTC day). A text is cut to 1,000
  bytes, so it costs at most about 1,000 tokens. `SEMANTIC_DAILY_TEXTS`
  (3,000) is then at most 3M tokens, 462 of the 10,000 free neurons a day.
  The code never allows more than 20,000 texts (3,080 neurons), whatever the
  var says. The allowance is per account, so other Workers AI use shares it.
  `SEMANTIC_DAILY_QUERIES` (1,500, at most 1,600): Vectorize counts (stored +
  queried) x 768 a month, so 13,000 stored and 46,500 queries are 45.7M of the
  50M included. A unit is taken before the call and never handed back.
- **Index** (`index-stories.ts`, step `semantic-index`, `SEMANTIC_INDEX`).
  Each run embeds up to 100 published stories missing from Vectorize
  (`STORY_VECTORS`, index `aidr-stories`), newest first, so the same step
  backfills. Stories older than 72h may use only half of the day's texts. It
  first deletes vectors of stories that left the window or are no longer
  published. The window is `SEMANTIC_RETENTION_DAYS` (60) and never more than
  13,000 stories, 9.98M of the 10M stored dimensions included. At about 120
  stories a day, 60 days is about 7,300 vectors. `story_vectors` records what
  is stored. Run it alone with `steps: ["semantic-index"]`.
- **Duplicates** (`dedupe.ts`, inside `merge-similar`, `SEMANTIC_DEDUPE`). New
  items are compared with each other in memory, because Vectorize shows a new
  vector only after a delay, and with the last 72h through Vectorize. A recent
  story not indexed yet, or indexed under 5 minutes ago, is embedded in the
  same call and compared in memory (at most 60). The step line is
  `semantic-dedupe`.
  - At or above `SEMANTIC_DUPLICATE_MIN` a pair is a duplicate, unless a guard
    holds it back: the two share no evidence (`backsExisting`, the #733 gate),
    their headlines carry different numbers ("v0.2.1", "v0.2.2"), or only one
    has a follow-up word (`isLaterDevelopment`). A held pair goes to the model.
  - Below `SEMANTIC_DIFFERENT_MAX` against everything, an item is its own
    story. Between the two, the model decides. Items joined by any pair above
    the lower threshold go to the model together.
  - `shadow` changes nothing and stores the closest pairs, and every merged
    pair, in `semantic_pairs` for 30 days. `on` sends only the unsettled items
    to the cluster model, with no call when none is left, and adds the
    duplicates to the clusters through `gateLlmClusters` and `buildMergePlan`.
    The title and official passes still see every item.
  - A full page of ten stories that are all close also sends the item to the
    model, since an eleventh could be held back by a guard.
  - Any gap (a cap, a missing binding, a failed call, more than 60 recent
    stories not indexed) drops the whole plan for that run: the model judges
    every item, as today.
  - **The thresholds are not calibrated.** 0.92 and 0.6 are guesses. Run
    `shadow` for about two weeks, then
    `pnpm --filter @aidr/web exec tsx scripts/review/semantic.ts` (read-only):
    merge rate per score band, pairs `on` would newly merge, and merges it
    would lose. Read those pairs before turning it `on`.
- **Related** (`worker/related/similar.ts`): see 10g.
- **Search** (`search.ts`, `SEMANTIC_SEARCH`). `/api/feed?q=`, the page search
  and MCP `search_news` add stories close in meaning to the LIKE matches,
  under the same window and category, sorted by day as before. Result ids are
  kept 6 hours under a hash of the words (`semantic_searches`). A new search
  passes the per-IP limiter (`SEARCH_LIMITER`, 10 a minute), then
  `SEMANTIC_DAILY_SEARCHES` (500) and the two caps above. A refusal, an error
  or 1.5 s without an answer gives the LIKE matches only.
- **Retention.** `pruneSemantic` runs at the start of every ingest, also while
  the vars are off: caps 90 days, pairs 30 days, search results 6 hours.
- **Turning it on.** The commands are beside the commented `[[vectorize]]`
  block in `wrangler.toml`. To switch a part off, set its var to `"off"`.

### 6. Translate (LLM)

EN→VI in batches, journalist style (`VI_STYLE`
system prompt: no parenthetical glosses, no calques, keep technical
jargon in English, few-shot anchored). `translatePrompt` sends each item
with a `keep` list from `worker/translation-terms.ts`, the same list the QA
guard enforces. The card summary is one or two sentences: at most 230
characters in Vietnamese (200 in English) in all, headline at most 80 (70).
The prompts aim lower, at 170 to 210 characters (150 to 180), because with
the cap as the target the model wrote 202 to 297 characters and the gate
rejected the same rows run after run (31 rejects on 17 rows in 30 runs).
Until 2026-12-11 it was one sentence of 160 (140), which left no room for the
detail after the main fact. The prompts ask for the main fact, then the one
detail a reader needs next, and never padding, so a story with one fact still
gets one sentence. Only the limits moved: a stored summary is not written
again (the queue asks for a row only when it has no summary at its current
source revision), so the longer text arrives with new stories. List rows
clamp the summary to two lines on the web and in the app, a Telegram caption
allows 300 characters and a Facebook story post 600, and share cards draw no
summary, so nothing overflows. Output grows by about 15 tokens a story and
language, under 150,000 tokens a month at 3,500 stories. No trailing
"(Name/Outlet)" credit, and no summary that only restates its headline
(`worker/summary-budget.ts`). The prompt says so and the draft check
rejects what breaks it; a rejected draft is written again by the repair pass
and the backfill recheck. A summary still over the cap after the repair pass
keeps its leading whole sentences within it (`shortenToCap`,
`shortenViDrafts`), only when that leaves fewer draft issues and adds none;
nothing is cut mid-sentence, so a first sentence over the cap stays as it is
and the recheck flags it. The ingest-time translate step runs
before `backfill-en-summary` (`worker/workflow.ts`: translate, write,
backfill-content, backfill-translate, backfill-en-summary), so the English
card summary does not exist yet and the first Vietnamese summary is written
from the article under the 160-character cap. When `items.summary_en` is
current at backfill or recheck time, `translateInput` passes it as
`enSummary` and `sentSource` sends it instead of the article, which also
turns on the 125% ratio. Making every Vietnamese summary derive from the
English one means reordering the English summary ahead of translate and
translating the result; that is not done. A stored row that is over budget
is picked up by the existing two-day recheck (once per item).
Titles lose a trailing "(Name/Outlet)" at ingest (`cleanTitle`, which
needs two capitalized words before the slash, so "(iOS/Android)" stays) and
in `sentSource`. A title with no source summary (Hacker News link posts whose
page the backfill could not read) gets a Vietnamese title and no summary:
there is nothing to translate. `VI_STYLE` also fixes headline sentence case, exact magnitudes
(B = tỷ, M = triệu, T = nghìn tỷ; model sizes like "7B" stay), and lists
known calques as bad → good examples. The translate card (`RULES_OVERVIEW`)
also asks for third-person news voice: a press release's, paper's, or
blog's "we", "our", or "I" becomes the company or author the text names,
else "nhóm tác giả" (paper), "tác giả" (blog) or "hãng" (company
announcement); "you" becomes "người dùng" or is
dropped; the first person stays only inside a direct quote.
Ingest strips the "appeared first on" feed footer
(`stripSourceBoilerplate`), and `sentSource` strips it again from rows
stored before that. The same strip drops a Techmeme lead credit
("Emily Forlini / Fortune : <headline> — <blurb>", `stripLeadingCredit`)
and a byline-only summary whose outlet the known list lacks ("By Eric Geller /
Cybersecurity Dive."). Before it, "Theo Forlini từ Fortune" reached a stored VI
summary (eb715cad). Ingest also drops a trailing "(Outlet)" credit from a
Techmeme headline (`normalizeFetchedItem`); rows stored earlier keep it until
`scripts/clean-stored-titles.ts` runs.
`scripts/retranslate-source-copy.ts` (dry run by default) re-translates
stored VI rows that still carry a footer or source voice.

Right after generation, `worker/translation-draft-check.ts` runs a
deterministic check against the exact (stripped, clipped) source the model
saw: missing keep-English jargon, active `translation_knowledge` bad phrases
(counted per occurrence, so one kept "agent" does not excuse an "đại lý";
each non-AI "FBI agents" licenses one "đặc vụ"), wrong magnitude words
("$20B" → "20 triệu"), a Title Case Vietnamese title, a summary under
over the card budget (`length`: a summary over 230 characters or with more
than two sentences, a headline over 80, a dropped summary when the source has
one, and a summary over 125% of the English card summary when the translator
was given one), a summary that only repeats its headline or a headline that
still ends in "(Name/Outlet)" (`repeat`), and an English echo: a
summary with no Vietnamese diacritics when the source summary has ≥ 6
words (the issue names the title too when it is English as well). A title
alone is judged only when it is a sentence (see the headline check below),
since product and release names stay English on
purpose. In 60 days to 2026-10-15 this flags 4 of 4,480 rows (8eb3e0ba,
669d8cd0, 1af7ebf2, f924232d); every kept-English summary it spares is a
name of ≤ 4 words. A repair that echoes again is rejected, so the English
draft is stored (#777). It also flags a changed version: a name and number
from the source ("Gemini 3.8", "GPT-6", "VR72") written with a number the
source never uses ("Gemini 1.5", "GPT-4o"), in the title or summary, and a
dotted version in the source title ("GLM-5.3") that neither Vietnamese
field keeps. Money, percentages, multipliers and magnitudes ("$1.4T",
"19.6%", "1.9x", "70B") are not versions, and a decimal comma counts as the
same number. Over all 4,503 VI rows to 2026-10-15 this flags 5, all wrong
versions: c4c7ba8f, 45a86641, b0e46c0d, 7fa80fb0 in the title and
9f46901a ("GPT-5.6" cut to "GPT-5") in the summary (#781). A shortened
title whose summary keeps the version, an integer version dropped from a
title ("Gemini 4"), and a version dropped from a summary are not judged.
A short table of known calques (`CALQUES`) flags, in items and TL;DR
bullets, "gia đình mô hình" for a model family, "khung suy diễn" (and
"công cụ suy luận" and similar) for an inference engine, "nhân quả" (causal) for
embodied, "con người" for humanoids, and "chung chung" (vague) for
generality. Each fires only when the source has the term, no source word
licenses the phrase ("causal", "humans"), and the Vietnamese has no right
rendering ("hình người"). On the live TL;DR of 2026-10-19 (16 bullets)
it flags one, the Timestral bullet. The Telegram caption rewrite
(`captionSummaryFor`) is not checked. "Model family", in
any source form including "a family of X models", is also a keep-English
term.

Four raters read 400 stored rows of 2026-10-12..19 (72 rated fidelity
and naturalness ≥ 4, "clean"). From them the gate gained five checks.
`scripts/vi-audit.ts` replays the gate over stored rows (read-only) and
counts rows per check; the numbers below come from it.

- Calques seen in ≥ 3 rated rows join `CALQUES`: "lý luận"/"lập luận" for
  reasoning (use "suy luận"), "đa dạng (thức)" for multimodal, "sinh tạo"
  for generative, "quỹ đường" for trajectories, "trọng lượng" for model
  weights, "cục bản"/"địa phương" for local AI, "tiên phong"/"biên giới"
  for frontier (keep "frontier"), "đường ống" for a pipeline. Each has a
  license: diverse/various for "đa dạng", argument/legal/court for "lập
  luận", kg/weighs for "trọng lượng", local roads/news/government for
  "địa phương", oil/gas for "đường ống". On the 400 rows they make 55
  term hits in 43 rows; the rater named the same phrase in 41, and the
  rest read as the AI sense. Two clean rows hit: 9d2417f4 "token lý luận" and
  9732b276 "AI sinh tạo". The table also gates TL;DR bullets: over 30
  days (475 bullets) the new entries flag 10, all the AI sense (7 of them
  "tiên phong" for frontier).
- Garbled words (`worker/vi-syllable.ts`): a word in another script
  ("t合成", "lầnแรก") or a marked word that no Vietnamese spelling allows
  ("vượ", "nền tảp", "đặặt"). The rime table accepts 144,706 of 144,977
  marked syllables in Viet74K; it rejects loanword clusters ("đrô") and the
  list's own typos. ASCII words, acronyms, words the source writes, and a
  toneless loanword ("nơron", "ximăng") pass. 400 rows: 24 flagged, all
  real garbles, 0 of 72 clean rows. 30 days (2,980 rows): 79 flagged, 3
  wrong ("hécta" and "kilômét" are loanwords with a tone, "José" is a name
  the source spells without the accent). The raters' notes put a
  corrupted word in about 60 rows (an estimate, not a hand count); the
  check flags 24 of them. The rest are near misses built from real
  syllables ("rời rạp", "sụp đảo", "kỹ sĩ"), which no syllable check sees.
- Decimal point: a number the source writes with a decimal point, kept that
  way in the Vietnamese before %, USD, a magnitude, "lần", "x" or "điểm",
  or after "$". A Vietnamese thousands point ("23.000" for "23,000") is not
  in the source, and a version has no amount after it. 400 rows: 18, one
  clean (1448cfb4 "0.15 USD", which its rater listed). 30 days: 49, all
  amounts.
- Dollar figure: "$2T", "$50M", "$6,6 tỷ" left in the Vietnamese (house
  style "2 nghìn tỷ USD"). A letter before "$" is another currency
  ("NT$"). 400 rows: 5, each listed by its rater. 30 days: 12.
- English headline: the title returned unchanged when it has ≥ 2 English
  function words (a closed list), so "vLLM v0.32.0" and "DeepSeek V4.1
  Flash 1017 (Max)" pass. Paper titles that are sentences are flagged too
  ("Trust but Verify: …"); the issue asks to keep only names in English.
  400 rows: 13, all flagged by raters (8 news, 5 paper titles); 8 more
  rater-flagged titles have < 2 function words and pass. 30 days: 23.

Four checks read the text more narrowly since the Vietnamese Telegram gate
replay of 2026-10-20 (`scripts/telegram-gate-replay.ts`, below under
Notify). Each change fixed a class of false refusals. The calque, garble,
magnitude, version, decimal and dollar rules are unchanged; the keep-term
check now matches the jargon sense only.

- Stutter: a doubled syllable is not a stutter when each copy belongs to a
  neighbour, the first ending a two-syllable word and the second starting
  one or standing alone (`worker/vi-compounds.ts`: "quy mô mô hình",
  "bài toán toán học", "thiết bị bị lỗi"). The word table comes from every
  doubled syllable in 4,819 stored rows of 2026-08-21..10-20: 35 of the 45
  flagged in the last 14 days were such words. Real stutters still fail
  ("nguồn cung hẹp hẹp", "các biện biện pháp", "285 triệu triệu USD").
  On 356 held-out rows (days 61–150) the flags went from 7 to 4; the one
  word the table lacks ("phân bổ bổ sung") is still flagged. "dần dần"
  joined the reduplications.
- Keep-English terms in their plain English sense are not asked for:
  `ORDINARY_SENSE` cuts the verb uses before matching, the way "FBI
  agents" already was ("we exploit the backbone", "Yelp is embedding
  features", "the rout prompted"). The nouns stay ("a zero-day exploit",
  "text embeddings", "few-shot prompting"). This list also feeds the
  translate prompt's keep list and the QA terminology guard. Over the
  3,577 held-out stored rows of days 15–150 it cuts 49 uses (prompt 38,
  exploit 9, embedding 2), each a verb or a participle ("few-shot
  prompted to adopt a persona").
- A "<X> model" keep term is kept in Vietnamese word order too: "các mô
  hình frontier" keeps "frontier models".
- Gloss: a parenthetical the source itself writes ("SERA (Self-Evaluating
  Recursive Agents)") and a list marker ("(ii)") are not glosses.

Three terms, one number rule and NFC normalization came from the owner's
corrections and were ported from a stale branch on 2026-12-12 (`fix/vi-term-rules`, which
also held a speller, a decimal-point check and four calques master already
had; those were left as they were). `vi-audit` was run over the live Vietnamese
feed with no knowledge rules: 296 rows of the last 3 days
(`/api/feed?lang=vi&days=3`), and 1,656 rows of 2026-11-24..12-12 (the same
endpoint with `before`). The rows come from the public feed, so the
counts are of text readers saw.

- "AI lab" and "frontier lab" are keep terms (whole words, so "AI
  laboratory" is not one), and a `CALQUES` entry flags "phòng thí nghiệm" when
  the source has one, unless the source also names a room ("wet lab",
  "university lab", `NON_AI_LAB_RE`). The keep check also accepts Vietnamese
  order ("các lab AI Mỹ"). Flagged: 2 of 296 rows and 22 of 1,656. 19 of the 22
  render the lab as a room ("các phòng thí nghiệm AI Trung Quốc"). The other 3
  drop the term: one loses nothing ("rival AI labs Anthropic and OpenAI" as
  "Anthropic và OpenAI"), one drops who is paid, and one holds another
  story's Vietnamese (item 1d566ba3). Dropped terms fail like any keep term.
  This is a house term, not a spelling error: "phòng thí nghiệm AI" is
  understood. The one live TL;DR bullet with it is flagged as well.
- "Active parameters" as "tham số hoạt động" (use "tham số kích hoạt"): 1 of
  296 rows, 8 of 1,656. Same status: a house term.
- "Autonomy" as "tự động hóa" (use "quyền tự chủ"), unless the source also says
  "automat…": 0 rows in either set, so there is no evidence it flags a
  correct line. "Autonomous" has no rule: the 2 live rows it flagged
  ("autonomous drug development pipelines" as "tự động hóa quy trình") were
  correct Vietnamese. A rule for "observers" as "quan sát viên" had no live
  row, and a board or election observer is "quan sát viên", so it was left out.
- "$4.8K" kept as "4,8 nghìn USD" or "4,8K USD" (use "4.800 USD") joins the
  `dollar` check. A bare "128K" passes. 3 of 1,656 sources have a "$…K"
  figure: two Vietnamese rows wrote it right ("50.000 USD", "76.000 USD") and
  one dropped it, so it flagged nothing. Only the unit test exercises it.
- Model output is normalized to NFC where it is parsed
  (`sanitizeTranslateResults`, `parseTextRecord` for the QA repair,
  `cleanBulletText` for TL;DR bullets). The checks already compared NFC, so
  a decomposed (NFD) row passed them and was stored as is. No live row of the
  1,656 is NFD, and the old branch found 4 of 4,879.
- "Performance" meaning a score or result as "hiệu suất" (use "kết quả" or
  "điểm số") and a two-clause headline with the wrong subject have no
  deterministic check: "hiệu suất" is correct for speed. Both are in
  `VI_STYLE` as examples only.

Overall the gate sent 58 of the 296 rows back before and sends 61 now (53
of those 61 are the card-length check, unchanged). Of 1,656 rows, 956
before and 964 now. The 8 rows newly flagged are labs and active parameters.

Dry run of 2026-10-19 (`vi-audit --days 7`): 782 rows; the gate before
these checks sends 37 back for repair, the gate after sends 132 (calque
58, garble 26, decimal 24, keep 19, echo 18, stutter 16, dollar 7). Over
30 days: 229 before, 436 after. Each flagged batch costs one repair call.
Backfill also runs this gate on stored rows of the last 2 days
(`RECHECK_TRANSLATE_WINDOW_SEC`) and re-translates up to 3 flagged rows per
run (`RECHECK_TRANSLATE_CAP`). The retry replaces the stored row only when
it has fewer issues, through the logged upsert, so the old text is in
`item_content_log`. Each item is re-translated at most once: it is written
to `translation_rechecks` before the call, and the next run picks the next
flagged rows. The recheck is one batch, and it is skipped when the run hit
`BACKFILL_TRANSLATE_CAP` or any translate batch of the run returned rows
without a title (a 429, a spent credit, a timeout) or threw. Before this, a
row whose repair was skipped, or one stored before its rule existed, stayed
wrong (#1021).
Flagged items in a batch get
one repair call with their issues as a `fix` list; a repaired row replaces
the draft only when it has fewer issues, and the repair is skipped under
25s of budget. Missing proper names are left to the review guard: they are
too noisy to spend a call on.
Before any of that, a row about another story is dropped
(`worker/translation-relatedness.ts`, called from `translateBatch`): the
model sometimes answered one story of a batch with its neighbour's text, or
with a line of the prompt's Bad/Good examples, and `i` stored it under the
wrong item, with zero draft issues (Burj Khalifa under the Viktor Series B
text, 2026-12-07). A row is foreign when it keeps none of its source's names
and numbers and brings at least 3 of its own, or contains an example line for
a story that does not name the example's subject. A dropped row counts as
missing: `translateItems` retries it alone, a repair keeps the draft it would
have replaced, and the recheck keeps the stored row. The draft check itself
does not look at relatedness, so the recheck cannot find such a row that is
already stored. Migration 0045 seeds the calque and
institution rules (open-weight, decision model, harness, hyperscaler;
Senate = Thượng viện, Attorney General = Tổng chưởng lý, Governor = Thống
đốc, White House = Nhà Trắng). Every item and translation row
carries explicit `source_lang`/`target_lang` metadata; the reviewer never
infers direction from Vietnamese diacritics. A Vietnamese source with an
explicit `source_lang='vi'` is a real VI→EN pair: the bounded QA runtime can
create a missing English candidate with `ANYROUTER_ENGLISH_TRANSLATE_MODEL`,
then independently reviews that candidate. The review path lives in
`worker/translation-qa.ts`:

- `ANYROUTER_REVIEW_MODEL` (legacy: explicit `ANYROUTER_QA_MODEL`) is
  required. The reviewer chain must be concrete and disjoint from every
  `ANYROUTER_TRANSLATE_MODEL` id; missing/overlapping config fails closed
  rather than self-reviewing with the generator. English generation is also
  explicit and never silently falls back.
- A falsy `TRANSLATION_REVIEW_ENABLED` pauses review and repair. The
  reviewer config is then not checked, and English candidates are still
  created. Unset means on.
- The strict `translation-semantic-v4` JSON verdict (`schema_version` 3)
  scores fidelity, naturalness, and confidence separately and carries the
  reviewer's literal `back_translation` of the candidate, written before it
  compares the source (candidate is serialized first). It costs no extra
  call and inherits the reviewer chain's disjointness; it is not a blind
  back-translation.
- For EN→VI, the English back-translation is compared with the English
  source deterministically: every source number must survive, a source
  negation or hedge must survive, and content-word recall must be ≥ 0.4
  (else `omission`).
- Deterministic entity, number, date, unit, polarity, uncertainty, and
  terminology guards can override an optimistic reviewer. Names (acronyms,
  camelCase/digit tokens such as GPT-5.6, headline names, short capitalized
  runs) and the keep-English jargon in `worker/translation-terms.ts`
  (fine-tune, agent, benchmark, token, open-weights, prompt, chatbot, …)
  must appear verbatim in the Vietnamese; a miss is
  `entities`/`terminology`. Polarity and uncertainty are one-way: a source
  negation or hedge must survive; additions are the reviewer's `addition`
  call. Feed chrome (aggregator "Back to live feed" lines, arXiv listing
  headers, "The post/article … appeared first on …" footers) is stripped
  before every guard.
- Prompt data is delimiter-escaped and output must be one exact bounded
  JSON object; prose, fences, duplicate keys, and oversized responses are
  rejected.
- Accept requires no hard failure, fidelity/naturalness ≥ 0.7, and
  confidence ≥ 0.6. An EN→VI failure gets at most one generator repair and
  one independent re-review. The repair prompt receives the missing English
  terms, the back-translation, and its divergent checks as untrusted
  metadata, and must translate the whole source. VI→EN failures are not silently substituted;
  disagreement, abstention, low confidence, malformed output, or exhausted
  budget becomes an actionable terminal `human_review` state and preserves
  the original candidate.
- `items.source_revision` plus source title/summary content CAS guards every
  attempt, review marker, and repair write. A source-language/title/summary
  write increments the revision and invalidates every candidate, including
  writers that emit no translation. Immutable `translation_review_attempts`
  rows are separate from leased `translation_review_state`; criteria, prompt,
  policy, and model fingerprints are part of idempotency. Source revision is
  part of every review uniqueness key, and a successful repair stores the
  final re-review `attempt_id` rather than the initial attempt. Claims use a
  five-minute lease (longer than the 210-second wall budget) and renew it
  with a lease-token/source CAS after each provider phase. Marker and state
  writes are committed as one guarded batch; a zero-row CAS is never
  reported as an accepted translation. Cross-run failures use exponential
  backoff and become terminal `human_review` after three automatic attempts;
  one explicit human retry is separately bounded and recorded.
- One run makes at most 6 logical reviewer/generator calls, has a 210-second
  wall budget, and allows two model attempts per logical call. Workflow
  retries remain zero. Translation and review response snippets are
  suppressed and provider errors are redacted before LLM telemetry or the
  admin API. Authenticated operators resolve the queue through
  `GET /api/admin/translation-reviews` and
  `POST /api/admin/translation-reviews/:attemptId/resolve`; actor, action,
  time, and note are persisted.
- `pnpm run verify:translation-schema` is a read-only migration gate run by
  `pnpm run deploy`. A pre-0023 database fails before pending-row queries;
  it is never reported as zero pending. Translation QA is wholly owned by
  0023; #160's media migration is 0024 and #161's run-identity migration is
  0025. Apply/verify migrations in order and never apply them from the QA
  worker.

Quality limits: `pnpm exec tsx scripts/translation-eval.ts` runs 30 real
production EN→VI pairs (`scripts/fixtures/translation-eval.json`). `guard`
mode measures the deterministic guards alone; `run` mode measures reviewer
accept rate, term preservation, and a blind back-translation instrument
(`--candidates` reuses an earlier run's candidates to isolate QA changes).
These are automated proxies, not a human-labeled quality score.

Prompt × model arms (2026-10-16, `translation-eval.ts gen | metrics | judge
| verdict`): 36 production stories in five source kinds
(`scripts/fixtures/vi-natural/items.json`, frozen 3-story batches, the
active `translation_knowledge` rows), each arm the Worker's own
`translateItems` call, two blind judges per pair (gpt-5.6-luna and
deepseek-flash; Sonnet and GLM were out of balance). A free-form card ("not
sentence by sentence", third-person voice, no length line;
`cards/natural.patch`) did not read more natural on either model and lost
more facts, so the card above is unchanged:

| Pair (both judges agree)                   | Natural wins  | Faithful wins | Lost facts / story (luna, deepseek) |
| ------------------------------------------ | ------------- | ------------- | ----------------------------------- |
| master vs free-form, Laguna                | 7 vs 11 of 36 | 17 vs 4       | 1.27 vs 2.12, 1.00 vs 2.24          |
| master vs free-form, Gemma                 | 11 vs 10      | 8 vs 4        | 0.43 vs 1.47, 2.03 vs 2.23          |
| master + #654 voice line vs master, Laguna | 10 vs 9       | 3 vs 12       | 1.52 vs 1.30, 2.33 vs 1.18          |
| Gemma vs Laguna, master card               | 27 vs 4       | 13 vs 6       | 0.63 vs 1.43, 2.87 vs 3.77          |

Lost facts exclude batches whose first call failed (titles-only
fallback). The model, not the card, decides how natural the Vietnamese
reads: gemma-latest wins 75% of stories on the master card. It stays
second in `ANYROUTER_TRANSLATE_MODEL` because its route is unreliable: the
first call failed on 2 of 12 batches here (502s), and in the 7 days to
2026-10-16 production translate attempts on gemma-latest succeeded 84
times out of 289 that were not rate-limited (116 502s, 83 first-token
timeouts at 35s), against Laguna's 575 of 698.

On 2026-10-25 gemma-latest translated 0 of 22 (#1056), and NVIDIA Nemotron
3.5 Bolt E4B took its place second in the chain. On the same card it
served 7 of 12 full batches. The other 5 failed on all 3 tries (502 or a
35s timeout) and fell back to titles only. On the 7 clean batches (21
stories), gpt-5.6-luna and Claude Sonnet 4.6 judged blind. Nemotron was
more natural on 32 of 42 votes and more faithful on 25 of 42 (10 ties).
It lost 36 facts against Laguna's 68 and had no draft-check issues,
against Laguna's 3. Its call p50 was 12s against Laguna's 28s. Laguna stays
first because Nemotron fails 5 of 12 batches.

### 7. Rank (pure code, `worker/ranking.ts`)

Recomputed every run for
items published in the last 72h (`RANK_RECOMPUTE_WINDOW_SEC`, rolling, not
the UTC day), in one `UPDATE … json_each(?)` statement. A day's archive
order can shift for up to 3 days, then freezes. A pre-existing canonical
that absorbs a merge gets its rank recomputed from its whole cluster in
the same write.

```text
rank_score = importance^1.5 / √10             # 10 stays 10; 7 → 5.9, 8 → 7.2
           × (0.6 + 0.4·quality/10)           # quality modulates ±40%
           × decay(age)                       # exp(−age/36h); after 24h also × exp(−(age−24h)/24h)
           × min(engagement × sourceBoost, 3.25)
           × (1 + 0.2·min(voteNet, 6))        # reader votes; net < 0: 1 / (1 + 0.2·min(−voteNet, 6))
           × kind(category)                   # STORY_KIND_WEIGHTS; 1 for "" (unscored or unknown)
           × breaking(age)                    # importance ≥ 8 only: 1 + 0.4·exp(−age/3h)

engagement  = 1 + log10(1 + points + 0.5·comments)   # capped at 1.3 when importance < 4
sourceBoost = 1 + 0.12·(min(sourceCount, 8) − 1)     # extra independent outlets
kind        = Models, Regulation 1.2 · Open Source, Agents 1.15 · Research, Chips, Tools 1.1
              · Frameworks 1.05 · Products, Infra, Releases, Data 1
              · Industry 0.9 · Funding 0.85
```

Constants live in `worker/ranking.ts` (`IMPORTANCE_EXPONENT`,
`DECAY_*`, `ENGAGEMENT_BOOST_CAP`, `LOW_IMPORTANCE_*`, `BREAKING_*`,
`READER_VOTE_GAIN`, `READER_VOTE_CAP`, `STORY_KIND_WEIGHTS`). Why each
rule exists, from the 2026-10-11 audit, the 2026-10-16 story-kind replay
and `rank-replay` (below):

- **Decay ramp and boost cap.** 5 of the top 30 were older than 36h. After
  24h the decay steepens, and `engagement × sourceBoost` stops at 3.25 so
  HN volume plus many outlets cannot hold a stale story up.
- **Importance power.** The scorer clusters on 7. The power spreads 7 from
  9–10 without moving the 10 end.
- **Low-importance engagement cap.** A minor item with a loud thread (below
  importance 4) gets at most ×1.3 from engagement.
- **Breaking boost.** A fresh importance-8+ story gets up to ×1.4 that fades
  in a few hours. `weeklyScore` uses `rankScoreWithoutBreaking`, because at
  age zero the boost would lift every 8 over every 7.
- **Votes are a separate factor, not points.** They used to count as 10 HN
  points inside the log, so one vote on a zero-point story doubled its
  engagement and put a single-vote story at #2 (Yandex outage, 2026-10-11).
  Now one vote is ×1.2, five are ×2, and the factor stops at six votes
  (×2.2), whatever the story's HN points. Replay: five votes put a fresh
  top-30 story into the top 5 in 92% of hours; one vote moves a top-10
  neighbour at most 22 places, down from 216.
- **Story kind weight.** The owner asked for model releases, tech
  launches, drama and breaking news above markets, HR and ad-business
  pieces. The scorer's category is the only kind signal items carry
  without another LLM call, so one table (`STORY_KIND_WEIGHTS`, every
  category listed) multiplies the score. `storyCategory` parses the
  column at each row into `Category | ""` (an own-key check, so
  "toString" reads as unknown), and `RankScoreInput.category` is
  required and not nullable, so a caller that drops it fails to
  type-check. Replay over 14 days to 2026-10-16 (`base+K4`) against a
  659-story gold set labelled before tuning
  (`scripts/fixtures/rank-kinds/gold.json`, rules at the top; the
  labeller saw each title with the scorer's category and importance, so
  the labels are not independent of the category the table keys on):
  gold "rise" stories held 54.4% of top-10 slots instead of 49.0% and
  "fall" stories 10.1% instead of 15.1%. Split by gold kind (share of
  top-10 slots, base to `K4`): release 17.9% to 20.5%, benchmark 2.2% to
  3.3%, research 3.8% to 4.0%, tech 3.8% to 4.3%, breaking 5.9% to 6.6%,
  drama 15.4% to 15.6%. Drama only holds level: the category cannot see
  it (29 of 101 drama stories are filed under Industry), and a
  scorer-side kind is #919. Regulation 1.2 carries breaking news (24 of
  37 breaking stories are Regulation), Agents 1.15 the agent incidents
  in drama. Top-30 staleness stayed at 0.18 stories over 36h, duplicate
  slots went from 0.19 to 0.20 and median age from 8.4h to 8.5h, the vote
  guards did not move, and importance-8 stories reaching the top 10 went
  from 73% to 72%. Several tables in the grid passed the same gates; the
  nearest (Agents 1.1) had 6 more breaking story-hours and 0.19 duplicate
  slots but less drama, tech and research, so `K4` won on balance.
  Overlap with the stored TL;DR picks fell from 0.484 to 0.460, which the
  replay's bias predicts (those picks were made by the old formula). The
  weights were picked on the same 14 days and gold set they are judged
  on. Rejected on the same data: the first table (`K1`: Regulation 1.05,
  Agents 1.1) lifted rise to 55.2% but cut breaking to 5.2%; Industry at
  1 with only Funding below it (`K5`) still cut breaking and let fall
  stories back to 12.3%; Regulation 1.1 (`K6`) still cut breaking;
  Agents 1.2 and Models 1.25 on top of `K4` (`K7`) added drama 0.4
  points but raised duplicate slots and staleness; counting HN points
  above the 20-point admission floor (no rise/fall change, duplicate
  slots 0.19 to 0.24, TL;DR overlap 0.434); a title-keyword drama factor
  (56% of its 102 matched headlines were drama; a 15-word list reached
  88% on only 24); a 7.5 breaking threshold (no change); stronger weights
  (`K2`: rise 57.0%, fall 8.5%, but importance-8 stories reaching the top
  10 fell from 73% to 67%). The weight trusts the scorer's category, so a
  jobs piece filed under Research rises with it. It also reaches beyond
  the stored score: merge clustering picks the canonical among new items
  by `rankScore` (`selectCanonical` in `dedupe.ts`), so the category now
  breaks those ties; `weeklyScore` carries the weight and also rewards
  daily edition days, which the weight already helped win, so the weekly
  edition compounds it; and unmerge scales a restored story by stored
  over recomputed scores of nearby rows (`restoredScale`), whose
  recomputed side now carries the weight. Rows inside the 72h window are
  rewritten with the weight within 30 minutes of deploy; older rows keep
  pre-weight stored scores, so restoring an old story skews its score by
  its own weight over its calibration rows' (at most 1.2/0.85).
- **Measured and not shipped, 2026-12-03** (`docs/evals/score-signals-2026-12-03.md`).
  Three candidates were measured on the gold window with fresh Jev answers.
  None beat the live formula without a regression:
  - a quality floor of 4 for HN and Lobsters stories (#918);
  - reading Jev's quality as a probability-weighted level instead of the
    most likely one, which takes HN off quality 0 (#918);
  - a 1.2× drama or breaking factor keyed on a Jev `kind` question
    (#919). Drama precision was 76% and breaking 65%, against an 85% bar,
    and the drama factor raised duplicate slots.

  `rank-replay --end` replays the 14 days the gold set covers.
  `--overrides` swaps in scorer answers from `scripts/score-signal-eval.ts`.

A story's cluster is the canonical item plus every `merged` item whose
`duplicate_of` points at it. `rankSignals` reads it one way everywhere
(insert, merge recompute, 72h re-rank, backfill, admin rate/preview;
SQL via `RANK_SIGNAL_COLUMNS` + `RANK_SIGNAL_JOIN`):

- `sourceCount` = distinct source **families** in the cluster
  (`family` in `worker/sources/catalog.ts`, else the source id). One
  outlet gets no boost; HN + TechCrunch + Verge gets 1.24. Tweets in
  `item_sources` are display only, and the HuggingNews/MarketBrief mirror
  pair counts once. A user submission counts as the family of the
  catalog source serving its URL host (a submitted Cloudflare post and the
  Cloudflare feed count once).
- `points`/`comments` = the highest values among cluster items whose
  source has `engagement: "reader"` (HN, Lobsters). Aggregator
  author/tweet counts are stored for display but never ranked.
- `voteNet` = `SUM(value)` from `item_votes` on that item (one row per
  signed-in user, `+1` or `-1`; clearing deletes the row). `voteFactor`
  turns it into the multiplier above: ×1.2 per net vote up to six, and
  the inverse for a net downvote, so downvotes lower the score without
  ever zeroing it. A vote re-ranks its item at once (`applyVote`). The
  30-minute re-rank reads the sum through `RANK_SIGNAL_JOIN`. Trending still uses
  `rank_score` only. A vote does not change digest or email selection
  except by moving that score.

**Reader reads: homepage order within a day only.** `item_reads`
(migration 0065) counts story opens and publisher clicks per story, UTC
day, arrival channel and kind (`POST /api/read`, `worker/reads.ts`). Only
the homepage asks for read order: its SSR loader (`feed-fn.ts`) and its own
`/api/feed?order=reads` calls (refresh, Load more, Older days). The SSR
loader also asks `getFeed` for collapsed rows (`detail: false`): the item
SELECT carries no summaries, no `item_sources` statement runs, and SQL computes
`has_detail` (becomes `lazyDetail`, so the row refetches `/api/story` on
first expand) and `source_count` (the trending weight). `/api/feed`, RSS,
the news sitemap and the MCP tools keep the full shape. Every `getFeed`
read is one D1 batch (items, categories, TL;DR, freshness, older-days
probe, learned keywords, yesterday's topic counts, and for the full shape
the `item_sources` rows selected off the same item query): a Worker far
from the ENAM primary pays about 300ms per round trip, so nothing waits on
an earlier statement's result, and the read path never issues DDL or any
other write (`src/lib/feed-queries.roundtrips.test.ts`). No schema probe
runs before that batch, even on a cold isolate. The deploy gate
(`check:migrations`, `worker/migration-gate.ts`) refuses to upload a Worker
while any migration from 0023 up is missing from the D1 ledger (it checks
no lower number: migrations apply in order, so a ledger with 0023 has 0001
to 0022), so feed, story, day and
weekly reads select `llm_tokens`, `image_url`, `media_manifest`, the
`item_votes` join and the `item_reads` join directly. For those,
`getFeed`'s `readOrder` sorts each day by:

```text
homepage in-day order = rank_score × (1 + 0.15·opens / (opens + 800))
opens = story opens (never outbound clicks) today and yesterday UTC,
        each UTC day capped at 100 per story; opens on an id later
        merged count for its canonical, inside that canonical's cap
```

The most any story gets is ×1.03 (200 counted opens). That ranking count
never ships. Every row keeps its stored `rank_score`, and without `readOrder`
`getFeed` does not read `item_reads` at all, so the per-source cap
(`capSourceShare`), the homepage TL;DR fallback, `/api/feed` membership and
its `rank_score` field, plain `/api/feed` order (the extension, webmcp),
RSS, the news sitemap, MCP `search_news`, the day archive and its Telegram
day card, the edition pool (`tldr.ts`), Telegram trending, Facebook, email
and the weekly roundup ignore them. A read is anonymous and a script can
fake one, so it must never add a story to, or drop one from, a day, a feed,
RSS, the API, the archive or a post. It can only move a story a few places
inside its day, and so across the homepage's 30-story first view (from #33
at most on the day simulated below).
`worker/__tests__/feed-reads.integration.test.ts` holds a test per surface.
Collection:

- The browser counts a story once per tab, kind and UTC day with a key in
  `sessionStorage`. That is client-side only; the server cannot enforce it.
- The server drops bot user agents, unknown or unpublished ids and malformed
  bodies. It also drops `Sec-Fetch-Site: cross-site`, except a beacon whose
  channel is `extension` and whose `Origin` is `chrome-extension://` plus the
  32-character extension id. The extension's page is a different site from
  aidr.today, so a host permission does not make the request same-site. The
  answer is 204 with no CORS header: the body is `text/plain` and the caller
  does not read it. User agent, fetch-site and origin are spoofable, so they
  only stop honest crawlers and other sites' pages. Channel `extension` had
  no rows: the extension never called `POST /api/read` (a story click opens
  an in-extension dialog), and a `chrome-extension://` beacon was dropped as
  cross-site. A visit that lands on the website with `ref=extension` is
  same-origin and already counts as `extension`.
- Channel `ios` is the iPhone and iPad app. Its user agent
  (`AIDR-iOS/<version> (build <build>; iOS <os>)`) does not match the bot
  filter. The app sends the beacon only while Settings, Privacy, Share
  anonymous usage is on. Opens from the app and the extension use this same
  two-day cap and factor. They are not a separate ranking rule.
- `READ_LIMITER` (`[[ratelimits]]`, limit 1, period 60) counts one beacon
  per (IP, story, kind) a minute. aidr stores nothing; Cloudflare keeps the
  counter at that location, eventually consistent, so a parallel burst
  can slip a few extra through. 60 seconds is the longest period the
  binding offers, so one IP dripping a beacon a minute still counts 1440
  opens a day. If the limiter throws, the beacon counts nothing. Each
  stored row stops at 2000 (`READ_ROW_CAP`); that only bounds `/data`.
- One IP can reach the day cap, and any number of IPs get no more, so the
  cap sets the worst case, not the curve. Simulated on the 15 Oct 2026 ICT
  production day (159 stories; the homepage first view is the top 30):

  | Counted opens                                  | Factor | Max climb       | Deepest entrant into top 30 |
  | ---------------------------------------------- | ------ | --------------- | --------------------------- |
  | 200: one IP, 1/min for 24h across UTC midnight | ×1.030 | 10 (#62 to #53) | #33                         |
  | 100: the same drip inside one UTC day          | ×1.017 | 6               | #31                         |
  | 50: 50 readers, one open each                  | ×1.009 | 4               | #31                         |
  | 10: 10 readers                                 | ×1.002 | 2               | none                        |

  The previous ×1.3 / 200 curve with clicks counted let the 24h drip lift
  #62 to #30.
- Bound: reads never lift a story past one whose stored rank is 1.03× its
  own. All other factors equal, that is an importance ratio of 1.02 (a 7.0
  never passes a 7.2).

The public count is a different number: opens by a person only. `item_opens`
(migration 0123) holds one row per story with two totals, `opens` (a person)
and `unsure`. A website open counts when the beacon says the person acted
(`signal` `act`), or when a later `upgrade` moves one `unsure` open after the
page had already loaded. An open from the app or the extension counts as a
person, because a tap starts it. A website open with no signal is `unsure`
and is not `views`. A bot user agent, an empty agent, `navigator.webdriver`,
or `cf.botManagement.verifiedBot === true` stores nothing at all.
`verifiedBot` is read only when the object is present. Bot Management is not
on every plan, and a missing `cf` is not a bot. The score is not read.

There is no backfill. Opens already in `item_reads` were never checked, so
the public number starts the day this ships. The ranking row and the public
row are written in one D1 batch. `READ_ROW_CAP` stops only the ranking row,
so a popular story keeps counting people. An upgrade does not write
`item_reads`, and is one UPDATE that moves the open, so it stays in one
class. An upgrade that arrives before its load finds nothing to move, and
that open stays `unsure`.

Every way into the story dialog counts as an open: a row, the brief, search,
and the previous and next arrows. Before migration 0123 only a row did, so
the brief's stories had fewer ranking reads than they earned.

During a deploy the previous Worker still only upserts `item_reads`. Those
opens are not in the public number, same as the older rows. A story's `views`
is its own `opens` plus the `opens` of stories whose `status` is `merged`
and whose `duplicate_of` points at it. The number stays on the story that
was opened. It is left out of the JSON when it is 0. It is not part of an
edge cache key, a `Vary` header or the cache version.

Ranking still reads `item_reads`, so an `unsure` page load still lifts a
story for today and yesterday. A human-only rank would ignore that load
until the person acts, and would ignore bot opens, which already never
reach `item_reads`. That change is not made here.

Page views are a second table, `page_views`: one row per UTC day and page
type, with a total for each class. The type comes from `pageType` (home,
story, day, and the rest), never the address. The page reports itself, because the HTML is cached and
the Worker does not see the request. The first view in a tab is `unsure`.
The first trusted tap, key or scroll sends `upgrade` and moves that one
view to `human`. A later navigation in the same tab sends `act` once, with
no load in front of it, so it is not counted twice. A cross-site request is
dropped. `PAGE_LIMITER` allows 120 page reports a minute per IP, so a person
who reads many pages, or an office behind one address, is still counted.
Each total stops at 100,000 (`PAGE_ROW_CAP`). `GET /api/system/audience`
returns the last 28 days and the totals. A bot that runs no script never calls this and is not in the table.

Known gaps: the constants are not replay-tuned with `rank-replay`. Below
the cap the order cannot tell a one-IP drip from genuine readers (an hour
of drip is 60 opens, about 60 readers). Above 100 opens a day genuine
popularity stops separating stories. After in-site navigation the channel
falls back to `web`; readers sharing one IP (carrier NAT, an office) count
at most once a minute per story and kind. Category totals over 28 days
show on `/data` (Algo tab, `GET /api/system/reads`). The same response
carries `top_stories`, the top 5 published stories per channel by opens over
7 days with their outbound clicks (`TOP_STORIES_*` in `reads-query.ts`).
Reads on a merged id fold into the canonical. A story is not listed in a
channel under that channel's minimum opens: 3 by default, 10 for `email`,
`telegram` and `extension` (`TOP_STORIES_MIN_OPENS_BY_CHANNEL`). `count` is
hits, not readers, and those channels have few readers, so 3 opens could be
one reader. Facebook, YouTube, RSS and `other` keep 3 because they are
broadcast surfaces with no known small audience.

### 8. Write

D1 upserts (`worker/d1-bind.ts` guards every bind). D1 is
the sole primary store. Migration `0024_item_media_manifest.sql` adds the
bounded JSON manifest; `image_url` remains the compatibility field.

### 8b. Model releases (`worker/model-releases/`)

The "Model releases" custom feed: `/models` (page), `GET /api/models`
(JSON) and `/models.xml` (RSS), all from one loader
(`src/lib/model-releases.ts`). It is not the `category=Models` filter of
`/api/feed`, which also holds benchmarks, pricing and news about a model;
this feed lists the models themselves.

**What counts as a release.** A model a listing API names, with a date from
that API. Three sources already in the catalog are the listing inputs:
`hfmodels` (five organizations' new repos), `hftrending` (release repos on
the trending list, any organization) and `openrouter` (new API listings).
Artificial Analysis is a fourth input, and only for a model none of those
(and none of the Epoch history) already names: see Benchmarks.
`model-discover` then reads the OpenRouter and AnyRouter catalogs in full,
merges them on lab plus normalized name, and inserts a model from the last
21 days that no stored row already names. A failed catalog is skipped. A
name that differs only by a settings suffix (`(High)`) or by spaces versus
hyphens is the same model, so the list shows it once. The suffix is kept as
`reasoning` when it is a level (`high`, `low`, `medium`, `minimal`, `max`,
`xhigh`, `none`). `(Reasoning)` and a product word such as `Qwen3-Max` are
not a level. `description` is the listing's own text. `model-discover` writes
both onto a new row and, on a row already stored, fills only a blank. A value
already stored is not replaced. The release's `accent_light` and `accent_dark`
are the lab's chart colour (`lab-colors.ts`), not a colour a listing stated.
The derivative filter (`isReleaseRepo`: quantized, adapter, merge, GGUF,
draft repos) and `:variant` skip already apply. A fine-tune of another
organization's model that keeps its name (`jesdga/Qwen4-35B-A3B-Basalt`) is
not a release; one with its own name (`LumineResearch/Lumine2`) is. A blog post or press story
never creates a release: it is linked as a story instead. So a closed model
announced on a blog appears once OpenRouter lists it, usually the same day.
There is no LLM call: every spec is a field the API returned, and a spec the
API does not give stays null. The adapters attach a `modelRelease` facts
object to the item they already emit, so the feed costs no fetch.

| field                               | Hugging Face                                                                 | OpenRouter                                     |
| ----------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------- |
| `released_at`                       | `createdAt`                                                                  | `created`                                      |
| `license`                           | `cardData.license` (`license_name` when `other`), else the `license:` tag    | none                                           |
| `params`                            | `safetensors.total` (every tensor, so `Qwen4-35B-A3B` reads 57B)             | none                                           |
| `context_tokens`                    | none (filled from `config.json`, see "Context window and price")             | `context_length`                               |
| `price_in_per_m`, `price_out_per_m` | none                                                                         | `pricing.prompt`, `pricing.completion` x 1M    |
| `task`                              | `pipeline_tag`                                                               | `architecture.modality`                        |
| `description`                       | none                                                                         | `description`, clipped to 240 characters       |
| `reasoning`                         | none                                                                         | a level in a settings suffix, such as `(High)` |
| `benchmarks`                        | `cardData["model-index"]` results, only registry benchmarks (see Benchmarks) | none                                           |

`expand[]` on the Hugging Face list API replaces the default field set, so
`HF_MODEL_EXPAND` names every field the two HF adapters read, `likes`,
`downloads` and `trendingScore` included (a test holds the list). Measured
2026-12-11 over the six HF requests of a run: 78.6 KB of JSON by default,
122.0 KB expanded, of which `cardData` is 37.8 KB; it stays for
`license_name` (custom licenses read only `other` in the tags).

**Identity and dedupe.** `model_releases.key` is `hf:<org>/<repo>`
lowercased when weights are on Hugging Face, else `openrouter:<id>`. An open
model's OpenRouter listing names its repo in `hugging_face_id`, so the two
sources upsert one row. `kind` is derived, never stored: `open-weight` when
`weights_url` is set, else `api`. The upsert (migration 0090) keeps the
first name, family and org, keeps the earliest date, fills links, takes this
run's specs over stored ones and keeps a stored spec this run lacks, so a
replayed step leaves the same row. It runs as the `model-releases` step right
after `write-d1`, only when the `write` chain step runs, over every fetched
item (not only new ones), one D1 batch. A reasoning or settings suffix in
parentheses (`(High)`, `(Low)`, `(Max)`, `(Medium)`, `(Xhigh)`, `(Persistent)`,
the other effort words, `(Reasoning)`, `(Non-reasoning)`, a `… Fallback`
note, or a comma list of only these such as `(High, Default Fallback)`) is not
another model. A parenthesis that also holds anything else stays. `modelFamily` drops it, and
`GET /api/models` groups rows already stored under the unsuffixed name (the
upsert does not rewrite the first family) onto the earliest date. A
release lists that model once: the bare-named row's key and facts (else the
first row read), a fact it lacks from the others, the earliest date, and per
benchmark and source the best score (lowest where lower is better). A folded
key's `/models` page opens that entry. Compare, leaderboard and Pareto still
read stored rows. A different
size (`35B` and `72B`) stays its own model. `task_kind` on a release is the
modality `task` states, and only when every model that states one agrees:
`text` is `llm`; `audio`, `tts`, `stt`, `image` and `video` when the task says
so; `decision` only when `task` or the name says decision. Empty or unknown
`task` is null. `kind=llm` (the same closed set) filters in SQL.

**Stories.** Not stored on the release. At read time a model joins the item
whose url is its `weights_url` or `api_url` (the unique url index), and that
item's story is itself or, when merged, `duplicate_of`, if published. So
the existing merge step (LLM + title) is what puts "Qwen4 released by Qwen on
Hugging Face" under the official Qwen4 story, and unmerges move it with no
release write. A rejected item adds no story and no importance. The merge
can be wrong (two "X by Y is trending on Hugging Face" items folded together),
so a story counts, for the link and for importance, only when its headline
(EN or VI) names the model's family, its name or its org as whole words
(`storyNamesModel`); a shared word such as "trending" or a bare number never
does. No link beats a wrong one.

After those, a release lists every other published story whose headline (EN
or VI) writes out its family or a model name (`modelNamePattern`), oldest
first, eight stories at most. The name must hold a letter and a digit
(`Qwen4`, `GPT-6.3 Astra`; never `Flash` or an org), its parts may be joined
any way (`Qwen 4`, `qwen-4`), and another version is not a match (`Qwen4` is
not in "Qwen 4.5"). Candidates are the published stories from a day before
the window to seven days after it, one indexed read of at most 2000 titles.
These stories add no importance, so the order of releases does not move.

**Benchmarks.** Scores live in one D1 table, `model_benchmarks`
(migration 0105): one row per `(release_id, benchmark, source)` with
`value`, `as_of` (the day it was measured, from the data, never the fetch
day), `url`, `source_model` (the name the source used) and `cost` (USD per
task, where the source states one). `BENCHMARKS` in
`worker/model-benchmarks/registry.ts` is the only list of benchmarks: id,
label, unit (`pct`, `elo`, `minutes`, `index`, `score`), direction,
category and each source's key. Three sources, each its own row, never
merged into one number:

- `card`: the `model-index` of a Hugging Face card, mapped to the registry
  by dataset name. A percent value must be 0 to 100; a value in (0, 1] is
  dropped as ambiguous. A dataset outside the registry is not stored.
- `epoch`: Epoch AI's benchmark hub, `https://epoch.ai/data/benchmark_data.zip`
  (CC BY 4.0, credit "Epoch AI, epoch.ai/benchmarks"), one request, unzipped
  in the Worker (`fflate`), only the registry's CSV files read. Epoch names a
  model by `model_group` in `model_metadata.csv`; a settings variant
  (`_max`, `_high`) is the same model, so the best row of a group counts.
- `aa`: Artificial Analysis, only when the optional `AA_API_KEY` Worker
  secret is set (header `x-api-key`, `/api/v2/language/models/free`,
  following `pagination.has_more`, eight pages at most); no request and no
  write when it is empty. Never scraped from HTML. The free body states the
  Intelligence Index, the capability indexes and input/output prices. A
  per-benchmark field such as `gpqa` is read when a response still has it.
  The Intelligence Index is its own benchmark (`aa_intelligence`), not
  Epoch's ECI. A model AA names that matches no stored model (same lab and
  squashed name) is inserted as `aa:<lab>/<name>` with AA's date, prices and
  page, so it joins the timeline on that run; a model already stored is left
  as it is, including its price. LMArena is not read.

The `model-benchmarks` ingest step (`worker/ingest/model-benchmarks.ts`)
runs at the end of `collectModelReleases`. Epoch is downloaded at most once
every 23 hours (`benchmark_sync.fetched_at`), so the first run after a
deploy backfills every stored model from the full zip and the next ones
only check the clock. Every source row is kept in `benchmark_source_rows`
(source model, org, value, as_of, url, matched or not), so a model added
later is matched from D1 with no refetch and the unmatched ones can be
audited (`WHERE matches = 0`). Only changed rows are written: a second run
with the same zip writes 0 rows, and a failed download keeps what is
stored. The step records `N written` and "M models matched, K source models
unmatched" in the run steps.

Matching is `modelIdentity(org, name)` (lab id plus the name squashed to
letters and digits), exact only. A dated snapshot (`Gemini 1.5 Pro (Sept
2024)`) or a model D1 has no row for stays unmatched on purpose. One source
row can match several stored rows (the listing and its history rows). Measured on
2026-12-14 against the real zip and the 1388 production models: 14
benchmarks, 1553 source rows, 443 source models, 294 matched (66.4%); 294 of
1388 stored models (21.2%) have an Epoch score, 143 of 204 flagship models (70%).

`GET /api/models` rows carry `scores`. The old `benchmarks` field
(`{dataset, metric, value}`, at most 12) stays for the shipped iOS app,
which decodes it; `legacyBenchmarks()` derives it from `scores` in one place
(one entry per benchmark from the first of epoch, aa, card; `metric` is the
source name). The iOS lane moves to `scores` and then deletes it. The
app's release screen leaves out a spec or a section a model never
published (Compare still reads "not published").

The web lists each release on `/models` as one row (logo, name, lab, kind
and at most three facts from `releaseFacts` in `src/lib/model-row.ts`: top
leaderboard score, parameter range, context, price, model count, task, in
that order, whichever the sources fill), with an optional context window
filter (`ctx=128k|200k|1m`, sent as `ctx_min`; shown once
`MIN_KNOWN_CONTEXT` models state a window, the app's rule). Each row opens
`/models/<source>/<org>/<name>` (the model key with its colon as a slash,
`src/lib/model-path.ts`): the model's links, specs, siblings in its
release, scores in a table per category with source badge and as-of date,
its place among the leaders of its first leaderboard benchmark
(`getModelDetail` in `src/lib/model-detail.ts`, which reads the listing's
own query) and the stories that cover it. The model page is edge-cached by
locale like a story page (`MODEL_SSR_PATH`). Two more pages read the
scores: `/models/compare?ids=a,b,c,d` (aligned
table, best in bold, a bar chart) and `/models/benchmarks/<id>` (ranked
bar chart, leaderboard table, score-against-cost chart). Charts are plain
SVG, one fixed colour per lab (`src/lib/lab-colors.ts`), with a table
fallback. The frontier is `paretoFrontier` in
`worker/model-benchmarks/chart.ts`: sort by cost, keep a model only when
its score beats every cheaper one; equal cost and score are all kept.
The cost axis is `cost_per_task` where a source states it (ARC-AGI-2 today)
or the listed price per 1M tokens (input and output blended 3:1). Prices
come from OpenRouter or AnyRouter for the models those catalogs list (see
"Context window and price"), so the price view covers 136 of 1388 models,
and the old Epoch history stays empty.

**AnyRouter page.** `anyrouter_id` (migration 0102) is the id AnyRouter's
public catalog (`GET https://anyrouter.dev/api/v1/models`) lists a model
under; AnyRouter uses OpenRouter's id space. The `model-anyrouter` ingest
step (`worker/model-releases/anyrouter.ts`) runs after `model-releases`,
reads each stored model's id (the part of `openrouter:<id>` after the colon,
else the path of its `openrouter.ai` page, else the `org/name` of an `hf:`
or `epoch:` key) and fetches the catalog once per run, with a 15 s timeout
and only when such a model exists. The match is exact, then lowercase, then
with punctuation dropped on both sides, since Epoch AI squashes its ids
(`epoch:google/gemini4neon` is `google/gemini-4-neon`). That last step
answers only when one catalog id squashes to the form, and org and name must
both match, so there is no partial or fuzzy match. On 2026-12-13 it linked 87
of 204 flagship models, against 1 for the exact match alone. Only changed rows are written, and a model the
catalog no longer lists is cleared. A failed or empty catalog logs a warning and writes
nothing, so the stored ids stay and no pipeline error is filed. `/api/models` gives each model
`anyrouter_url` (`https://anyrouter.dev/model/<id>`, null when unlisted); a
request never reaches AnyRouter. The web `/models` list and the app's release
screen show an "AnyRouter" link only when it is set. A link is not a ranking
input and changes no score.

**Context window and price.** Only a new OpenRouter listing stated them, so on
2026-12-14 production had a window and a price for 1 of 1388 models, and the
other 1267 are Epoch AI history rows no listing names. The `model-specs` step
(`worker/model-releases/model-specs.ts`, after `model-anyrouter`) fills what
is still null, in this order, and the first source to state a value keeps it
(each `UPDATE` repeats `IS NULL` in its WHERE, so a rerun writes nothing and
the OpenRouter listing's own upsert is never undone):

1. **OpenRouter's catalog** (`GET https://openrouter.ai/api/v1/models`, one
   request, no key): `context_length`, and the base `pricing.prompt` and
   `completion` per token x 1M (an `overrides` tier above a prompt size is
   ignored; a pair of zeros or a negative price is not a price). Prices come
   only from here. A model matches by the repo in `hugging_face_id` (a `hf:`
   key), the id AnyRouter linked, the id its key spells (the squash rule of
   AnyRouter, unique ids only), or the same lab by `modelIdentity` (`mistral`
   is `mistralai`) and the same name with only letters and digits. An entry
   whose name differs by a plus sign never matches (Epoch's key for "Command A+"
   squashes to "Command A"'s). There is no partial or fuzzy match; models no
   entry names are counted as unmatched.
2. **AnyRouter's catalog** (the one `model-anyrouter` reads, fetched again in
   this step because a step result is not shared): the same match, window only.
   AnyRouter's `context_length` is the longest window of any backend it routes
   to (GPT-4o reads 1,048,576, OpenAI states 128,000), so it counts only when
   more than half of the backends that state a window state that one. Its
   prices are never read: `pricing` adds its margin (Claude Fable 5 is 11
   there, 10 at OpenRouter) or is 0 on a free tier, and `list_pricing` is
   wrong for some labs (Gemini 4 Carbon reads 2/10, Google lists 4/20; GPT-5
   Pro reads 12/96, OpenAI lists 15/120).
3. **The repo's `config.json`** for a model with a Hugging Face
   `weights_url` (`https://huggingface.co/<repo>/resolve/main/config.json`):
   `max_position_embeddings` of the config or its `text_config` / `llm_config`,
   or `rope_scaling.original_max_position_embeddings` x `factor` when that is
   longer (a Llama 3 config already holds the scaled 131072, so 8192 x 8 never
   lowers it). Ten repos a run at most, newest first; a repo is asked once
   (`config_checked_at`, written whether or not it gave a window, so a gated
   repo or a music or image model is not asked every run) and again after 30
   days. A 429, a 5xx or a network error is not recorded and ends the run's
   reads. A repo with a window is never asked again. An encoder or embedding
   model states its own limit (NASA's BERT reads 514), which is that model's
   input length, not a chat window.

The two catalogs (0.9 MB and 3.4 MB) are fetched only when a row that still
lacks a window or price has not been looked up in them for a day
(`catalog_checked_at`, `CATALOG_RECHECK_SEC`). About 1,250 rows stay empty
for good, so without it every 30-minute run would fetch and parse both; with
it they cost one fetch a day, and a new model is looked up on the next run.

`context_source` (`anyrouter`, `openrouter`, `hf-config`) says where a filled
window came from; NULL beside a value means the OpenRouter listing wrote it
(migration 0107). A price is OpenRouter's listed price: the lab's own for a
closed model (checked for OpenAI, Anthropic, Google and Z.ai), a host's for an
open one (DeepSeek-V4-Pro reads 0.83 input there, DeepSeek's page lists less).
The run's steps record `N missing; openrouter M matched, K unmatched, ...`.

Cost: at steady state about 1250 models stay empty for good (Epoch's older and
non-text rows), so every run makes one OpenRouter request (0.9 MB) and one
AnyRouter request (3.4 MB, a second one beside `model-anyrouter`'s) and parses
both, whether or not anything changes; the step is skipped only when no stored
model lacks a window or a price. Config requests are at most ten a run, and
D1 writes only rows that change, so a second run writes nothing.

Measured on 2026-12-14 with the real code over the live catalogs and Hugging
Face, on an in-memory copy of the 1388 production models (15 runs, 107 config
requests: 83 answered 200, 13 gated, 11 missing), share of models with a value:

| set                | window before | window after | price before | price after |
| ------------------ | ------------- | ------------ | ------------ | ----------- |
| all 1388           | 1 (0.1%)      | 221 (15.9%)  | 1 (0.1%)     | 136 (9.8%)  |
| released last 90 d | 1 of 70       | 32 (45.7%)   | 1 of 70      | 26 (37.1%)  |
| flagship, 237      | 1 (0.4%)      | 106 (44.7%)  | 1 (0.4%)     | 83 (35.0%)  |

Windows by source: OpenRouter 135, AnyRouter 28, config 57; prices:
OpenRouter 135. OpenRouter named 135 of the 1387 models still empty, AnyRouter
40 more (28 with a window most of its backends agree on). Most of the 70
releases of the last 90 days that stay empty are image, voice, video and music
models, which have no window. Spot-checked against the labs' own pages: GPT-5
(400,000; $1.25 and $10), GPT-4o (128,000; $2.50 and $10), GPT-4.1
(1,047,576; $2 and $8), GPT-5.5 (1,050,000; $5 and $30), GLM-5.1 (204,800 for
the page's 200K; $1.40 and $4.40), Claude Fable 5.2 ($8 and $40), Claude Opus
5.5 ($4 and $20), Claude Opus 4 ($15 and $75, 200K), and three config windows
(Nanbeige4.3-3B 524,288, Hy3 262,144, Solar Open 100B 131,072) against their
cards. One was wrong and is now guarded: "Command A+" took Command A's 256,000
(Cohere lists 128,000).

**Official post.** `announcement_url` (migration 0103) is the lab's own
release post, shown as "Lab announcement" ("Bài công bố") on `/models` and
in the app. It
is filled by the `model-announcements` ingest step
(`worker/model-releases/announcements.ts`), after `model-anyrouter`, for
models that have none: first the model's `source_url` (Epoch's link) when
its host is one of the official hosts of that model's lab (`LAB_POST_HOSTS`,
by `labId`; `huggingface.co/blog/<lab>/...`; for a lab with no entry, a host
named after it, such as `elevenlabs.io`), else the earliest stored item, not
rejected, on those hosts whose title writes out the model or family name
(`modelNamePattern`) and that came out from one day before the release to two
weeks after. An arXiv paper, a GitHub repo, a Hugging Face model card, a bare
host or another lab's page is never an announcement. No web search and no
model call is made; Hugging Face model cards and OpenRouter give no post link.
A stored value is never replaced, so a rerun writes nothing once every
findable model has one; a model with none is tried again for 200 days after
its release. A dry run over a copy of production on 2026-12-14 found a post
for 608 of 1388 models, 605 from `source_url` and 3 from stored items. It
is not a ranking input.

The picture on that post is `announcement_image_url` (migration 0115), the
page's `og:image` and nothing else. The same ingest step reads the
announcement page once (at most 20 a run, from the 200 newest still missing
one). The image counts only when the fetch lands on that announcement and the
page names it as `og:image`. A redirect to another page, an `<img>` that is
not the `og:image`, or a story thumbnail does not. The file may live on a
CDN; the bytes are not copied into R2. A failed fetch or a page with no image
leaves the column NULL and the step still succeeds. A row that already holds
a URL is not written again, so a replay does not write when the URL is
unchanged. The model page and the app show the picture and credit the
announcement URL. Null omits the picture.

**X post.** `x_post_url` is one post already stored as an item (the X ingest),
not a call to the X API. The item's URL must be a status on x.com
(`twitter.com` is linked as `https://x.com/<handle>/status/<id>`). A CDN host
(`pbs.twimg.com`, `video.twimg.com`, any `twimg.com` host) is never the link.
The title must name the model by `storyNamesModel` on the model's name and
family. A post that only names the lab does not. One post is enough: the
model's own name beats the family, then a higher importance, then the shorter
title. Posts are taken from a day before the release to a week after, the
same window as related stories. Null omits the row. It is not a ranking input.

**Logos.** `logo` is the first that exists of: (1) a curated mark of a
major lab (OpenAI, Anthropic, Google/DeepMind, Meta, Mistral, xAI, DeepSeek,
Alibaba/Qwen, Microsoft, NVIDIA, Cohere, Moonshot, Zhipu/Z.AI, MiniMax,
ByteDance, Tencent, Apple, Thinking Machines from AnyRouter's mark set;
Amazon, AI21, Reka, IBM, Stability and Black Forest Labs from their Hugging
Face organization avatar), a 168 px PNG we serve from
`/media/providers/<lab>-v1.png` (`scripts/render-model-logos.sh`; a mark
change gets a new file name). Every spelling a lab goes by is an alias, the
Hugging Face id and the OpenRouter display name alike (`ai21labs` and `AI21`). Organization names are matched by `orgKey`
(lowercase letters and digits), so `Z.AI`, `z-ai` and `zai-org` are one lab.
(2) The organization's Hugging Face avatar, resolved by the
`model-org-avatars` ingest step (migration 0100, `hf_org_avatars`): at most 20
organizations a run, only those of Hugging Face models released in the last 30
days with no curated mark, a miss (not an organization, a 404) stored as NULL,
each row asked again after 14 days. A Hugging Face failure writes nothing and
ends the step, and an app request never reaches Hugging Face. (3) null: an
API-only model of an organization with no curated mark (OpenRouter lists no
Hugging Face id for it) shows the monogram. A logo is not a ranking input and
changes no score.

**Grouping and order.** Models of one family (`modelFamily`: the name before
its first size or build word, `Qwen4-35B-A3B` is `Qwen4`) from one
organization on one audience-zone day are one release. Order: newest day,
then highest importance (the scorer's `llm_importance` of the items and
stories, null last), then latest, then id. Paging: see "History and paging" below.

**API contract (`GET /api/models`, for the iOS app).** Same locale rules as
`/api/feed`: `lang` `en` or `vi`, a bare request reads the cookie or
`Accept-Language` and is `private, no-store`, an explicit `lang` is
public (`max-age=300`), an invalid one is a 400. ETag supported. Body:

```ts
{
  lang: "en" | "vi";
  days: number | null; // null for a history page
  before: string | null;
  benchmark_defs: {
    id: string;
    label: string; // English in both languages
    unit: "pct" | "elo" | "minutes" | "index" | "score";
    higher_is_better: boolean;
    category: "reasoning" | "coding" | "agentic" | "math" | "knowledge" | "multimodal";
    leaderboard: boolean; // Epoch feeds it, so a leaderboard page exists
  }
  []; // the registry, so a client never hard-codes a benchmark
  benchmark_sources: Record<"card" | "epoch" | "aa", {
    name: string;
    url: string | null;
    license: string | null;
    license_url: string | null;
  }>; // show name (and license, when set) next to a score
  filter: "all" | "upstream" | "flagship";
  criteria: {
    // the filters applied, invalid values dropped
    labs: string[];
    weights: "open" | "closed" | null;
    ctx_min: number | null;
    ctx_max: number | null;
    params_min: number | null;
    params_max: number | null;
  };
  facets: {
    // first page only (no `before`, no `days`), else null
    labs: { key: string; name: string; count: number }[];
    weights: { open: number; closed: number };
    params: { known: number; min: number | null; max: number | null }; // billions
    context: { known: number; min: number | null; max: number | null }; // tokens
  } | null;
  next_before: string | null; // the next page's before; null at the end
  credit: {
    name: string;
    url: string;
    license: string;
    license_url: string;
  }
  available_langs: ["en", "vi"];
  releases: {
    id: string; // "2026-12-03:qwen/qwen4", stable
    family: string;
    org: string;
    logo: string | null; // https URL of a square mark of the org, null: draw a monogram
    date: string; // ICT day, YYYY-MM-DD
    released_at: number; // epoch seconds, earliest model
    kind: "open-weight" | "api";
    upstream: boolean;
    flagship: boolean;
    importance: number | null;
    models: {
      key: string;
      name: string;
      kind: "open-weight" | "api";
      released_at: number;
      license: string | null;
      params: number | null;
      context_tokens: number | null;
      price_in_per_m: number | null;
      price_out_per_m: number | null;
      task: string | null;
      weights_url: string | null;
      api_url: string | null;
      source_url: string | null; // the announcement or paper, from the history
      announcement_url: string | null; // the lab's own release post, null when none was found
      announcement_image_url: string | null; // og:image of announcement_url, null when none
      x_post_url: string | null; // one stored x.com post that names the model, null when none
      scores: {
        benchmark: string; // BenchmarkDefinition.id
        source: "card" | "epoch" | "aa";
        value: number;
        as_of: string; // YYYY-MM-DD, the day it was measured
        url: string | null;
        cost: number | null; // USD per task, when the source states it
      }
      []; // [] when no source has one; best source first per benchmark
      benchmarks: {
        // legacy, derived from scores, for shipped iOS builds; use scores
        dataset: string;
        metric: string;
        value: number;
      }
      [];
    }
    [];
    stories: {
      id: string;
      title: string;
      title_lang: "en" | "vi";
      path: string;
      published_at: number;
    }
    [];
  }
  [];
}
```

Every spec may be null. A story `id` opens with `GET /api/story/<id>`.
Paging back: pass `next_before` as `before`; null means no older history. Errors are the shared
bilingual JSON (`database_unavailable` 503, `query_failed` 500).

**Benchmark endpoints.** All read D1 only, return the `benchmark_defs` and
`benchmark_sources` above, are public (`max-age=300`) with an ETag, and
use the same errors plus `400 unknown_benchmark` and, for compare,
`400 ids_required` (fewer than two keys). `lab_colors` maps a lab id to
`{light, dark}` hex; each model carries `lab` (the key) and `lab_name`.

```ts
type ChartModel = { key: string; name: string; org: string; lab: string; lab_name: string; logo: string | null };

// GET /api/models/compare?ids=<key>,<key>[,<key>,<key>]  (4 at most, order kept)
{ models: ChartModel[]; lab_colors; benchmark_defs; benchmark_sources;
  rows: { benchmark: string; source: "card" | "epoch" | "aa";
          // one cell per model in models order, null when it has none
          cells: ({ value: number; as_of: string; url: string | null; best: boolean } | null)[] }[] }
// a row compares one source only; best is set when two or more cells have a value, ties all marked

// GET /api/models/leaderboard?benchmark=<id>[&source=epoch|aa|card][&limit=25]  (limit 1..100)
{ benchmark: BenchmarkDefinition; source; sources: { source; count: number }[]; total: number;
  lab_colors; benchmark_defs; benchmark_sources;
  entries: { rank: number; model: ChartModel; value: number; as_of: string; url: string | null }[] } // ties share a rank

// GET /api/models/pareto?benchmark=<id>[&source=][&x=cost_per_task|price_per_m]
{ benchmark: BenchmarkDefinition; source; x_kind: "cost_per_task" | "price_per_m"; x_kinds: string[];
  lab_colors; benchmark_defs; benchmark_sources;
  attractive: { x_max: number; y_min: number } | null; // medians; null under 4 points
  points: { model: ChartModel; x: number; y: number; as_of: string; url: string | null; frontier: boolean }[] } // cheapest first
```

**History and paging (migration 0101).** The timeline reaches back to
2020 with Epoch AI's "AI models" dataset (`all_ai_models.csv`,
https://epoch.ai/data/ai-models, CC BY 4.0, updated daily). Sources checked
and why this one: `plans/model-history-sources.md`. The
`agent backfill-models --since 2020-01-01` command downloads the CSV, reads
it (`model-releases/epoch.ts`), and posts 100 facts a call to
`POST /api/admin/models/backfill`, then pages
`POST /api/admin/models/reclassify` over every row. Both are idempotent: a
rerun writes the same values. A row is kept when its domain is language,
multimodal, vision, video, image generation, speech or audio; people can
use it (open weights, API or hosted; not unreleased or limited); it has a
link; it is not a quantized build; and it is either marked notable by Epoch
(notability criteria or frontier) or an upstream release of a company lab.
A fine-tune of another lab's model is kept only when notable. Its date is
Epoch's publication date at 12:00 UTC.

Identity: a row whose link is a Hugging Face repo takes that repo's `hf:`
key, so it is the listing's row. Otherwise the backfill matches a stored
model by lab and name (`modelIdentity`: `labId` from the logo aliases, the
name with only letters and digits, so `Llama 3.1-405B` by Meta AI is
`Llama-3.1-405B` by meta-llama) and writes under that key; else the key is
`epoch:<lab>/<name>`. The upsert keeps the earliest date, fills
`source_url` (the announcement), and never lowers `notable` or
`flagship`. The rebuilt table's CHECK accepts `source_url` as the only
link, and `open_weights` makes such a row `open-weight`.

Flags. `upstream` is `base_model IS NULL`: the ingest stores the
`base_model:finetune:` repo of another organization (a lab's own post-train
stays upstream), Epoch's `Base model` is stored only when it belongs to
another lab. `flagship` is `isFlagship` (`model-releases/lines.ts`): an
upstream model whose name is in its lab's line in `FLAGSHIP_LINES` (GPT and
o-series, Claude, Gemini and PaLM, Llama and Muse, Grok, DeepSeek V and R,
Qwen with Max or Plus or a large size, Mistral Large and Medium, Kimi K, GLM,
MiniMax M, Nova Pro, Command A, ERNIE, Hunyuan, Doubao Pro, Nemotron Ultra),
not a small tier (mini, nano, lite, Flash for Gemini, Haiku), and with a
stated size of 100B or more, or 60B or more when Epoch marks it notable. It
is computed at write time and by the reclassify pass, never per request; a
table edit reaches old rows on the next backfill run. The release carries
`upstream` (every model in it) and `flagship` (any model in it).

Filters. Besides `filter`, `GET /api/models` takes `labs` (comma separated
lab keys, several are OR), `weights` (`open` or `closed`, the same test as
`kind`), `ctx_min` and `ctx_max` (tokens), `params_min` and `params_max`
(billions of parameters). They combine with `filter` and with each other
(AND), and a value that does not parse is dropped. A lab key is `labId` of
the organization (`openai`, `google`, `zai`; an organization with no curated
lab is its own letters and digits), so `Google DeepMind, Google Research`
and `google` are one lab. A range matches only a model that states the spec:
one with no `params` or `context_tokens` is left out as soon as a bound on
it is set. Every filter is in the SQL's WHERE, before the day paging, so a
filtered page is never empty while an older match exists. The client sends
the same filters with `before=<next_before>` for the next page. `facets`
describe the whole history, not the current filter, so the sheet's counts do
not move while a reader picks. On 2026-12-14 production stated `context_tokens`
for 1 of 1388 models; the `model-specs` step (below) brings that to about 221,
and `facets.context.known` says how many are known. The rest, mostly Epoch's
older and non-text models, never pass a `ctx_*` bound. The app offers the
Context section from 20 known models (`ModelFacets.minKnownContext`), with
three floors (128K, 200K, 1M) that, over the 221 known values, keep 171, 139
and 82 models (77%, 63%, 37%).

Paging. Without `days`, `/api/models` returns one page of the history:
`filter` `all` | `upstream` | `flagship` applied in SQL, `limit`
releases (default 50, at most 100), `before` an exclusive ICT day. It reads
400 models newest first, groups them, and takes whole days until `limit`;
when the read hit 400 the oldest day read may be cut, so it waits for the
next page, unless it is the only day (the rest of that day is skipped).
`next_before` is the oldest day taken, null when no older matching row is
left, so a filtered page is never empty while history remains. With
`days` (1-14) the old window stays for `/models.xml` and shipped iOS
builds, which send `days=14`. The body carries `credit` (Epoch AI,
CC BY 4.0) and both apps show it under the list.

**Known gaps.** The history backfill folds an Epoch model into a stored
listing of the same lab and name, but a listing that first appears after its
`epoch:` row exists gets a row of its own, and a rerun does not fold the
two. The probation caps (2 items a run per source, newest first)
apply before the facts are read, so a family drop of eight repos shows its
newest two until the sources graduate. Organizations outside the five org
feeds appear only when they trend. Context windows of open models come only
from OpenRouter.

**Next to Papers.** The paper-of-the-day branch (`feat/paper-of-the-day`)
is the other custom feed. Shared: plural path names (`/papers`,
`/api/papers`; `/models`, `/api/models`), one loader per feed behind its
page and API, a load-error subject, a sitemap entry. Different, by design or
open:

- Entry point. Papers is a homepage topic chip that filters stories. A model
  release is not a story, and a "Models" chip would sit next to the existing
  Models category chip, so this feed is a page in the header and tab bar.
- API locale. `/api/papers` is language-neutral and carries both languages;
  `/api/models` takes `lang` like `/api/feed`, because its story titles are
  localized. The app sees both conventions until one is picked.
- RSS. `/models.xml` exists; Papers has none (`/papers.xml` would fit).

A shared custom-feed registry earns its place once both have landed and a
third is planned; until then each feed keeps its own constants.

### 9. Backfill

Up to 15 older published items missing summary or
score/tags, and up to 45 missing Vietnamese titles, get
re-fetched/scored/translated per run until the backlog drains.
The media part takes up to 15 published rows whose manifest is still the
0024 column default (`'[]'`, `UNCHECKED_MEDIA_SQL`), newest first. Every
fetch stores a versioned manifest, even an empty one when the page refused
the bot (openai.com 403, reuters.com 401) or offered only a logo, so each row
is fetched once and the queue moves on. A row ingest stored with a manifest
is not selected; ingest's enrich had its one fetch, except items past that
run's 20-fetch cap (`MAX_ENRICH_FETCHES`), which are never fetched.
The summary part (`buildMissingSummaryQuery`) takes up to 15 published rows
whose summary is empty or reads as cut off (`…`, `[…]`, "Read more"),
newest first, and only rows with `items.summary_checked_at` still NULL
(migration 0066). Each fetch sets that column, guarded on the column still
being NULL and the summary unchanged since the read, so a row is fetched
once whatever came back: a page that refuses the bot (reuters.com 401,
ft.com 403) and a teaser the page never improves (a techmeme permalink gives
only the og:image already stored) both leave the queue. There is no retry.
A summary another writer stores during the fetch keeps the row queued for
one fetch of its own.
**Picture retry.** Enrich runs the picture finder (`findItemMedia`: the
original source page, the article's og tags, and for an arXiv abstract the
first figure of its HTML rendition) once, when the story is new. A story whose
fetch failed then, or that the finder could not serve until a later release,
would stay imageless. After the legs above, `backfill-content` takes up to 8
(`IMAGE_RETRY_CAP`) published stories of the last 72 hours with an empty
`image_url` and `image_checked_version` (migration 0095) below
`IMAGE_FINDER_VERSION`, highest `rank_score` first, and runs the same finder
on each. The version is stored whatever came back, so a story is fetched once
per version and not on every run; raise `IMAGE_FINDER_VERSION` when the finder
gains a source or a filter. A picture found is stored only while `image_url`
is still empty. The run step reads `picture retry: found X of Y imageless
stories` when any were tried. It runs as its own durable step
(`backfill-content-images`); a failure there is logged and does not fail
`backfill-content`. A fetch that fails for a network reason counts as the
story's try for that version. `planBackfillUpdate` returns null when the write would
store what the row holds, so nothing is written or counted. Translation QA
is cleared only when the summary changed, not for a new picture.
Translate skips LLM only when explicit `source_lang='vi'` metadata marks a
native source, retries leftover items one-at-a-time after a batch fail, and
the VI UI hides the EN badge when the painted title is Vietnamese or
`title_vi` exists.

**English summary (`backfill-en-summary`, LLM).** `items.summary` is the
upstream text as fetched (RSS teaser, og:description) and stays raw: dedupe,
scoring, translation, QA and the TL;DR input read it. Readers see
`items.summary_en` (migration 0055), one fluent, neutral English summary of
one or two sentences of at most 200 characters written by `summarizeEnglish` (task `summarize`,
`ANYROUTER_TRANSLATE_MODEL` chain, 4 stories per call) from the same
stripped, clipped source the Vietnamese translator sees (`sentSource`), so
both languages carry the same facts. `worker/en-summary.ts` rejects output
over 200 characters, with more than two sentences, that only restates the
title, or with `[…]`, "Read more", a trailing ellipsis, links, counters, an unfinished
sentence, or a number the source lacks. Rejected rows are asked for once
more in the same step, each with a `fix` list of its reasons (temperature is
0, so an unchanged prompt repeats the answer), while at least 25 s of the
70 s budget is left. The prompt aims for 150 to 180 characters, says that
is 25 to 30 words, and asks the model to count words and cut the least
important detail past 30, since a list of specs is not a summary. On
2026-12-12 that wording cut first-pass answers over 200 characters on
deepseek-v4-flash from 36% to 15% and from 23% to 8% of 39 stories in two
runs, and raised the share that passed every check on the first try from
62% to 77% and from 72% to 85% (`plans/model-prompt-upgrade-2026-12.md`). An answer
still over the budget after that (the retry's, else the first) keeps its
leading whole sentences, at most two, within 200 characters
(`shortenOverBudget`), and is written when the shorter text passes every
check above, numbers and headline repeat included. Nothing is cut
mid-sentence: a first sentence over 200, or a kept sentence that only
restates the title, stays rejected. A row that still fails keeps the raw
text and stays queued. An explicit empty summary, which the prompt asks for when the text
has no fact beyond the title, is final: the step stores `summary_en = ''`.
A model counts as failed (and the chain moves on) only when it answers none
of the requested rows, so rejected rows no longer log `invalid_response` or
raise `llm-task-failing:summarize`. The step note names up to three rejected
rows (id prefix) with their reasons, or `missing` when the model returned no
row for one. A row whose summary strips to nothing (a bare byline such as
"By Jane Doe / Fortune.") never reaches the model: the step stores
`summary_en = ''` at its current revision, which `enSummarySql` treats as
absent and the queue skips until the source changes. Before this, one such
techmeme row was loaded again on each of 143 runs (2026-10-13 to 10-17);
it cost no model calls, since an empty source is dropped before the call,
but it held a queue slot and wrote "wrote 0/1" notes.
The translate query honours the same mark: `buildMissingTranslationQuery`
returns `en_no_text`, `translateInput` then sends the headline alone, and a
VI row with a title and no summary counts as done. Before, the raw text went
to the translator and a page tagline became the VI card summary (8c4408d9).
After 3 tries (`item_llm_tries`) a row that keeps failing the guard waits 6
hours between tries. `GET /api/admin/diagnostics` counts both kinds
(`stuck.enSummaryNoText`, `stuck.enSummaryOver24h`).
`summary_en_revision` stores the
`items.source_revision` it was written from; the 0023 trigger bumps that on
any title/summary change (re-ingest, backfill-content replacing a teaser,
admin push), so a stale rewrite stops showing and the row is queued again.
The write is guarded on that revision. The step runs after
backfill-content and before tldr/email/notify, so fresh stories ship with
it; it takes up to 24 English-source published rows per run, newest first.
Vietnamese-source rows get English from the VI→EN translation path instead.
The feed and story queries (`src/lib/en-copy-sql.ts`) then serve that stored
`lang = 'en'` translation as the English `title` and `summary` and keep the
Vietnamese original in `title_vi` and `summary_vi`; a missing English summary
stays empty and never shows the Vietnamese text. A row with no English
translation yet keeps the original columns.
Reader-facing queries (feed, story dialog and Markdown, mail content,
notify incl. Telegram and `facebook-en`) select `enSummarySql()`:
`summary_en` when current (an empty one is the no-text mark: it stays empty
and the card shows no summary, not the raw tagline), else raw `summary`. This
is an English-only fallback; the Vietnamese column never reads `summary_en`. Drain on demand
(a dry run still writes D1, sends nothing):
`pnpm --filter @aidr/web agent run --steps backfill-en-summary --force --wait`.

### 9b. Freshness check (shadow, `worker/ingest/freshness.ts`)

Runs after `review-submissions` and before `tldr`, as the `freshness` step,
when `FRESHNESS_CHECK = "shadow"` (wrangler.toml). Any other value records
`skipped: flag off`. It only writes `story_freshness` (migration 0076). Ranking,
the TL;DR, email and notify do not read it.

- **Candidates.** Top 10 published items by `rank_score` from the last 48h. An
  item checked under 6h ago keeps its row (counted as `cached`).
- **Bounds.** 3 checks at a time, 8s per HTTP call, no new check after 60s.
  A provider error goes into `errors_json`; the step never fails the run.
- **Providers** (`worker/freshness/providers.ts`). The article's own date from
  JSON-LD `datePublished` or `article:published_time`, read from the story URL
  or its first non-aggregator source. HN Algolia search over the last 48h.
  Firecrawl search when the `FIRECRAWL_API_KEY` secret is set (not yet set).
  Google News RSS is used only by `scripts/freshness-eval.ts`: its feed terms
  allow personal use only.
- **Verdict** (`worker/freshness/check.ts`, pure). A related hit shares at
  least 3 of the title's first 6 key terms.
  - `old_resurfaced`: the article's date is more than 7 days before our
    `published_at`.
  - `superseded`: a related hit newer than the story by over 1h has a
    follow-up cue (correction, retracts, denies, delays, reverses, scraps…)
    that the story's own title lacks.
  - `stale`: older than 3 days and no related hit in the last 48h.
  - `unknown`: no article date and every search provider failed.
  - otherwise `fresh`.
- **Trending.** `trending_sources` counts distinct outlets in 48h: the story
  URL, its `item_sources`, and related hits. Aggregators (Techmeme, X, HN,
  Reddit, Google) do not count, and syndicated copies with the same
  `-<8 hex>` path slug count once.

Read the verdicts with `pnpm --filter @aidr/web agent freshness [--limit N]`
(read-only SELECT); the run's step line shows the counts. Measure changes with
`pnpm exec tsx scripts/freshness-eval.ts --out <dir> [--no-gnews]` over the
live feed. On 59 top stories (Oct 23-26) with the Worker's providers
(`--no-gnews`) it took a median of 495ms per story and found 2
`old_resurfaced` and 2 `stale`, all four right by the article's own date, and
no `superseded`. 18 of 59 had no readable article date (403s, aggregator-only
stories). Trending with HN only tops out at 3 outlets; Google News reached 20.
Enforcement (demoting or
boosting) is not built; it waits for shadow data and the owner's thresholds.

### 9c. Summary lengths (LLM, `worker/summary-lengths/`)

Runs right after `backfill-en-summary`, as the `summary-lengths` step. It writes
two more versions of each published story's card summary, `very_short` and
`medium`, one row per story, language and length in `story_summaries`
(migration 0093). The card summary itself (`short`) stays in
`items.summary_en` and `translations.summary` and is never changed by this step.
`SUMMARY_LENGTHS_ENABLED` is `"1"`, so the site and the app serve the reader's
choice. The step writes the rows whatever the flag says. A missing version
falls back to `short` in the same language. Limits live in `src/lib/summary-length.ts`.

| Length                 | English                                             | Vietnamese                     |
| ---------------------- | --------------------------------------------------- | ------------------------------ |
| `very_short`           | 1 sentence, target 60 to 90, at most 100 characters | target 70 to 105, at most 120  |
| `short` (today's card) | at most 200                                         | at most 230                    |
| `medium`               | 2 to 4 sentences, target 280 to 380, at most 420    | target 320 to 440, at most 480 |

- **Targets.** Published English-source stories of the last 7 days that have a
  current English card summary. Stories of the last 48 hours first, then at
  most 8 older ones a run. A story is due when a version has no row, its
  `input_hash` changed (prompt version, title, card summary, source revision;
  Vietnamese adds the English version it translates), or its row was rejected,
  is 6 hours old and has under 3 attempts.
- **Calls.** Batches of 4 stories, at most 6 calls and 120 s a run. One English
  call (the title, the stripped source clipped at 1,200 characters and the card
  summary, on `ANYROUTER_TRANSLATE_MODEL`), then one Vietnamese call that
  translates the English versions with the house style and glossary. A story
  with no Vietnamese card summary gets no Vietnamese call. The model's text is
  fenced as untrusted data. A retry sends the stored reject reason as a `fix`.
- **Checks, one length at a time** (`parse.ts`): length and sentence limits, a
  finished sentence, Vietnamese at most 125% of the English of the same length,
  every number in the source (Vietnamese: in the English version), `very_short`
  shorter than the card summary, `medium` at least 1.4 times as long (else
  `no_more_facts`: the reader then sees `short`), not the headline again, no
  teaser or page chrome, the right language and the Vietnamese draft checks.
  One bad length never rejects the other. A rejected length is stored with
  `body = NULL` and its reason.
- **Fallback.** A reader whose chosen length has no row sees `short` in the
  same language, never the other language.
- **Dry run.** `pnpm --filter @aidr/web agent run --steps summary-lengths-preview --wait`
  builds and parses the first stories and writes nothing; the step line lists
  `<id>/<lang>/<length>=<verdict>`.
- **API.** While `SUMMARY_LENGTHS_ENABLED = "1"`, `GET /api/feed` carries
  `summary_very_short`, `summary_very_short_vi` and `summary_lengths_v` (a
  LEFT JOIN with `hidden_at` tested in the ON clause, so a hidden version or a
  story with no row stays in the feed with a null) and says so in
  `features.summaryLengths`; `GET /api/story/:id` also carries
  `summary_medium` and `summary_medium_vi`. Medium stays out of the feed to
  keep it under its 1 MB cap. With the flag off no key is sent. Email,
  Telegram, Facebook, RSS and share cards keep `short`.
- **Repairs from reports** (`summary-lengths/repair.ts`, run at the start of
  the step). Reports on a summary or its translation (`reader_reports`, target
  `summary` or `translation`) can rewrite or hide a version, and nothing
  else: never `rank_score`, the edition or a prompt. Readers are counted by
  distinct reporter hash.
  - Two reporters on the same story, language and length within 48 hours
    rewrite a `very_short` or `medium` version once, with the report reasons
    as the `fix` list. The rewrite sets `repaired_at` and marks those reports
    `acted`; it passes the same checks as the first write.
  - An English `short`: `items.summary_en_revision` is set to NULL once, so
    `backfill-en-summary` writes it again. A Vietnamese `short`: the stored
    translation recheck takes the item even when the draft check finds nothing
    (`reportedTranslationIds`), and keeps the new text only if it has no
    issue. That recheck is once for each item (`translation_rechecks`); an
    item rechecked before the reports is escalated instead.
  - Two more reporters after a rewrite set `hidden_at`, and readers get
    `short`. Any report on a `short` after its rewrite, and a hide, set the
    reports' status to `escalated`.
  - At most 20 repairs a day (rewrites plus short summaries sent back). The
    21st waits for the next day. Notes and rows are pruned by
    `pruneReaderReports`.
  - `POST /api/admin/summaries/regenerate` with
    `{ item_id, lang, length: "very_short" | "medium" }` rewrites one version
    under the same bounds: 404 with no row, 409 once `repaired_at` is set, 429
    when the day's 20 are used.
- **Cost.** About 60 calls and 126K tokens a day on 120 stories, under a tenth
  of the day's tokens. Repairs add at most 20 rewrites a day.

### 10. TL;DR (LLM)

Every run (30 minutes).

- Generate today's **local** snapshot (`Asia/Ho_Chi_Minh` date key —
  same identity the Telegram digest looks up for once-per-local-day
  send) if missing, thin, EN-only (`bullets_vi` empty), or
  **English-only `bullets_vi` while `title_vi` now exists**.
- Otherwise refresh a useful bilingual snapshot when the last write is
  older than 3 hours.
- Content is always the top 16 items of the **rolling last 24h** by
  rank (not ICT calendar-day-so-far), after `selectEdition`
  (`worker/digest/select.ts`) → up to 16 EN bullets + 16
  independently-restated VI bullets, each linked to its `item_id`.
- `selectEdition` is the top-list family cap (5 of 16 per family) with
  importance deciding what the cap may cut. It reorders only the top 32
  rows (`CONTENTION_DEPTH` × 16); deeper rows lost on rank (age, quality),
  not on the cap (on 2026-10-14 an 8.5 sat at #110, a day old). Over the
  rank-ordered pool, each step taking only what the earlier ones left:
  1. The top 32, importance ≥ 5, in rank order, 5 per family. An
     importance-8+ row the cap would cut takes a 6th slot for its family
     (`EDITION_TOP_TIER_LIFT` = 1). Slots for the 8+ rows are held back
     before the walk, so each comes off the edition's lowest-ranked other
     story of any family (an 8+ row can push out its own family's tail
     pick when that is the lowest), and a lifted 6th slot never costs its
     family a higher-ranked pick. A held slot
     its 8+ row could not use (the family reached 6 first) goes to the
     next importance-5+ row in the top 32.
  2. The rest of the pool in rank order, 5 per family.
  3. Anything left, in rank order, so the edition is never short.
     So a story under importance 5 makes the edition only when the top 32 has
     nothing stronger within the cap, and one family holds at most 6 of 16
     unless the pool has too few other families to fill the edition (step 3,
     as `pickDiverse` backfills). An 8+ row in the top 32 is cut only when its
     family already holds 6 higher-ranked picks (or the top 32 hold more than
     16 of them).
     Why, measured on the editions of 2026-10-09 to 10-16 (replay on the
     current `rank_score`, SELECT only): the marketbrief/huggingnews pair
     carries 37% of published stories and most model-release headlines, and
     held 5 of 16 on 6 of the 8 days; `pickDiverse` then filled the tail with
     importance-4 HN rows (a $15M maths grant at #14, a Nikon contest
     disqualification) while importance-8 rows were cut (Gemini 4 Argon's
     safety report at #26 on 10-15). The replay removes every sub-5 pick
     (6 → 0 over 8 days) and adds two 8+ stories (Broadcom's $42B loan to
     Anthropic on 10-13, the Argon report on 10-15). Every swap replaces a
     sub-5 story. The aggregator family reaches 6 of 16 once (10-15). The
     same day keeps Black Forest Labs' open 5.6B image model (#10, 7.9): an
     earlier draft let 8+ rows claim family slots first, and the Argon report
     cost it its place.
- Homepage thumbs and the story dialog need those ids. If the model
  pastes `[hex]` into the bullet text instead of (or besides)
  `item_ids`, parse recovers the ids and strips the citation.
- Each bullet is a short digest (~2 sentences / 180–240 characters),
  not a headline and not a paragraph. The homepage clamps overflow to
  2 lines and sizes the thumbnail to that row.
- `generateTldr` cuts the closing sentence of an EN bullet that shares under a
  quarter of its content words with the cited items' title and summary
  (`groundTldrBullets`, `worker/tldr-grounding.ts`), and the closing sentence
  of the VI bullet citing the same items when it has as many sentences. The
  prompt asks for two sentences, so a headline-only source got an invented one
  ("The move targets both cyber defense and crisis handling."). 9 of 55
  bullets over 2026-12-09 to 12-12 would be cut, 5 of them checked against
  their sources. `review/digest.ts` fails `voice` on the same sentence and
  accepts a one-sentence bullet of 80 characters or more. A VI bullet over
  270 characters is flagged for the repair call.
- `generateTldr` checks each `bullets_vi` entry against its cited items
  (`tldrBulletIssues`: knowledge-rule calques and wrong magnitude words)
  and sends the flagged bullets through one short repair call on the
  translate chain when ≥ 30s of the TL;DR budget is left. A fixed bullet
  is kept only when it has fewer issues; any failure keeps the originals.
- If the LLM returns no bullets or a thin digest (fewer than
  min(8, item count), at least 2 when there are 2+ stories), a
  title-fallback snapshot is persisted (EN from item titles; VI from
  `title_vi` or the English title if no translation — never invented
  prose), with `fallback = 1` (0061).
- A refresh that degrades to that title fallback never replaces a useful
  model digest already stored for the date: `fallback = 0`, and not thin,
  EN-only or English in VI (those refresh every run, so keeping them would
  retry every run). The model digest stays, only `created_at` moves, so the
  retry waits 3 hours as it would after storing headlines. The step
  records action `kept`, reason `kept model digest: LLM thin (<error>)`,
  which the system page shows as degraded. Rows
  from before 0061 have `fallback` NULL and are replaced. Only ingest and
  admin regenerate write the bullets, so `fallback` describes what they stored.
  From 2026-10-07 to 10-14, 4 of 6 title-fallback writes replaced a model
  digest; on 10-09 the email, both Telegram channels and Facebook sent the
  headlines.
- If the LLM digest is useful in count but `bullets_vi` has no
  Vietnamese diacritics and `title_vi` exists, keep the EN bullets and
  replace VI with the `title_vi` fallback — never persist raw English
  titles as `bullets_vi` once translations exist.
- Empty results are never persisted.
- The homepage also synthesizes a last-24h title-fallback at read time
  when the stored snapshot is thin _or_ English-only in VI while
  `title_vi` exists. It only displays it and never writes
  `tldr_snapshots`; ingest owns the row and repairs it under the rules
  above. Before 2026-10-14 it persisted the rebuild, which rewrote the
  row on every view when the rebuild matched the stored bullets, marked a
  model EN digest `fallback = 1`, and stored a rebuild of an earlier
  day's snapshot under today's date.
- UI shows 8 by default (user preference 8/12/16).

### 10a. Story cards (LLM, `worker/story-cards/`)

Runs right after `tldr`, as the `story-cards` step. It writes what the brief
shows for each of its stories: a short headline, a summary that adds to it,
optional extra detail (`more`) and up to four key facts (`value`, `label`), one
row per story and language in `story_cards` (migration 0125).

- **Targets.** The lead story (`item_ids[0]`) of each bullet of the newest
  `tldr_snapshots` row, both languages, at most 16.
- **Written once.** A row with a headline is never written again, not when the
  source, the translation or the brief changes. A rejected answer is stored
  with `headline = NULL` and its reason, and is asked for again after 55
  minutes, at most 3 times in all.
- **Calls.** One call writes both languages for a batch of 4 stories, so at
  most 4 calls a run, within 120 s. It asks only for the languages still
  missing. It uses `ANYROUTER_TRANSLATE_MODEL` and the Vietnamese house style;
  `llm_calls.task` is `story-card`. The input is the two titles, the stripped
  source clipped at 1,200 characters, the brief's own sentence in each language
  and up to 4 source quotes of 240 characters, all fenced as untrusted data. A
  retry sends the stored reject reason as a `fix`, and the English card when
  only Vietnamese is missing. When no model answers, no try is used up.
- **Limits.** `headline` at most 70 characters in English and 80 in Vietnamese;
  `summary` one or two sentences, at most 200; `more` one or two sentences, at
  most 260, or null; `value` at most 16, with a digit in it; `label` at most 40.
- **Checks, one language at a time** (`parse.ts`): the limits (a long summary
  is first cut back to the sentences that fit), a finished sentence, the
  summary is not the headline again, no teaser, question, page chrome or hype
  word, the right language, every number stated in the input (`unsourcedNumbers`,
  the check of §9c; Vietnamese also accepts "4.800" for "$4.8K" and "tháng 5"
  for "May"), and the Vietnamese draft checks. One language never rejects the
  other. A fact that fails is dropped and the card stays.
- **Figures only** (`src/lib/card-facts.ts`, run when a card is written and
  again when it is served): a fact's value is a number, an amount, a date or a
  change, so a name ("Opus 5.6") and a year alone are dropped, and English text
  gets a decimal point ("1,8" becomes "1.8").
- **Dry run.** `pnpm --filter @aidr/web agent run --steps story-cards-preview --wait`
  writes nothing; the step line lists `<id>/<lang>=<verdict>`.
- **API.** `GET /api/feed` and the homepage carry `briefCards`, keyed by the
  lead story's id: `text` by language (only the one in `lang`, both with no
  `lang`) and `sources` (`kind`, `author`, `url`), oldest first, at most 20. A
  lead with no card has an empty `text`, never the other language. It rides in
  the feed's own D1 batch and reads only the brief's stories. A search,
  `history=1` and `before` carry no cards.

### 10b. Weekly edition (LLM)

`worker/weekly.ts`, step `weekly` (after `tldr`), table `weekly_snapshots`
(0056). Pure week rules: `src/lib/week.ts`.

- **Key.** The ISO week (`YYYY-Www`, Monday..Sunday) of audience-zone dates:
  the same seven days as the `tldr_snapshots` rows and `/date/` pages. The
  first run after Monday 00:00 ICT builds the week that just closed.
  `issue` counts weeks from `WEEKLY_FIRST_WEEK` (2026-W40 = issue 1), never
  from a row count.
- **Gate (cheap).** One `SELECT` over the last 4 closed weeks
  (`WEEKLY_BACKFILL_WEEKS`, from the first issue on); the oldest week that
  needs work is built, at most one per run, so a late deploy or a failed
  Monday never skips an issue. Per week: no row → build; a complete row (LLM
  copy, `intro_vi` and `stories_vi` set) → skip; a `fallback` or
  English-only row → retry at most every 6h (`WEEKLY_RETRY_MS`). A week
  with no stories makes no LLM call and the next week is tried. A retry
  whose LLM fails never overwrites a real edition with title lines; it only
  bumps `updated_at`, so the next retry waits another 6h.
- **Candidates.** Every published story a daily edition of that week cited
  (merged duplicates mapped to `duplicate_of`), plus the week's top 60
  uncited stories by `llm_importance`.
- **Rank.** Not stored `rank_score`: it decays 36h and freezes at 72h, so a
  Monday build would favour the weekend. `weeklyScore` is
  `rankScoreWithoutBreaking` at age zero (importance, quality, reader
  points/comments via `rowRankSignals` — an aggregator's author/tweet counts
  never count, as in §7 — and net votes), × (1 + 0.25 per day in a daily edition, max 3), × 1.15 for a
  top-3 spot. Then `pickDiverse` caps source families; top 10.
- **Copy.** One bilingual call on the TL;DR chain (`ANYROUTER_TLDR_MODEL`,
  VI house style + glossary): `intro_en`/`intro_vi` (2–3 sentences) and one
  sentence per story per language. A VI line without diacritics is dropped.
  Up to two passes over the chain inside one 200s budget (a second pass
  needs 30s left), with a 35s first-token cap (`TRANSLATE_FIRST_TOKEN_MS`).
  An exhausted chain (`isProviderFailure`) is a warn, not an error: the
  title fallback is stored with a reason that has no failure words, so
  `health.ts` raises no `step-failed`; the gate retries it in 6h. Any other
  error is logged as an error and does raise `step-failed`.
- **Languages never fall back.** EN falls back to the item title. VI falls
  back to `title_vi` only; a story with neither has no VI line and is left
  out of the VI page. No model copy at all → title lines with `fallback = 1`.
  Nothing is persisted without at least one EN story.
- **In-progress week (provisional).** Until Sunday midnight ICT, the week in
  progress is served at the same `/week/YYYY-Www` URL as a provisional
  edition (`provisional: true`). It ranks the live window with the closed
  rules — `loadRangeCandidates` and `rankWeeklyCandidates` over
  `start_date..today`, re-scored on every view, no model copy at all:
  title fallback lines only, no intro, no `weekly_snapshots` row is
  written, and nothing is predicted beyond the data. The page carries a
  pulsing "In progress" marker and caches for 5 minutes so the ranking
  stays current; a language with no lines 404s, the same rule as a closed
  fallback edition. The URL upgrades to
  the stored §10b edition once the week closes (snapshot wins at read
  time). The Markdown twin and `GET /api/week/<week>` serve the same
  provisional edition through the same read, with a `provisional: true`
  marker in the API JSON and a banner line in the Markdown; the weekly
  video script (`videos/daily-news/scripts/fetch-week.mjs`) refuses a
  provisional edition unless it is passed `--force`. The sitemap does
  not list the provisional page.
- **The Monday gap.** The week closes at Monday 00:00 ICT and the `weekly`
  step writes its snapshot a few minutes later (W50: 17:15Z). Until the row
  exists, the week that just closed (`lastClosedWeek`, and only that one) is
  served as a provisional edition over its full `start_date..end_date`, with
  the open week's 5-minute cache so the snapshot replaces it quickly. Older
  weeks with no row stay 404. The snapshot always wins at read time.
- **Surfaces.** `/week/YYYY-Www` (newspaper layout; 404 for a malformed
  or pre-launch week; a language with no stories 404s in that language;
  the in-progress week renders the provisional edition), `/weeks` index
  (with a provisional row for the open week), `/week/YYYY-Www.md`, and
  language-neutral JSON `GET /api/week/YYYY-Www` (both languages in
  separate fields; read by the weekly video,
  `videos/daily-news/scripts/fetch-week.mjs`). Day pages link to their
  week only when its row exists. Cache: explicit `?lang=` is public, the
  newest week caches 5 minutes, older weeks a day.
- **No delivery yet.** The weekly edition is not emailed, posted to
  Telegram or Facebook; it is a page (and a video script, rendered by hand).

### 10c. Rolling weekly digest (LLM)

`worker/weekly-digest.ts`, table `weekly_digests` (0060), one row per
`end_date`. Weekly email subscribers pick a weekday (§11); the mail on
local date D covers D-7..D-1. Built in the ingest `weekly` step after the
ISO-week edition, only when that step made no LLM call this run (one call
per run at most), for the window ending yesterday in the audience zone, and
only when a confirmed weekly subscriber has today's weekday. A window that
ends on a Sunday is the §10b edition and is never rebuilt here. Candidates,
ranking and copy are the §10b machinery over the date range
(`loadRangeCandidates`, `rankWeeklyCandidates`, `generateWeeklyCopy`,
`composeWeeklyLines`): cited stories plus the window's strongest uncited
ones, `weeklyScore`, `pickDiverse`, top 10, one bilingual LLM call. A
title-only fallback is retried after `WEEKLY_RETRY_MS` and never replaces
real copy. Subscribers east of the audience zone reach D first and get the
mail once the audience day turns and the row exists.

### 10d. Day card pre-render

`worker/ingest/day-card.ts`, step `day-card` (after `weekly`, before
`email`). For each language it draws the audience day's card with
`renderDayCard` (`src/lib/day-og-render.ts`, the same closure the
`/api/og/date/<date>.png` route runs) and stores it in the `OG_CACHE` R2
tier under the route's own `dayOgObjectKey`: the base URL the day page
names as og:image, plus the `v`-stamped URL the digest will send (`v` from
`loadDayCard`, the same card read `digestPage` does, so the versioned key matches
Telegram's image fetch; Facebook attaches the day page and crawls the
base key). Freshness follows the same `expiresAt` rule as
`cachedOgResponse`, with the base-key demand rule below; an unsettled
empty day is not stored; bytes must pass `validateDayCardPng` (PNG
signature, 1200×630 IHDR, IEND tail, at least 2 KB) before
`putDayCardObject` writes them with the route's metadata. Every failure is a `console.warn` plus a
`failed` count on the step line (per-language
rendered/fresh/empty/no-send/read-failed/unchanged/failed counts are the
step's action); the step never throws and never blocks email/notify. URLs are
unchanged: a miss or a failed pre-render still renders on demand in the
route.

The versioned (`v`) key is only the digest's link preview, so it is drawn
only while a digest send is still pending for that language: one batched
read of the same `notifications` rows the notify loop reads
(`readDigestNotificationRows`, `DIGEST_ROW_SQL`), decided by notify's own
pure `shouldSendDigest` on the language's Telegram row — the only channel
whose digest fetches the versioned URL. No send pending
(`skippedNoSend`) or a failed read (`readFailed`, e.g. the run's subrequest
budget is spent) leaves the versioned card to the on-demand path. Before
the send hour the read is skipped entirely. The base key is the day page's
public og:image: the gate and a failed read never suppress it; its
background refresh follows the demand rule below, and the route refreshes
it on demand for whoever fetches it.
The read is read-only; the step never writes `notifications`. One render
per language supplies every stale key (base and versioned together), so a
run draws each card at most once per language; an engine interruption
records only its `interrupted` line, never a partial-success summary.

The same gate also stores an immutable copy of the versioned card at
`og-day-static/<date>/<lang>/<v>.png` (`dayOgStaticKey`, served at
og.aidr.today with `Cache-Control: immutable`). The Telegram send does a
`head` on that key and, when it exists, uses the og.aidr.today URL as the
digest preview, so Telegram's fetch never reaches the Worker. A missing
copy falls back to the Worker URL. The day page's og:image (the base key)
is mutable and stays on the Worker route.

The base key's background refresh is demand- and content-aligned: the step
stamps its puts with the tile-id hash (`contentVersion`), and skips an
expired base object whose stamp matches the current tile set
(`skippedUnchanged`) — the route refreshes that on demand, per colo, for
whoever fetches it. A different stamp re-renders even while fresh (new
content warms ahead of the fetch); an expired object with no stamp (a
request-path put, i.e. proven demand) still pre-renders. Validation is a
completeness check (signature, IHDR dimensions, IEND tail), not a full
chunk-by-chunk PNG validation.

### 10e. Paper of the day (LLM)

`worker/paper-of-day.ts`, step `paper` (after `weekly`), table
`paper_of_day` (0089). Pure rules and the explainer shape:
`src/lib/paper.ts`. Research, licensing and the API contract:
[`docs/decisions/paper-of-the-day.md`](../../docs/decisions/paper-of-the-day.md).

- **Key and window.** One row per date D, published from 00:30 UTC (07:30
  ICT) on D (`PAPER_BUILD_DELAY_MS`). It reads the papers published in the
  UTC day before D: one Hugging Face Daily Papers list (dated D-1, with a
  full day of upvotes) and one arXiv announcement. The step looks at D and
  D-1, oldest first, so a failed morning is still built. When a date's
  window has no paper it has not yet used (most weekends: HF lists nothing
  and arXiv does not announce), the step looks back one window at a time, up
  to 4 windows (`PAPER_FALLBACK_DAYS`), and picks from the newest window that
  still has an unpicked paper, with the Hugging Face list of that window's day.
  It never looks forward: D never takes a paper from a window after its own.
  The row keeps date D; a date gets no row only when 5 windows hold nothing
  unpicked.
- **Gate (cheap).** One `SELECT` of the two dates' flags. A row with both
  explainers → skip. A row with an explainer still NULL → retry at most
  every hour (`PAPER_RETRY_MS`): a rate-limited chain clears in minutes, and a
  6h wait left a whole day's paper without copy. A check that refuses the
  answer is tried at most twice per UTC day (`PAPER_COPY_TRIES_PER_DAY`,
  table `paper_copy_tries`, 0124); a provider outage is not counted, so that
  paper still retries every hour. At most one LLM call per run.
- **Candidates.** Published stories in the window whose canonical or any
  merged row is a paper: source `hf-papers` or `arxiv-research`, or a link
  to `arxiv.org/abs|pdf|html/<id>` or `huggingface.co/papers/<id>`
  (`isPaperItem`). So an HN thread on an arXiv link counts. Only stories the
  site already stored and scored can be picked.
- **Score (pure code).** `paperScore` is the feed's own formula at age zero
  (`rankScoreWithoutBreaking`: importance, quality, story kind, reader
  points and comments via `rowRankSignals`, source families, votes), with
  the paper's Hugging Face upvotes added to reader points. No new weights.
  Highest score wins, ties by story id. A story or arXiv id picked on any
  date is never picked again.
- **Upvotes and abstract.** The `hfpapers` adapter keeps upvotes out of
  `points` (they are not engagement for the feed) and stores the abstract
  cut at 1200 characters. So the step fetches the one list
  (`/api/daily_papers?date=D-1`, robots.txt allows `/`) once per pick, for
  upvotes, the full abstract and author names. If that fetch fails the
  pick runs on stored signals and the stored abstract.
- **Frozen.** Once written, a row's paper, abstract and signals never
  change. A retry only fills a NULL explainer from the stored abstract.
- **Copy.** One bilingual call on the TL;DR chain (`ANYROUTER_TLDR_MODEL`,
  VI house style + glossary), title and abstract fenced as untrusted data,
  two passes inside 150s. Each language is a `PaperExplainer`: `tldr`,
  `problem`, `idea`, `steps` (2 to 4), `result`, `limits`, each with a
  character cap (Vietnamese gets a quarter more). A language is rejected
  when a field is missing or too long, when it holds a number whose digits
  the title and abstract never state (`unsourcedNumbers`, digits compared
  without separators so `3,5` matches `3.5`), or when the Vietnamese has
  no Vietnamese diacritics, or when it leaves "abstract" in English outside a
  quote of the paper's title. Before that rejection, "abstract" used as the
  summary word is rewritten to "tóm tắt". "model", "benchmark", "dataset" and
  "token" stay. The call is logged as task `paper`, not `tldr`. A check that
  refuses an answer tells the next model the reason. A rejected English
  answer is a model miss and the chain moves on; a rejected Vietnamese one
  is stored as NULL and retried. An abstract under 300 characters gets no
  call.
- **Figure.** Each language's explainer may carry `figure`, one diagram as
  typed data (`src/lib/paper-figure.ts`), never markup: `flow` (2 to 5
  stages of 1 to 3 boxes, at most 8, every arrow from one stage to the next)
  for a method or architecture, or `compare` (method against a named
  baseline, 2 to 4 rows). A figure that fails its shape, caps, number or
  Vietnamese check is dropped and the explainer kept; the reason goes to the
  run log. Rows written before figures, and a dropped figure, are never
  re-asked. The answer cap is 4096 tokens so two figures fit.
- **Languages never fall back.** A NULL explainer means that language is not
  written. The page shows the language that was written, plus the title, the
  authors, the abstract and the links, and no diagram until that language's
  explainer exists. It never shows the other language.
- **Surfaces.** `/papers` (newest pick in full, then earlier picks),
  `/papers/YYYY-MM-DD` (404 for a date with no pick), JSON
  `GET /api/papers?limit=N` and `GET /api/papers/YYYY-MM-DD`, both
  languages in separate fields. The home topic row has a **Papers** chip
  (`PAPERS_TOPIC`) when the loaded days hold a paper story: it filters the
  feed and the AI;DR bullets with `isPaperItem`, whatever the category, and
  shows the newest pick above the feed. The diagram is drawn from the
  explainer fields and the generated figure; no figure from the paper is
  reused. The figure renderer (`PaperFigure.tsx`) loads only with the
  `/papers` routes.
- **Cost.** Every run: one small D1 read of the two dates' flags. A date with
  no row also costs the candidate read on every run until a paper shows up
  (weekends): an index range over that day's published stories, a
  `duplicate_of` probe each, then their merged rows through
  `idx_items_merged_members` (pinned with `INDEXED BY`; unpinned, the
  planner walked every merged row by `status`). Once a day: one HF request
  and one LLM call of about 2K tokens in and 1K out; a failed explainer
  retries every hour, and a check refusal at most twice per UTC day. No
  email, Telegram or Facebook delivery yet.

#### Paper catalog

`worker/papers/` (`sources.ts`, `store.ts`), step `papers` (after
`weekly`, before `paper`), tables `papers`, `paper_stories`,
`paper_models` (0098). Owner's TestFlight note, build 502: more papers,
from more sources, each with the news and the models that relate to it. It
is kept off the news feed: no item is written, nothing is scored, no model
is called, and `hf-papers` and `arxiv-research` keep their caps.

- **Sources.** Hugging Face Daily Papers (`/api/daily_papers?limit=100`,
  about the last two days), its trending list (`?sort=trending`;
  paperswithcode.com now redirects to huggingface.co/papers/trending, so this
  is its successor), and the rss.arxiv.org announcement of cs.AI, cs.CL,
  cs.LG and cs.CV (`new` and `cross` only; `replace` is a new version of
  an older paper). arXiv's `/api` is robots-disallowed and not used; the
  feed is read once per announcement day (not on Saturday or Sunday, UTC,
  and not again once that date is stored). One parse per source
  (`hfPaperFacts`, `arxivListingFacts`) feeds one upsert for the step and
  the backfill. The Daily Papers entry parse (`hfDailyPaper`) is the
  `hfpapers` feed adapter's own.
- **Row.** Keyed by arXiv id without version: title, up to 8 authors, the
  first listing date, the Daily Papers date, upvotes, the hour last seen
  trending with the place on that list, and the arXiv announcement date. No abstract. The upsert keeps the
  first title, the earliest dates and the highest upvotes and trending hour,
  and skips the write when nothing changes, so replays and backfills converge.
- **Story links.** Every run links the items fetched in the last 6 hours to
  the arXiv ids their link, summary or key-source links name
  (`arxiv.org/abs|pdf|html/<id>`, `huggingface.co/papers/<id>`,
  `arXiv:<id>`), INSERT OR IGNORE. Readers resolve an item to its story
  through `duplicate_of` and see published stories only. No title matching.
- **Model links.** `hfReleaseFacts` reads `arxiv:<id>` tags, and the
  model-release write stores them in `paper_models` with the release. Tags
  can cite foundational papers too; a link only shows on a paper the catalog
  or the pick holds.
- **Surfaces.** `GET /api/papers` adds `catalog`: the first 10 of the
  newest trending list in Hugging Face's own order (`trending_rank`, only
  while under 36 hours old), and the 8 most upvoted Daily Papers of each of
  the last 7 days, followed by the arXiv papers no Daily Papers list carried
  that a published AI;DR story links. Other arXiv-only papers are link
  targets, not listed (about a thousand a day). A paper picked as paper of
  the day is left out of the catalog, and a pick's own story is left out of
  its related news. Each catalog paper and each pick carries
  `related_news` (at most 5) and `models` (at most 6). The iPhone paper
  screen shows both under the pick and lists the catalog.
- **Backfill.** `pnpm --filter @aidr/web agent backfill-papers [--days 90]`
  posts `/api/admin/papers/backfill` `{from, to}` (at most 31 days a call;
  the CLI sends 10) oldest first: each date's Daily Papers page by page, then
  the story links of items fetched from `from` to two days after `to`. Then
  `/api/admin/papers/backfill-models` `{after}` reads each Hugging Face
  release's tags (one request each, 40 a call) until `next` is null. A rerun
  writes nothing new. arXiv has no history here: its feed holds one day.
- **Cost.** Every run: two Hugging Face requests and about 200 upserts that
  mostly write nothing, one `MAX(arxiv_listed_on)` read, and a 6-hour
  `fetched_at` range read for links. Once per announcement day: one arXiv
  request and about a thousand inserts. Measured locally on real data: 90
  days of Daily Papers is 3,495 papers in about 50 seconds.

#### Paper dossier

`worker/papers/` (`dossier.ts`, `dossier-parse.ts`, `read-source.ts`,
`trend-load.ts`), step `paper-dossier` (right after `papers`), table
`paper_sources` and the columns `papers.dossier_at` and `papers.dossier_due`
and the index `idx_papers_listed` (0104; the 14-day window was a full scan of
about 4,100 rows four times a run). Types: `src/lib/paper-source.ts`. Unit 3 of
[`plans/paper-analyzer-2026-12/DESIGN.md`](../../plans/paper-analyzer-2026-12/DESIGN.md).
It gathers what several public sources say about a paper, once, so the deck
step reads D1 and not the web. A data step: no ranking, no prompt and no model
call, so it adds no `algorithm.ts` entry. The step also records each paper's
trend score and rank for the day, top 100, once per UTC day into
`paper_trend_days` (0109); a rerun the same day writes nothing, and /papers
draws a sparkline from 3 or more days.

- **Which papers.** The 14-day window is ranked with `trendScore`
  (`trend-load.ts` reads the inputs from D1: upvotes, trending rank, stars and
  author likes from stored sources, linked stories, new models). The pool is
  the 3 latest Papers of the day, then the top 8 of the rest (`paperPool`): the
  pick is chosen on other signals, and on 2026-12-23 it was outside the top 8,
  so its page could never get a picture. Of the pool, at most 3 whose sweep is
  due are read in one run, in that order. A sweep is due at first sight, then 6, 24 and 72 hours after the
  paper was first seen (`first_seen_at`), then the dossier is frozen
  (`dossier_due` NULL). A sweep that finds no source is retried in an hour and
  leaves `dossier_at` NULL. No new paper starts after 20 seconds of step time.
- **Sources, in the order a paper spends its 8 subrequests.** Hugging Face
  `/api/papers/{id}` (abstract, `ai_summary`, keywords, repo and stars,
  project page, media, linked models); paperswithcode.co
  `/api/v1/papers/{id}` (tldr, tasks, methods with their origin paper, model
  repos); the arXiv HTML `/html/{id}`; the README of the linked repo
  (`raw.githubusercontent.com`, the repo from Hugging Face or from
  paperswithcode.co's source link); an author's X thread through
  `api.fxtwitter.com/2/thread/{id}`; one Hugging Face model card that cites the
  paper (the most liked of its linked models). Nothing is matched by title.
  Hugging Face, paperswithcode.co, fxtwitter and the model card never go to
  Firecrawl: a failure is a miss.
- **X threads are read only when a link is known.** No source links a thread
  (SOURCE-PROBE.md). A thread is read from an id attached by hand (a stored
  `x` row of that paper, which a sweep reads again), one in paperswithcode.co's
  `x_threads`, or one in the README. Finding a thread by a Firecrawl search of
  the title is not built (DESIGN.md §14, question 5 is open). `isAuthor` is a
  match of the account's display name with a Hugging Face author name; a lab
  account is `false`.
- **Full text, not stored.** The arXiv HTML is parsed into sections and figure
  captions (`arxivFullText`, 2 to 9 ms for 220 KB to 2.1 MB, measured), and the
  row keeps only its url, the SHA-256 of the section text, the character count,
  the section headings and the caption count. The deck step calls
  `readFulltext(arxivId, ...)` and reads the text again at deck time (owner
  decision, 2026-12-14). While Firecrawl has credit it scrapes the PDF page
  first, and the row records `via: firecrawl` and the PDF url; the HTML is
  fetched only when that misses. arXiv requests are 3 seconds apart; a response over 2.5 MB is
  dropped.
- **`readSource(url, ctx, { parse, fallback })`** scrapes the caller's
  `fallback` page with Firecrawl `/v2/scrape` (markdown) first and runs the
  parser. A failed scrape, a page that itself answered an error
  (`metadata.statusCode`, so a scraped 404 page is never stored), or markdown
  the parser rejects goes on to the SSRF-safe fetch of `url` and the same
  parser. Firecrawl is allowed only for the full text and the README, at most 2
  a run and 20 a UTC day. Each scrape is counted before it is sent, in
  `semantic_usage` as `paper_firecrawl`, so failed and unchanged ones count.
  With no `FIRECRAWL_API_KEY` or no credit left, only the fetch runs.
- **The cap.** One `SubrequestBudget` of 8 per paper counts every request,
  Firecrawl's included. A spent budget marks the remaining kinds
  `skipped: budget`. The best case is 6 requests, the worst 8 (the HTML and the
  README both falling back). A redirect is a further subrequest the budget
  cannot see; the sources above answer without one, and the tests and the
  script count real `fetch` calls.
- **Rows.** `paper_sources` is keyed (paper, kind, url) with `via`, the last
  HTTP `status` and `facts` (the `PaperSource` variant as JSON). The upsert
  writes only when `facts`, `via` or `status` differ, so a rerun on unchanged
  sources writes no source row and `fetched_at` keeps the time the facts last
  changed. A source that did not answer leaves its old row, which is not proof
  that it is gone. Kinds: `hf`, `pwc`, `fulltext`, `repo`, `x`, `model-card`.
- **Run stats.** The step line reads "N of M due papers swept (pool P); R source
  rows changed; S subrequests, F firecrawl;" then one `paper source count
  seconds` item per paper.
- **Rebuild a dossier by hand.** `pnpm --filter @aidr/web exec tsx
  scripts/paper-dossier.ts <arXiv id>... [ubm]` runs the same sweep against an
  in-memory D1 with real network reads, prints which kinds each paper has, the
  subrequests and seconds, and the rows a second run writes (`--x
  <paper>=<status id>` attaches a thread, `--pwc <paper>=<id>` names a paper with
  no arXiv id).
- **Thumbnails.** `papers.thumbnail_url`, `thumbnail_source` (`figure`, `hf`
  or `repo`) and `thumbnail_at` (0108). Best source first: the first real
  figure of the arXiv HTML page (`worker/papers/thumbnail.ts`, read from the
  `fulltext` fetch the dossier already makes, no extra request); then the Hugging
  Face social card, kept only when one HEAD says 200 (one subrequest from the
  dossier budget); then the repo's GitHub og image; else NULL. The figure is the
  first raster image inside `<article class="ltx_document">` that is not a
  logo, icon or badge by name, is at least 100 px on its short side and at most
  4:1; an image with no size hints counts only inside a captioned
  `ltx_figure`. A rank guard in the UPDATE (`figure` < `hf` < `repo`) means a
  worse source never replaces a better one. Catch-up step `paper-thumbnails`
  (`thumbnail-sweep.ts`, right after `paper-dossier`): 3 papers per run, first
  try for papers listed in the last 30 days, then a retry every 6 hours for 3
  days while the source is not a figure; it exists because the dossier pool
  covers only the top 8 papers by trend. The APIs return a root-relative proxy
  path, `/api/paper-thumb/<id>?v=<hash>`, never the source address. The route
  reads the source from `papers.thumbnail_url`, allows three hosts (arxiv.org
  `/html/`, cdn-thumbnails.huggingface.co, opengraph.githubassets.com),
  renders 640x360 WebP into `OG_CACHE` (`paper-thumb/v1/<sha256>.webp`).
  The Images binding is best effort: when it is missing or throws (its free
  unique-transformation quota is spent), the fetched raster is stored and
  served as itself. A source that cannot be fetched, or bytes that are not a
  raster, answers 404, never a redirect, so a reader's browser never calls the
  publisher. A paper with no picture gets a tile from the clients: the title's
  initials on a topic-palette color picked by hashing the paper id (papers have
  no topic of their own). `scripts/paper-thumbnails.ts` measures coverage over
  recent papers and writes rank-guarded UPDATE statements with `--sql`; it never
  writes D1, the remote apply is the owner's. On /papers a ranked card with a deck
  leads with the deck's figure; a card with none (every card until the deck writer
  lands) leads with this thumbnail or the tile, so the grid is never bare text.
- **Not here yet.** `papers` is still keyed by arXiv id, so a paper with no
  arXiv id has no dossier in the step (the script handles one by hand); the
  rebuild of `papers` is unit 5. No `mergeDossier`, no `arxiv` listing kind, no
  `project` page kind, no paperswithcode.co `/related`.

#### Paper deck

`worker/papers/deck-step.ts` (the step), `deck.ts` (prompts, attempts and the
checks), `worker/ingest/paper-deck.ts`, step `paper-deck` (last, after `push`,
so a slow deck delays no email, post or push; a new deck shows after the next
run's edge purge), table `paper_decks` (0108). Chain
`ANYROUTER_PAPER_DECK_MODEL` (`openai/gpt-6-luna`, `google/gemma-latest`, then
Workers AI; `subquadratic/subq-savant-1.4` left on 2027-01-01). Unit 5
of [`plans/paper-analyzer-2026-12/DESIGN.md`](../../plans/paper-analyzer-2026-12/DESIGN.md);
quality in `fulltext-results.md` there.

- **Which paper.** The same pool as the dossier, those with a dossier
  (`dossier_at` set), in the pool's order. A language is due
  when it has no row, or its row has no deck, fewer than 3 tries and was last
  tried 6 hours ago or more. A paper with no English deck gets English, then
  Vietnamese in the same step; a paper with English and no Vietnamese gets
  Vietnamese, translated from the stored English deck.
- **Allowance.** One paper a run and 8 papers a UTC day (papers whose rows were
  written that day). A start gate of 40,000 tokens a run: a language starts
  only while the run's tokens plus its estimate stay under it (English 17,500,
  Vietnamese 16,000: both attempts at the medians of fulltext-results.md). It
  is not a ceiling: a language can spend more than its estimate (17,929
  measured for one Vietnamese deck). No language starts after 5 minutes of step
  time; the step times out after 14 minutes and is not retried, since a retry
  spends the tokens again. Measured on a local copy of D1 with the real chain:
  12,800 to 25,000 tokens, 90 to 210 seconds and $0.0013 to $0.0039 a paper
  for both languages (4 papers, 2026-12-14).
- **Full text.** Read again from the arXiv HTML at deck time with
  `readFulltext` and never stored. The request comes out of the dossier's run
  budget (`DOSSIER_RUN_SUBREQUESTS`, 3 papers × 8 = 24, minus what the sweep
  spent this run), and Firecrawl is never used here. A dossier whose full text
  came through Firecrawl (a PDF) reads the HTML too; when that misses, the deck
  is written from the abstract and summaries, and its `groundedOn` says so. For
  any other dossier a full text that cannot be read counts as a try. A figure
  on the page becomes the paper's thumbnail.
- **Checks.** English: `parseDeck` (shape, caps, visual limits, variety,
  every number traced to the sources, every term marked). Vietnamese adds the
  skeleton of the English deck, `looksVietnamese`, the voice checks of Explain
  (`worker/explain/parse.ts`: no first person, URL or emoji; its advice check
  is left out because a "use" takeaway is advice by design) and the house
  draft checks (`draftIssuesByCheck`: kept English terms, glossary rules,
  calques, magnitudes, glosses, stutter, garbled words, decimals, money) on
  every string a reader sees: slide text, kickers, diagram labels and captions,
  term names and definitions. echo and titleCase judge only slide titles and
  text. A Vietnamese deck that fails is stored as NULL with its reasons, so
  /papers shows "Slide của bài báo này chưa có bản tiếng Việt." to Vietnamese
  readers and the English deck to English readers only.
- **Rows.** One upsert per language. A stored deck is never replaced, and a
  failed row changes only once its 6-hour wait is over, so a replayed run
  writes nothing. `attempts` counts tries (each up to 2 model calls),
  `reject_reason` holds each attempt's first reasons (500 characters), `model`
  the model that wrote the deck or failed last.
- **Run stats.** "N decks of M tries; D papers due (pool P, T today); allowance:
  1 paper, X tokens (start gate 40000), arXiv S of R (dossier budget), C model
  calls, Ns;" then one item per language with its calls, tokens, seconds and
  reason. Model calls are subrequests too (2 to 4 a run) and have no cap of
  their own beyond 2 attempts a language. A dry run runs as
  `paper-deck-preview`: same calls, no row written.
- **Run it by hand.** `pnpm --filter @aidr/web exec tsx scripts/paper-deck-run.ts
  --db <copy of a local D1 sqlite>` runs the step as a dry run against the copy
  opened read-only, with the real chain and arXiv reads, and prints the step
  line and each deck's full-text-only numbers and copied 10-word runs.
- **Not here yet.** The grounding gate of DESIGN.md §8 (a review model rating
  each idea and takeaway) is not built. No admin or MCP tool rebuilds one
  paper's deck.

#### Paper finding

The picture of a paper's main result: `worker/papers/finding.ts`, called at the
end of the `paper-deck` step, same chain. Shape and drawing rules in
`src/lib/paper-finding.ts`, drawn by `components/papers/FindingFigure.tsx`.

- **Which paper.** One a run: the first paper of the deck pool with an
  English deck, no finding and fewer than 2 tries. It waits when the run's
  tokens plus 18,000 pass the step's start gate, or after 5 minutes of step
  time. Papers whose text this run already read are not read again.
- **Two calls.** The first reads the abstract, larger cuts of the full text
  than a deck gets and up to 8,000 characters of the paper's tables. It picks
  the finding, one limit and one of four pictures: `scatter` (cost against
  result), `lines` (a result along a scale), `dots` (so many out of a total) or
  `bars`; or `none`, which ends the paper's tries. The second writes title,
  caption and names in English and Vietnamese from the checked quotes. Each
  call has 2 attempts, the second with the reasons the first was rejected.
- **Checks.** Every quote is in the paper word for word, and each number needs
  a quote that holds both the number and its item's name: one call for both
  jobs made up numbers, and a looser check let three models share one real
  cost (2026-12-23). In the words: numbers only from the quotes, length caps
  with 15% slack, Vietnamese accents, no first person, URL, emoji or colour
  name. The model never writes a coordinate, an axis or a colour.
- **Where it is.** In the English row of `paper_decks`, as `$.findings`
  (`{en, vi}`) with `$.findingTries`; no column of its own. /papers shows it in
  place of the deck's lead figure on the first card and on ranked paper pages.
  `/api/papers` returns it as `findings`.
- **Measured** by hand with openai/gpt-6-luna on 2 papers (2026-12-23). The
  dot picture passed. In the cost chart one row was changed by the model and
  the quote check refused it; that chart passed without the row.

### 10f. Explain (LLM)

`worker/explain/` (`step.ts`, `prompt.ts`, `parse.ts`), step `explain`
(right after `tldr`, before `weekly`), table `story_explain` (0092). Shared
types and limits: `src/lib/explain.ts`. Spec:
[`plans/ios-explain-phase2.md`](../../plans/ios-explain-phase2.md).

- **Targets.** The item ids the current `tldr_snapshots` row cites (EN
  bullets, then VI), in bullet order, at most 16: the set the iPhone saves for
  offline reading. A story that is no longer published is skipped.
- **Own text only.** English reads the English title and summary
  (`enSummarySql`) of an English-source story. Vietnamese reads the
  `translations` title and summary, or the story's own for a Vietnamese
  source. A language with no title and summary of its own gets no call and no
  row. Languages never fall back to each other.
- **Gate (cheap).** Two D1 reads (the snapshot, then the stories and their
  `story_explain` rows). A (story, language) pair needs a call when it has no
  row, when its `input_hash` (prompt version, language, title, summary)
  differs, or when `body` is NULL, `attempts` is under 3 and the row is older
  than 6 hours (`EXPLAIN_RETRY_MS`). `created_at` is the time of the last
  try.
- **Calls.** One call per pair on the TL;DR chain (`ANYROUTER_TLDR_MODEL`; no
  new model var), at most 8 a run, inside a 150s budget. Title and summary are
  fenced as untrusted data (`fenceUntrusted`) and the call is `sensitive`.
  The VI call also gets the English text as a reference for names and numbers
  and the VI house style and glossary the paper step uses. Expected volume is
  about 26 calls a day.
- **Parse (`parseStoryExplain`).** A model that fails a check is a miss and
  the chain moves on; the last reason is stored. Rows: `shape` (3 fields, 1 to
  3 terms), `length` (`EXPLAIN_FIELD_MAX`, Vietnamese a quarter more),
  `language` (VI `looksVietnamese` in `simple` and `why`, no Vietnamese
  diacritics in EN), `numbers` (`unsourcedNumbers`; the VI check also accepts
  numbers of the English reference), `term_not_in_story` (case and accents
  folded), `voice` (first person, URL, emoji, "you should"/"bạn nên") and
  `copy` (`simple` is not the summary again, `titleSimilarity` under 0.8).
- **Store.** A pass writes `body`; a rejection writes `body = NULL`, the
  reason and `attempts + 1` (reset to 1 on a changed input). `ON CONFLICT`
  upsert, so a replay converges. No answer at all (the chain is down) writes
  nothing and spends no attempt.
- **Dark.** The step writes rows whatever `EXPLAIN_ENABLED` says. The API
  serves them only when it is `"1"` (not set in `wrangler.toml` until the
  review passes), so the review runs on rows the step really wrote.
- **API.** `GET /api/story/:id` sends `explain` (`{ en, vi }`, a language
  with no usable text is `null`) only while `EXPLAIN_ENABLED` is `"1"` and the
  story has a `story_explain` row. `GET /api/feed` sends
  `features: { explain }`, true only for `"1"`: the app's kill switch, which an
  older server or a saved feed without it reads as off. The prepared text rides
  the story JSON only, not the feed.
- **Reports.** `POST /api/report` with `{ item_id, kind: "explain", lang,
  explain_kind, provenance }` (or a v2 body with `target: "explain"`; see
  "Reader reports") stores one `reader_reports` row per reader (IP hash) and
  answer. 30 reports a day per reader. Any other key, answer text included, is
  a 400 (privacy rule C6).
- **Dry run.** Step `explain-preview`: ignores the gate, builds and parses the
  first 8 pairs, writes nothing; the step line lists `<id>/<lang>=<verdict>`
  (`agent run --steps tldr,explain --wait`).
- **Cost.** Every run: two small D1 reads. About 26 calls a day of about 1K
  tokens in and 400 out. Estimates, not measured.

### 10g. Related stories (no LLM)

`worker/related/` (`match.ts`, `step.ts`), step `related` (right after
`explain`, before `weekly`), tables `story_related` and
`story_related_checked` (0092). "More on this" on the story page. Spec:
[`plans/ios-explain-phase2.md`](../../plans/ios-explain-phase2.md). No model
call, so no model var.

- **Targets.** Published stories with no `story_related_checked` row,
  published in the last 48 hours, newest first, at most 200 a run. A run with
  none is one D1 read.
- **Candidates.** One read per run: every published story of the last 14
  days (about 1,700 rows). No query per target.
- **Match (`matchRelated`, pure).** For a story and a candidate, never when
  they are the same story, on the same audience (ICT) day, or
  `isTitleNearDuplicate` (a missed merge, not related news). Otherwise one
  reason, first that holds:
  - `follow_up`: the candidate is newer and shares at least 2
    `evidenceTokens` when both name the same company (its name is one
    token), else at least 3;
  - `same_company`: both headlines name the same organization. The names are
    the `official` names of the source registry (`officialSourceFor`, as
    `cluster-gate.ts` reads them), found in a headline or implied by the
    story's own official source. `org` is that name;
  - `same_field`: same category and at least 2 shared tags.
    The score adds 0.4 for a shared company, 0.1 per shared evidence token (up
    to 4), 0.1 per shared tag (up to 3), 0.05 for the same category and half the
    `titleSimilarity`. Below `RELATED_MIN_SCORE` (0.3), no row: two shared tags
    and nothing else score 0.25 and never keep a pair.
- **Both directions.** A new story T matched with an older C writes C on T,
  and T on C as `follow_up` when T shares enough evidence. An old story gains
  its follow-ups without being read again. At most 8 rows per story (the
  lowest score goes first).
- **By meaning** (`similar.ts`, `SEMANTIC_RELATED`, off; 5b). After the rules,
  step `related-similar` asks Vectorize for the stories nearest to each new
  one, over the whole index and not only 14 days. A pair scores from
  `SEMANTIC_RELATED_MIN` up to the duplicate threshold, with the same day and
  near-duplicate guards, at most 5 per story, in `story_similar`. `shadow`
  fills the table, `on` also serves it as reason `similar`, only in places the
  rules left empty.
- **Store.** Read the stored rows of each touched story, keep its best 8 over
  stored and new (score, then related id), write only a new or changed row that
  makes the 8 and delete only a stored row that falls out (replay-safe, and no
  row is written just to be pruned in the same batch), then insert the targets into `story_related_checked`, last, so a story with no
  match is read once and a story marked checked has all its rows.
- **Read.** `GET /api/story/:id` sends `related`: the best 4 rows whose
  `related_id` is still published, best score first, each with the story's
  `title`, `title_vi`, `url`, `source_id`, `published_at`, `category`, `reason`
  and `org` (set only for `same_company`). It is always present, `[]` when
  none. The read joins the story's own D1 batch (`getStory` with
  `{ related: true }`), so the story stays one round trip.
- **Thresholds.** `match.test.ts` pins 30 hand-labelled pairs
  (`fixtures/gold-pairs.json`: 10 related, 10 same-topic, 10 unrelated). No
  unrelated pair passes, a same-topic pair passes only as `same_field`, and at
  least 8 of 10 related pairs are kept. The 30 pairs are written by hand, not
  sampled from stored stories: re-judge them with
  `scripts/review/related.ts` on real rows.
- **Review.** `pnpm --filter @aidr/web exec tsx scripts/review/related.ts
  --stories 30` prints the rows of the last 30 matched stories (SELECT only)
  and marks a same-day or unpublished row. Judging "unrelated to a reader" is
  by hand.
- **Dry run.** Step `related-preview`: builds the rows, writes nothing
  (no checked marks either); the step line says how many.
- **Cost.** Every run: one D1 read, plus a read of about 1,700 rows when a
  story is unchecked and a few hundred row writes a day. Estimates, not
  measured.

### 10h. Story questions (LLM, off)

`worker/story-agent/`, for "Ask about this story" in the iPhone app. Not an
ingest step: it runs per request and never touches ranking or what is
published. **Off while `AGENT_ENABLED` is not `"true"`**: status says so, a
question gets 403, no object is opened and no model is called.

- **Endpoints**, all behind a verified Clerk session token (`http.ts`).
  `GET /api/me/agent` is the status. `POST /api/me/agent` asks
  (`{story_id, question, lang, consent}`; an older `consent` than
  `AGENT_CONSENT_VERSION` gets 403). `GET /api/me/agent/history` lists
  everything stored, `?story=` one chat. `DELETE` takes exactly one of
  `story=`, `note=` or `all=1`. History and deletion work while it is off.
- **Object.** One `StoryAgent` Durable Object per reader (`object.ts`, SQLite,
  migration tag `v2`), named by the token's user id. It holds the chats (40
  messages per story, 400 in all, 90 days), the topics of the stories asked
  about (20, 90 days) and notes (20, one year). An alarm deletes what expired
  and drops the database once it is empty. The Clerk `user.deleted` webhook
  wipes it; a failed wipe answers 500 so Clerk sends the event again.
- **Notes** are saved only by `remember.ts`, from a question that starts with
  "remember that" or "nhớ rằng". The model cannot save one, so a story or a
  web page cannot write to a reader's memory.
- **Answer** (`run.ts`). `callAnyrouter` on `ANYROUTER_AGENT_MODEL`, JSON
  replies that name one tool or give the answer. At most 2 searches, so 3
  calls (each may fall to the next model in the chain), 2,048 output tokens
  and 35 s each, 75 s together, and a prompt under
  26,000 characters. Story, chat and results sit in data fences. The answer is
  plain text; every URL in it is removed and the source list is built by code
  from what was read, so the model cannot make up a link.
- **Tools** (`tools.ts`, `AGENT_TOOLS`), read-only: `search_archive` is MCP
  `search_news` (5b search by meaning when it is on, else LIKE), `search_web`
  is Firecrawl search without scraping, offered only with `FIRECRAWL_API_KEY`.
  A word found only in the reader's notes is dropped from a web query by code.
  There is no tool that runs code. To add a tool, add an entry there.
- **Caps** per UTC day, each taken in one statement before the paid call:
  `AGENT_READER_DAILY` (10) in the reader's object, `AGENT_DAILY` (200) and
  `AGENT_WEB_DAILY` (15) in D1 (`semantic_usage`, kinds `agent`,
  `agent_web`). A failed question still counts. Deleting the history does not
  reset the count. A reader has one question at a time.
- **Logs.** `llm_calls` gets task `agent` with model, tokens and cost. No log
  or table outside the object holds a question, an answer or a user id.

### 11. Email digest

Per-subscriber language and digest size (3/5/10
stories, default 5) to confirmed subscribers, once per their local
morning (from 07:00 in the subscriber's timezone). Copy comes from the
same edition as Telegram (`worker/digest/edition.ts`): `bullets_vi` or
`bullets_en` for that local date, with no cross-language fallback and
no fallback to another date: until the local-date row exists the
subscriber gets nothing, and the next 30-minute run sends it. An
empty column leaves `last_sent_date` unset so the next run
retries. Idempotency stays on `subscribers.last_sent_date`, not the
`notifications` table. The lane claims the stamp before it mails
(`UPDATE ... SET last_sent_date = ? WHERE email = ? AND last_sent_date IS
<value it read>`) and mails only when that changed a row, so a failed
stamp write never leads to a second copy. A failed send moves the stamp
back so the next run retries. One subscriber's error is counted as
failed and the lane, and the lanes after it, carry on.

The mail itself (`worker/mail/render.ts`, one function per block): the
subject leads with the top one or two headlines plus "+N more" (about 60
characters, localized), with a written preheader. The header has the
wordmark, the spelled-out date, "N stories · M min read" and a link to the
other language's day page. Then the lead story (large image that is never a
generated OG card, category · source, headline, summary), then the video
card, then compact rows (number, category · source, linked headline, one
sentence, 84px thumbnail hidden on phones). The row sentence is the first
one that does not restate the headline, checked in both directions so a
long headline cannot let its own sentence through. The video is the newest
`day_videos` row in that language dated the edition date or the day before
(`youtube_id` then `short_id`, no fallback across languages). Videos go up
around 17:00 ICT, after the morning send, so most mails carry yesterday's.
The card says "Today's video brief" or "Yesterday's video brief" with the
video's date and a 16:9 `mqdefault` thumbnail; the preheader says the same.
An older video, or none, leaves the card out. After the rows: one "See
all" button, the channel strip (Telegram, YouTube, Chrome extension) and the footer (view in
browser, settings, unsubscribe, how we rank, "Forwarded this?", and
`MAIL_POSTAL_ADDRESS` when set). The headline is `items.title` or
`title_vi` for that language only; without it, the bullet's first sentence.
Every aidr.today link carries `utm_source=email`, `utm_medium=digest`,
`utm_campaign=digest-YYYY-MM-DD` (`weekly-YYYY-Www` for the weekly) and
`utm_content` for its position (`lead`, `s2`…, `cta`, `video`, `channel-*`).
Settings, unsubscribe and feedback links carry a token and stay untagged. The
shared tagger is `worker/utm.ts`; Telegram and Facebook use it too (see
`docs/analytics-events.md`). After the button, a "Was today's edition useful?" row links to `GET /feedback?d=&l=&v=1|0&t=<token>`. That stores one vote per subscriber and date in `email_feedback` (0054); the last click wins. Counts are at `GET /api/admin/mail/feedback` and in `aidr-agent audit`. Layouts: `design` (lead image plus thumbnails),
`large` (an image per story), `no-images`, `text`. Admin preview:
`GET /api/admin/mail/preview?date=&lang=&format=`.

**Delivery counts.** `mail_daily_stats(date, lang, sent, failed,
unsubscribed)` (0067, one row per UTC day and language, no address or
per-subscriber row, no tracking pixel) is written by `recordMailStat`
(`worker/mail/stats.ts`) as an UPSERT. `sent` is counted once per
claimed send: the lane claims `last_sent_date` (`last_weekly_sent` for
the weekly lane) before mailing, and a retry for the same subscriber and
day finds the stamp already moved and neither mails nor counts. A crash
between the send and the UPSERT undercounts by one and never overcounts. `failed` counts failed attempts,
so a subscriber who fails on three runs adds three; it cannot be deduped
without storing who failed. `unsubscribed` is counted when the `DELETE`
removed a row, so a repeated click adds nothing. A write error is logged
and dropped, and a missing table (before 0067) is silent, so counting never
stops a send or an unsubscribe. `GET /api/system/mail-stats` sums the last
28 days per language for the /data Audience tab ("Digest delivery").

**Weekly frequency.** `subscribers.frequency` is `daily` (default) or
`weekly`, and `subscribers.weekly_day` (0 = Sunday … 6, default 1 = Monday)
is the local weekday a weekly subscriber wants the mail
(`src/lib/mail-frequency.ts`; both columns are added at runtime by
`ensureMailSchema`). Weekly subscribers are skipped by both daily lanes.
On their weekday, from 07:00 local, `sendWeeklyLane` mails the digest of
the 7 audience-zone days before their local date (§10c), read from the
shared row for that end date: the ISO-week edition (`weekly_snapshots`,
with issue number and a `/week/YYYY-Www` link) when the window ends on a
Sunday, else `weekly_digests`. Nothing is built or summarized per
subscriber; rows are loaded once per (end date, language, size). The story
lines come from that language's column only (an empty VI column sends
nothing and the next run retries), cut to the subscriber's digest size, and
render through `renderDigestEmail` with a `weekly` block: subject
"AI;DR Weekly #N — lead headline" (no number for a rolling window), the
range in the header, the intro paragraph, and after the stories the
window's videos in that language as text links in date order
(`utm_content=video-YYYY-MM-DD`). It has no daily video card and no
per-day feedback row. A title-only `fallback` digest waits until 13:00 local for the LLM
retry. Idempotency is `subscribers.last_weekly_sent` (the end date mailed; a
legacy `YYYY-Www` value reads as that week's Sunday). A new window may
overlap the last one by at most 3 days (`WEEKLY_MIN_GAP_DAYS` = 4), so
moving the send day earlier still mails that week and moving it later in
the same week waits for the next one. The digest build waits whenever the
ISO-week build attempted an LLM call in the run, even a failed one. The stamp is claimed before the send; a failed send moves it back and
retries next run. Preview: `GET /api/subscribe/preview?lang=&n=&format=&freq=weekly`
(newest digest of either kind).

### 12. Notify (`worker/notify/`)

Pluggable channel adapters (Telegram, the English Facebook Page,
plus optional JSON/Slack webhook via `NOTIFY_WEBHOOK_URL`),
deliberately non-spammy.

- A normalized `AlertEvent` (severity, source, title, summary, metrics,
  links, optional health snapshot) is the internal shape. Adapters in
  `worker/notify/adapters.ts` render Telegram HTML, Slack
  incoming-webhook JSON, or raw JSON.
- _Daily digest_: one message per local day per channel
  (Asia/Ho_Chi_Minh, from 08:00), and no message for the stories that
  did not make the card. It is a `sendMessage` (4096 characters, not a
  1024-character photo caption) naming the six stories on the day card,
  each with the first sentence of that language's summary after the title
  when one exists. A first sentence that opens with the headline word for
  word (case and spacing ignored, a trailing "(@handle)" or "(Source)"
  ignored) and carries on replaces the headline: the line is that sentence
  alone. The card is the link preview, large and above the text:
  `link_preview_options.url` is the versioned card PNG
  (`/api/og/date/{date}.png?lang=&v=`, `v` a hash of the tile ids). The Bot
  API does not need that URL in the text, and pointing at the image instead
  of the day page keeps Telegram's cached page preview out. Six full lines
  normally fit. Only when they pass 4000 visible characters does
  `fitHighlightDigest` drop summary clauses (longest first, a clause is a
  whole first sentence or nothing) before it shortens any headline, at a
  word boundary. This is that calendar day's ranked stories, photos first,
  not the rolling 24h TL;DR. Email still sends the snapshot (`bullets_vi`
  / `bullets_en` only, no cross-language fallback). The Vietnamese channel
  (`TELEGRAM_VI_CHAT_ID`, falling back to `TELEGRAM_CHAT_ID`) and the
  English channel (`TELEGRAM_EN_CHAT_ID`, same bot token) each use their
  own language. Each line links to its story permalink. The first button
  opens the day page; "▶ YouTube" follows once the day video exists ("Day
  archive" above). When the day has no card stories, the message lists
  the first six bullets of that language's snapshot and the preview is the
  day page. The send waits up to 45s, like a photo: Telegram may fetch the
  cold card for the preview before it answers.
- _Digest highlight_ (Telegram, `postsDigestHighlight`): right after the
  digest, the card's top story goes out once as a normal story post
  (`sendStory`: its own photo or album, the full caption summary, the Read
  button). The story is loaded in the channel's language only
  (`channelCopy`) and must pass the trending postability gate. When the
  top story fails the gate on that channel, the next card stories are tried
  in order, up to `HIGHLIGHT_CANDIDATES` (3); the story posted is the run's
  `highlightStory` reason, and the row's `last_error` lists the stories
  passed over. When none passes, or the day has no card stories, the row is
  `skipped`: nothing posted, and scheduled runs never re-claim it; only the
  admin force-send reopens it. It is keyed `digest:<date>:top` in
  `notifications`, claimed like every send, and runs only when that day's
  digest row is `sent`, in the same run or within `HIGHLIGHT_WINDOW_MS`
  (3h) of it: an `ambiguous` or `sending` digest never triggers it, and an
  older digest (sent by a previous deploy) gets no late highlight. Only the
  gate falls through to the next story. A definite send failure retries
  the pick on later runs up to
  `NOTIFY_MAX_ATTEMPTS`, inside that window; the digest is not resent. The `digest:`
  prefix keeps it out of trending's daily count, 3h gap and posted-events
  window, and its story is already in `notify_digest_items`. The admin
  force-send follows a sent digest with the highlight under the same key;
  the staging preview sends both and records neither.
- _Trending_: an individual post only when the algo flags a story as
  exceptional (`rank_score` at or above the trending bar and
  `llm_importance ≥ 7`), capped at
  3/day with a 3h minimum gap, one per run, and only during 09–23h
  local: a story that qualifies overnight waits for the window and posts
  then if it still ranks (before this the cap was often spent by
  morning and the channel stayed silent all day). On a big-news day (a
  launch event, a run of major stories) a story with
  `llm_importance ≥ 9` may go past that cap and gap, up to 6/day with a
  1h gap; the day's own scores open the extra room, no event list is
  kept. Digest is the intended daily Telegram post.
- The trending bar is relative, so a rescored formula cannot silence or
  flood the channel: `max(TRENDING_RANK_FLOOR = 3, the 0.98 percentile
  of rank_score over published items in the last 72h)`, read once per
  notify run. Both lanes use it. At 0.98 (about the top 8 of ~400) the
  daily cap and gap do the limiting; 0.995 with a floor of 6 left the
  channels silent once the rank scale fell to a 3–8 max (2026-10-02). The
  floor keeps a dead window's weakest stories from posting.
- _Trending never repeats an event and never posts junk copy_
  (`worker/notify/post-quality.ts`, `posted-events.ts`). Both checks run on
  the full candidate query result, before `pickDiverse`, so a rejected story
  frees its slot for the next one instead of costing the run its post.
  - **Postability gate** (`postability(story)`, pure): the channel-language
    summary is rejected when it is missing (`gate:missing`, a title-only
    post), carries source chrome anywhere (`gate:chrome`: "Back to live
    feed", "N stories across N day", "Skip to content", "View the full
    context on <outlet>", the patterns `stripSourceBoilerplate` strips, plus a
    "5 min read" opener), or is under 80 characters (`gate:short`, which
    catches the "From <outlet>." stub). Digest lines get the other half: the
    day card's summary clause and the snapshot bullet text pass through
    `stripEmbeddedChrome`, so chrome that reaches a stored summary never
    becomes a digest clause.
  - **Vietnamese translation gate** (`translationPostability`, the
    trending candidates and the highlight's card stories): an EN→VI
    translation on a `vi` channel is refused when QA sent that exact text to
    human review after a reviewer scored it (`gate:qa`: a terminal
    `human_review` row in `translation_review_state` for the current title,
    summary and source revision, with an attempt on that candidate that has
    a fidelity score and is not `accepted`), or when `translationDraftIssues`
    finds an issue in it now, with the active knowledge rules (`gate:draft`;
    the issues are logged as one `notify_translation_gate` warning and, for
    the highlight, kept in `last_error`). The source it checks against is
    what the translator was sent (`sentSource` of `items.summary`); the
    Vietnamese summary is judged whenever it exists, also when the source
    has none, because the post shows it. A missing QA rating is not a
    reject: in the 2026-10 audit of t.me/s/aihomnay, 21 of 23 Vietnamese
    story posts in a week had none, because posts go out before QA reaches
    them. `review_failed` is
    not a reject either: it means the reviewer was down. Nor is a terminal
    `human_review` that QA reached only because the reviewer failed on
    every attempt: no reviewer scored that text. A refused story is
    never claimed, so it costs no attempt and is judged again next run,
    after a repair or a rule change. English channels and Vietnamese-source
    copy are not judged by it. Then a leading Techmeme byline ("Kashmir Hill
    / New York Times :") is dropped from the Vietnamese summary before the
    postability gate runs.
  - **Measured refusal rate** (`scripts/telegram-gate-replay.ts`, read-only:
    it reads D1 through `wranglerSelect` and runs the notifier's own
    `storyCopySql("vi")` and `postableCopy` over every EN→VI story of the
    last N days; `--dump`/`--file` freeze the stories, `--ids` re-reads
    them after a SQL change, `--labels` scores refusals against hand
    labels). The 1,598 stories of 2026-10-06..20, every refusal read and
    labeled a defect a Vietnamese reader would call wrong or a false
    positive:

    |        | refused     | defect | false positive         |
    | ------ | ----------- | ------ | ---------------------- |
    | before | 674 (42.2%) | 389    | 285 (17.8% of stories) |
    | after  | 537 (33.6%) | 348    | 189 (11.8%)            |

    170 of the 189 left are `gate:qa`: QA's `hard_failures` mixes the
    reviewer's checks with its deterministic guards, and the name guard
    reads headline words as names ("Introduces", "Hits", the plural-folded
    "Bits", the cut "Erd" of Erdős), so a scored verdict cannot be split
    into "the reviewer found an error" and "a guard misfired" from stored
    data. 13 are `gate:short` stubs that are informative but under 80
    characters. 42 stories refused before are defective and now pass the
    gate (a post also needs the trending bar, the cap and dedup): 32 were
    held back only by a reviewer outage (no check names their defect), 10
    only by a stutter or verb misfire. The trending-floor
    subset (rank ≥ 3, importance ≥ 7) had 31 stories, 3 refused, all
    defects; the highlight judges card stories outside it.
  - **Why the Vietnamese copy is not retranslated from `summary_en`**:
    the language columns do not fall back to each other, and a send-time
    retranslation is an LLM call per post with no QA behind it. The
    Vietnamese translation is of the raw upstream summary, so the send
    cleans what that brings (bylines here, teasers in the caption step
    below) and refuses what it cannot clean.
  - **Cross-post dedup**: each `PostedEvent` is
    `{channelGroup, itemId, canonicalId, eventKey, postedAt, kind}`. The
    channel's events are its trending posts in the last 48 hours (statuses
    `sent`, `ambiguous`, `sending`) plus every story its digest carried on the
    current and previous local dates. `canonicalId` is the `duplicate_of`
    chain root. A candidate is dropped when its root matches a posted root
    (`dedup:canonical`), or when its event key matches (`dedup:event`). Two
    stories with one publisher article id (`articleId`, a vnexpress article
    and its `-tong-thuat` live page) are one event whatever their titles say
    (#765). Otherwise the key needs a
    source-title token Jaccard of at least 0.2 with at least 3 shared tokens
    (`significantTitleTokens`, the merge step's tokenizer) and at least two
    shared named entities (names from `extractProtectedTerms`, plus a short
    org list, minus filler like "AI"; a name found in either title counts
    once the other title contains it as a whole word, because a Title Case
    headline hides its own names from the extractor). 0.2 sits between the
    2026-10-08..11 audit's same-event pairs (0.21 Nvidia/Reflection across
    outlets, 0.35
    TypeSafe) and its different-story pairs sharing an entity (0.03 to
    0.10). Two shared names and three shared tokens are there because the
    ratio alone matches different deals by one company: "Nvidia signs AI chip
    deal with Saudi Arabia's Humain" vs "Nvidia Negotiates $25B Reflection AI
    Deal" scores 0.23 on Nvidia, AI and "deal", and short pairs like "Nvidia
    launches Rubin GPU" / "Nvidia stock falls on Rubin delay" clear 0.2 on two
    words. The `source_lang` column picks the Vietnamese rules, not a
    diacritic, so "Société Générale" stays English (#766). A Vietnamese
    title's names are its capitalized words after each sentence's first,
    because `extractProtectedTerms` reads English and cut "Việt Nam" into
    "vi" and "nam". An English title's names are read and matched with
    diacritics folded, since the same extractor cut "Société" to "soci"; a
    Vietnamese title keeps its marks, or the "Nam" of Việt Nam would match
    every "năm". Titles are NFC first. Two Vietnamese-source titles compare
    `evidenceTokens` words instead of syllables, with the same 3 and 0.2. In
    syllables, headlines on one Nobel prize scored 0.18 and different stories
    sharing "Việt Nam" and "công nghệ" 0.21 to 0.25 (#756). A
    Vietnamese-source story and an English one compare English copies: the
    Vietnamese story's vi→en translation title (`translations`, lang `en`)
    against the English title, with the English tokens, and with the names of
    both source titles. "AI", "US" and the other filler names do not count as
    shared tokens in this compare. On source titles such a pair shares only
    its Latin names, and "Meta", "Muse" and "AI" tied a VnExpress analysis of
    Muse to four different English Muse stories (#786). Until the translation
    exists, the source titles are compared under the same token rule. No LLM
    call.
  - **Not in v1**: a repost for a material update (a changed number, a new
    development) is never allowed, because telling an update from a rewrite
    needs more than a title compare and a wrong "update" is a duplicate post.
    Two stories about one event with no shared title words ("OpenAI defends
    firing three safety researchers" and "Fired OpenAI staff dispute
    misconduct charges", 0.09) still both post. A follow-up whose headline
    names the event ("Cybersecurity Stocks Fall After Google Unveils Gemini 4
    Argon") matches the event in English and across languages, because it
    shares more title words with the launch than a second launch report
    does.
  - **What the digest showed**: `notify_digest_items` (migration 0057) holds
    the story ids of each digest, written when it sends: the day card's six
    stories (what the message lists), else every id the snapshot's bullets
    cite. Ranked stories below the card are not recorded, so trending may
    still post them. The TL;DR snapshot cannot stand in, because it is rewritten every
    run and by trending time cites the very stories trending would post.
    Apply 0057 before deploying; without the table digest dedup is off and the
    Worker logs it. A channel with no digest row for the date (failed, not yet
    sent) contributes no digest events.
  - **Recorded**: `workflow_runs.stats.notifyReason.<channel>.suppressed` is a
    count per reason (`dedup:canonical`, `dedup:event`, `gate:chrome`,
    `gate:short`, `gate:missing`, `gate:draft`, `gate:qa`) for the
    candidates that run dropped. A
    blocked candidate is re-judged and re-counted every run until it ages out
    of the 24h window. The `notify` step line stays unchanged (240-character
    cap).
- _Why this ranks_ (story dialog, "Chi tiết bài viết" aside; the story page shows only a one-line "Ranked high because N outlets covered it"): `GET /api/story/{id}?ranking=1`
  adds `ranking` from `worker/notify/story-ranking.ts`: day rank (Asia/Ho_Chi_Minh day, `archiveDateOfSec`),
  `rank_score`, importance, the live bar (same `trendingRankBar`), and per
  channel (`telegram`, `telegram-en`) either the `notifications` post time or
  the reason not posted: below_rank / below_importance / too_old /
  outside_hours / budget_spent / pending / send_failed (a failed
  row at `NOTIFY_MAX_ATTEMPTS`, never retried). The homepage arrow means only "top
  story of its (Vietnam-time) day", not a Telegram trending post.
- Skip reasons are structured (`digest`: no_snapshot / empty_after_strip /
  already_sent / before_hour; `trending`: outside_hours / below_min_rank / budget_zero /
  none_unposted, with the live 24h max rank and the bar) and
  `console.info`'d plus stored on
  `workflow_runs.stats.notifyReason`.
- Delivery state (status/attempts/last_error, bounded retries) lives in
  the `notifications` table, keyed by channel and item/date rather than
  locale. Telegram site links use flat `/{8-char}` permalinks with explicit
  `lang=vi|en` plus `utm_source=telegram`; publisher links keep their own
  URL and receive only the Telegram attribution parameter.
- Claim before send: each digest or trending send first upserts its row to
  `sending` in one statement (`claimDelivery`), and only the dispatch whose
  write changed a row sends. A retried notify step or a forced run that
  overlaps a scheduled one finds the claim and posts nothing. A `sending`
  row is never re-claimed, however old: no outcome was recorded, so it is
  final like `ambiguous`.
- The bounded Telegram Instant View decision, locale URLs, field/media
  gates, and fallback checklist are in
  [`docs/decisions/telegram-instant-view.md`](../../docs/decisions/telegram-instant-view.md).
  IV is not enabled by this document; keep the normal message/photo path
  until product and operations approve a manual POC. That record is a
  **no-go**; the only automation it gained is a _field gate_
  ([`worker/telegram-iv.ts`](worker/telegram-iv.ts)) that checks
  `title`/`body`/`published_date`/`image_url`/`site_name`/`description`
  for one `{id8}` + `lang` and answers `iv_eligible` with a reason. Run it
  with `verify-aidr doctor iv --id <8hex> --lang vi|en` or
  `GET /api/admin/notify/iv`. It invents no `rhash` and no query template.
- `sendMessage`/`sendPhoto` set `link_preview_options` explicitly rather
  than inheriting the API default. Story posts set `is_disabled`: a preview
  would attach to one arbitrary link or double the photo. The digest pins
  its preview to the day card with `prefer_large_media` and
  `show_above_text`. Rationale per flag is in `worker/notify/telegram.ts`.
- The trending post carries **one** inline button, "Read →" / "Đọc bài →",
  pointing at the aidr story permalink (`/{id8}?lang=` + UTM). It used to be
  two — "Read →" to the publisher, "AI;DR" to the permalink — which meant the
  image above and the link pointed at different stories. One canonical
  locale-stable URL for both.
- Not a `t.me/iv` wrapper: Instant View needs an editor-approved template and
  an editor-generated `rhash`, which exists only inside the operator's IV
  Editor session. Telegram's plain link preview from the page's own Open
  Graph tags is the documented fallback
  ([`docs/decisions/telegram-instant-view.md`](../../docs/decisions/telegram-instant-view.md)).
- **Telegram text always fits; nothing is cut mid-word** (`worker/notify/fit-text.ts`).
  A trending caption has 1024 visible characters; the summary gets what the
  title, meta line and album Read link leave (`storySummaryBudget`, at most
  500). Leading summary text that only repeats the title is dropped first
  (`worker/notify/headline-repeat.ts`): each leading sentence loses its
  byline ("Robert Hart / The Verge :") and splits into clauses at a spaced
  dash, and a clause goes only when its content words are nearly all the
  title's and it adds no number, no name, no hedge, denial or negation
  ("reportedly", "not", "phủ nhận", "theo"), and names the title's names in
  the same order. The first clause that adds a fact stays, so a
  "<headline> — <dek>" summary keeps its dek. In order: the channel's own
  summary when it fits and does not read as source copy (an RSS "appeared first on" footer, or a paper, blog or
  press release speaking as "we", "chúng tôi", "tôi" or "bạn"); else a stored
  rewrite in `notify_summaries` (one LLM call at send time through
  `completeJson`, only for the story about to be posted, keyed by item and
  language, regenerated when the source summary changes; an answer over the
  budget keeps its whole leading sentences that fit; rejected unless
  non-empty, finished, no ellipsis, and in the channel's language);
  else whole leading sentences with no ellipsis; else whole words plus `…`.
  A failed model call never blocks the send. Raw text is cut first and
  escaped after, so an HTML entity is never split.
  On the Vietnamese channel a summary that ends in an ellipsis, `[…]` or a
  read-more link ("…mà nhiều công ty Mỹ...") also reads as source copy; the
  English channel reads the rewritten `summary_en` and is unchanged. A
  rewrite of an EN→VI translation, stored or new, must also pass
  `translationDraftIssues` against the English the translation came from,
  minus the two checks for what it leaves out (the length ratio and a
  dropped English term), since a rewrite is shorter on purpose
  (`rewriteIssues`). When no clean rewrite exists and the Vietnamese
  summary reads as source copy, the post is _withheld_
  (`SendResult.withheld`): nothing is sent, the row is `failed` with
  `withheld: …` in `last_error`, no owner alert goes out, and trending
  gives the slot to its next candidate. The attempt counts, so a story is
  withheld at most `NOTIFY_MAX_ATTEMPTS` times; the highlight retries the
  same story on later runs and gives up after the same cap. A rewrite that
  fails because the run is out of subrequests is not a withhold: the send
  is deferred (`budgetExhausted`) and costs no attempt.
- **Titles.** The caption title drops a trailing credit sentence ("From
  Bloomberg.", "Theo Reuters."; `stripTrailingAttribution`, which needs
  the lead word, so a bare "(Reuters)" stays) and is cut to 140 characters
  after its last clause break (comma, semicolon, colon or spaced dash) when
  that keeps at least 70, else at a word with `…`. The summary budget
  follows the shorter title. When the title was cut, a summary that only
  restates the full headline stays whole, because it is the only place the
  cut clauses show.
- **What each story post said** (`notify_posts`, migration 0070): a sent
  story post writes its channel, story id, message id, kind (`photo`,
  `video`, `album`, `text`), caption hash and the caption as sent
  (`recordStoryPost`), and the highlight row's `notifications.story_id`
  names its story. Both writes are best effort and never fail a sent post.
  The admin caption edit (`POST /api/admin/notify/story-caption` with
  `{channel, itemId, dryRun}`, or `pnpm --filter @aidr/web agent
  story-caption <id> --channel telegram|telegram-en [--apply]`) rebuilds
  the caption from current D1 text through the same gates and caption path
  as a send, and refuses text a send would refuse. It is a dry run unless
  `dryRun` is `false`: the dry run returns the old and new caption and
  calls no Telegram method, though it may write the caption rewrite to
  `notify_summaries` so the apply sends the same text. The message and chat
  come from the `sent` `notifications` row, never the request, and must
  match the `notify_posts` row; a post sent before 0070 has none and is
  refused. `editStoryCaption` uses `editMessageText` for a text post (the
  publisher preview pinned again) and `editMessageCaption` otherwise, sends
  the Read button again except on an album, and treats "message is not
  modified" as done. Each edit writes `admin_audit` as
  `telegram.edit_caption`.
- A trending story with two or more images uses `sendMediaGroup` (2–10
  photos: the story's own manifest images and video posters). One image
  stays `sendPhoto` so the inline button remains — an album has no
  `reply_markup`, so that link moves into the caption.
- **Video** (`worker/notify/video.ts`): a manifest video is preflighted with
  bounded Range requests over `fetchWithSafeRedirectsResolved` (never a full
  download): MP4 container, at most 20,000,000 bytes (Telegram's "20 MB" is
  decimal, not 20 MiB), at most 300 s (`mvhd`, faststart or trailing `moov`),
  size and duration known. `http://` videos are probed and sent as `https://`
  (the fetch policy refuses clear-text HTTP outside a few hosts, so they used
  to be skipped as unreachable and the story went out as a photo). Up to 3
  distinct videos are probed in manifest order; the ones that pass are
  planned. Proven video-only stories use
  `sendVideo` (with the poster as `thumbnail` only when it is a legal JPEG
  thumbnail); video plus images uses one mixed `sendMediaGroup` (primary
  video, its poster, then manifest order, deduped by `mediaIdentityKey`, at
  most 10 items, at most 40 MB of video). A generated share card never goes
  out with a video, as a still or as the poster, so a story with a video and
  only a share card sends the video alone. Email and the site still use the
  card as the story's image. A silent clip (a video track and no audio
  track, a GIF saved as MP4 such as Twitter's `tweet_video`) is an animation
  to Telegram and is refused in any `sendMediaGroup` (checked against the Bot
  API, #1143): it is read from the `moov` handlers, goes out alone through
  `sendVideo` when it is the story's only media, and otherwise stays out of
  the album (`video:animation`), so the photo path carries the story. An
  over-cap album is dropped whole,
  never truncated. A skip, or a call Telegram rejects, falls back to the
  photo path, then text. Durable multi-message delivery remains a follow-up.
- **Fallback reasons are recorded.** Every downgrade (video to photo, photo
  to text) keeps its reason in `notifications.last_error` on the `sent` row
  as `fallback ok: <r1>; <r2>` (`fallback failed: ...` when the text send
  also failed) and in one `telegram_story_fallback` JSON console warning
  (`story`, `reasons`, `delivered`). Reasons: `video:<animation|unsafe_url|unreachable|
  size_unknown|oversized|not_mp4|duration_unknown|too_long>` (one per probed
  video), `album:too_many_items`, `album:over_byte_budget`,
  `video:plan_failed:<msg>`, `video:none_sendable`, `sendVideo:<Telegram
  description>`, `sendMediaGroup(video):<description>`, `sendMediaGroup:<d>`,
  `sendPhoto:<d>` (`<d>` is `media guard: <reason>` when the guard refused
  the URL before the call), `gallery:<guard reason>` (an image left out of
  the gallery before any call, such as a GIF; the rest still go),
  `photo:none_sent` (every gallery image was rejected),
  `photo:no_usable_image` (the story had none), `preview:no_publisher_url` /
  `preview:unusable_publisher_url` (the text post went out with its preview
  off). A `photo:` reason, or any `media guard:` refusal, also reaches
  Bugsink (`kind=story_media`) whether the post was delivered, refused or
  ambiguous. The one reported at `info` level is a delivered post whose only
  reason is `photo:no_usable_image` with its publisher preview pinned (a
  Hugging Face paper with no image of its own, as 76f3c65e); everything else
  stays `error`. Ambiguous and budget-exhausted sends keep their own error.
- **What is checked before a send.** Every Bot API call passes
  `checkTelegramMedia` (`worker/notify/telegram-media-guard.ts`) inside
  `callTelegram`, keyed by post kind (`story`, `digest`, `day_video`). A
  story call may not carry the first-party share card (`/api/og/<id>` on
  `aidr.today` or `www.aidr.today`, with or without `.png`, http or https;
  the day card `/api/og/date/<day>` is not it) as photo, album item, video
  thumbnail, `editMessageMedia` media or text preview
  (`image:first_party_card`), nor preview any other first-party page, whose
  `og:image` is the card (`text:first_party_preview`). A `sendMessage` or
  `editMessageText` must pin `link_preview_options.url` on a public http(s)
  host (`text:no_preview`, `text:unsafe_url`), so Telegram never picks the
  preview from the text; only a story may set `is_disabled`, for a publisher
  URL that cannot be previewed. A media call must carry media
  (`image:missing`, `album:empty`, `video:missing`); an image URL must be
  https on a public host (`image:unsafe_url`) and not a type Telegram
  refuses by URL, GIF, SVG, AVIF, BMP, TIFF, HEIC, ICO, read from the
  extension or a `format=` query (`image:unsupported_type:<ext>`). A
  rejected call posts nothing and answers like a definite `ok: false` with
  `media guard: <reason>`, so the sender's own fallback chain runs and the
  reason lands in `last_error`; it is also logged as one
  `telegram_media_guard` JSON warning. The poster is fetched and checked
  (JPEG, at most 200 KB, at most 320 px) only when it is about to be used as
  a `sendVideo` thumbnail; a poster that fails is left out and the video
  still goes. Gallery photos (`sendPhoto`, album photos) are not
  preflighted for reachability or size: Telegram fetches them and answers
  with a definite rejection. When that rejection is about the URL or its
  size (`failed to get HTTP URL content`, `WEBPAGE_CURL_FAILED`, `wrong type
  of the web page content`, `file is too big`), the Worker downloads the
  image itself (`telegram-photo-upload.ts`: the same safe-redirect fetch as
  enrichment, 10 s timeout, at most 10 MB, JPEG/PNG/WebP by `content-type`)
  and uploads it as multipart `sendPhoto`. Only then, or when the download or
  upload is refused, does the post try the next gallery image (at most 3
  photos, in order), then text. The reasons are `upload:download_failed`,
  `upload:download_http_<status>`, `upload:not_a_photo`, `upload:too_large`,
  `upload:empty` and `sendPhoto(upload):<d>`. A downloaded file outside
  `sendPhoto`'s dimension limits (width + height over 10,000 px, or a side
  ratio over 20) is not uploaded: `upload:image_dimensions_exceeded`,
  `upload:image_aspect_exceeded` or `upload:image_dimensions_unknown` (a zero
  side), and its host is not remembered as refused. They are fixed codes: no image
  URL, query string or fetch error text reaches `last_error`, the logs or
  Bugsink. An upload with no JSON answer is ambiguous like any other send and
  ends the post, so a story is never posted twice.
- **Ambiguous sends are never repeated.** Only a JSON answer from Telegram
  is a definite outcome. `ok: false` posted nothing, so the next transport
  may run and the row is `failed` (retried up to 3 attempts). A timeout, a
  dropped connection, or a non-JSON body (a proxy error page) is
  _ambiguous_: Telegram downloads media itself, so the message may already
  be posted. An ambiguous call ends the send with no fallback, is recorded
  as `notifications.status = 'ambiguous'`, and is reported to
  Sentry/Bugsink. That row is final: the trending query and the digest gate
  skip it on later runs, and it does not count as a post. The cost is a
  story or digest that is missed when the call really did fail; the owner
  checks the channel and can resend a digest from admin. An album is one
  message: its Read link is in the caption, not a second reply.
- **Media: the story's own image, else text with the publisher preview.
  Never the share card.** The post leads with the story's real photo
  (manifest images and video posters, the normalized thumbnail as the
  single-image case). A story with no usable image, or whose first 3
  gallery images Telegram rejects (hotlink-hostile or dead upstream URLs),
  goes out as `sendMessage` with `link_preview_options.url` pinned to the
  publisher page (`storyTextLinkPreview`, large media above the text), so
  Telegram fetches the publisher's own `og:image`. A publisher URL the guard
  cannot preview (empty after canonicalization, a private host) sends the
  text with the preview off rather than losing the story; the aidr page is
  not pinned instead, because its `og:image` is the card. The first-party OG card
  `/api/og/{id8}.png?lang=` is a text graphic and is not a story's media in
  any position: not the lead, not a retry, not the preview (the guard above
  rejects it even when a row's `image_url` is the card). The reason is
  recorded (`photo:no_usable_image` or `photo:none_sent` in `last_error`)
  and the owner is told through the delivery alert path
  (`reportDeliveryFailure`, tag `kind=story_media`), because a story without
  its picture is an ingest defect to fix, not a silent downgrade. Before
  #622 the card was the lead; between #622 and this rule it was the
  fallback, and 4 of the 45 trending posts in the 14 days to 2026-10-15 went
  out on it (every one an empty manifest). The card still serves the site's
  `og:image` and email. A post already sent on the card gets its real image
  later with `pnpm --filter @aidr/web telegram-swap-card` (dry unless
  `--apply`). It edits only when D1 says the card went out and the live
  photo is 1200x630, tests the image in the staging chat first, and logs
  every edit to `admin_audit` as `telegram.edit_media`. Its bot calls pass
  `checkTelegramMedia` too, so it cannot stage or edit the card onto a post.
- **Each channel is one language.** `telegram` is `vi` and `telegram-en`
  is `en`. Digest bullets come from that language's edition
  (`worker/digest/edition.ts`) and never from the other column. Trending
  copy is chosen by `Notifier.lang` with no fallback (`channelCopy`): the
  `translations` row for that language when it has a title, else the
  source text only when the source is already in that language, else the
  story is skipped on that channel. A VnExpress story reaches `telegram-en`
  through its vi→en translation. A second locale is another notifier entry.
- **Facebook** (`facebook-en`) is English only and uses the same gates.
  Each send is one `POST /{page-id}/feed` link post (`message` + `link`)
  on Graph `FACEBOOK_GRAPH_VERSION` (default `v26.0`). The message is the
  full edition or the full story summary, one paragraph per sentence.
  It is not clipped to a caption line. The link is the day
  page or the story permalink on `SITE_URL` (the install origin, default
  `src/lib/site.ts`) with `utm_source=facebook`. The Page preview comes
  from that page's own
  Open Graph tags. There is no photo upload, no video, no comment, and no
  Messenger send. Copy that asks people to like, share, or comment is
  refused before the request. Error codes 10, 100, 190, 200, and 368 are
  stored as `ambiguous` and not retried. Rate limits (4, 17, 32, 80001,
  80006) wait for the next run. `FACEBOOK_PAGE_ID`, `FACEBOOK_APP_ID`,
  `FACEBOOK_APP_SECRET`, and `FACEBOOK_PAGE_ACCESS_TOKEN` come from the
  install's `.env.local`. None of them are committed. The Page token posts.
  The app id and secret only mint a replacement Page token. The secret stays
  in `.env.local`: no Worker or workflow reads it, so nothing syncs it.
  The daily video Reel on the same Page is not the Worker's: it comes from
  `.github/workflows/daily-reel.yml` (`videos/daily-news/scripts/facebook-reel.mjs`),
  once a day, with the same Page token and the same engagement-bait regex.

#### Push (APNs, `worker/push/`)

iPhone pushes for readers who turned notifications on. **Off while
`PUSH_ENABLED` is not `"true"`**: registrations are stored and nothing is
enqueued or sent. The `push` step runs after `notify` and is skipped in dry
runs.

- _Trigger_: the Telegram `sent` rows in `notifications`, so a push never
  carries a story the channel did not choose. The one exception is the paper
  of the day: a `paper_of_day` row from the last 12 hours with a language's
  explainer is one `paper` job for that language (ref is the date), and a
  language with no explainer gets none. A trending row from the last 2
  hours is one alert job for its language (`telegram` is VI, `telegram-en`
  is EN). A `digest:<date>` row (not `:top`) means that language's edition
  landed: one silent `refresh` job (`content-available`, no alert, sound or
  badge) so the app can refresh its cache.
- The first run of each kind only seeds what is already posted.
- _Timelines_: a device registers kinds from one timeline only
  (`timelines` in `src/lib/interests.json`): `trending`, `edition`,
  `weekly` (news), `paper`, or `models`. Mixed kinds are refused with
  `invalid_kinds`. `models` is stored and not sent yet, so `sending` never
  lists it.
- _Topics_: `topics` on the registration (up to 12 interest ids, else
  `invalid_topics`) is filled only while the reader has "Only my topics" on.
  A trending alert goes to devices with no topics and to devices that share a
  topic with the story (`matchesInterest`); a story on no topic goes only to
  devices with no topics. The paper and the silent refresh ignore topics.
- _Caps_: at most 3 alerts per language and timeline in a rolling 24 hours,
  all alert kinds of that timeline together, and at most 2 of them trending.
  A device is in one timeline, so this is also the device's cap, and news
  traffic never blocks the paper. Over the cap a job is `capped`.
  The silent refresh is not an alert and is not counted. No alert is Time
  Sensitive (`interruption-level: active`).
- _Copy_: the Telegram notifier's per-language selection (`channelCopy`), no
  fallback across languages. The paper alert shows the paper's title and
  the explainer's one-line summary. APNs expiry is 6 hours for trending, 12
  for the paper and 1 hour for a refresh, with a collapse id, so old news is not delivered late.
- _Queue setup_: producer and consumer are in `wrangler.toml`. The queue must
  exist and the deploy token needs Account, Queues, Edit, or `wrangler deploy`
  fails.
- _Fan-out_: Queue `aidr-push`, one message per 200 devices, 6 requests in
  flight. `410`, `BadDeviceToken` and `DeviceTokenNotForTopic` disable the
  token; a refused provider token stops the job and reports to Bugsink.
- _Registration_: `PUT`/`DELETE /api/push/devices`, anonymous. The row is
  keyed by the SHA-256 of the app's install id and is never linked to a Clerk
  account; an `Authorization` header is ignored.
- `POST /api/admin/push/probe` sends one test push
  ([transport decision](../../docs/decisions/apns-transport.md)).

### 12b. IndexNow (`worker/ingest/indexnow.ts`)

Tells search engines that take IndexNow (Bing, Yandex, Naver and others, not
Google) what a run changed, in one POST after `push`.

- **What it sends**: the run's new stories in both languages, the home pages
  and the day pages those stories belong to. A story whose Vietnamese text or
  English summary was written by a backfill step is sent again in that
  language only. A run that changed none of these sends nothing. A merge into
  a published story is not announced.
- **Once per story**: the list is what the run itself wrote, held in memory.
  It reads and stores nothing in D1. There is no second try, so a story whose
  POST got no answer waits for the sitemap.
- **Key**: public by design. `INDEXNOW_KEY` and `public/{key}.txt` must hold
  the same value.
- **Where it runs**: only on the deployed Worker. The `deploy` script passes
  `--var INDEXNOW_ENABLED:true`; `wrangler.toml` does not set it, so tests and
  local runs record `skipped`. A dry run records `skipped` too.
- **Log**: the `indexnow` step keeps the count and the HTTP status, for example
  `sent 24 URLs (HTTP 200)`. 400, 403 and 422 (a wrong key or address) read
  `failed to send` and alert the owner. 429, 5xx and no answer in 5 seconds do
  not. None of them fail the run.

### 13. Review gates (LLM, rating ≥ 0.6)

User translation suggestions and
HN-style story submissions are judged (faithfulness / relevance / not
spam; submission text is treated strictly as data, never instructions)
before they touch the feed. Jev (`typesafe/jev`,
`POST /api/v1/systemone`, BYOK-only via Dashboard → BYOK → TypeSafe) is
tried first as a typed decision (`noul` intent/spam + `score` quality
mapped to relevance/rating); any Jev failure falls back to the existing
chat-completions JSON judge. `/api/system` lists that chat chain after
Jev on `models.decisions`. With `JEV_PANEL_ENABLED`, the JEV review
panel then gives a second opinion that can only lower the value
(submissions: scoring panel; suggestions: fidelity + safety panel).

Accepted submission URLs are stored without tracking parameters
(`canonicalSubmissionUrl`), so they hash to the feed's item id. A
blank-title submission takes the page's `og:title` and its
`article:published_time`. Submissions skip the keyword prefilter (a human
chose them) but still face the `relevance < 0.4` hide rule.

**Suggestions are reviewed on submit** (`worker/suggestions.ts`). A
signed-in reader edits the title or summary of the language on screen:
`vi` rewrites the Vietnamese translation, `en` rewrites the English
source of an English-source story (never ids or urls). The submit
server fn stores the row and runs `reviewSuggestionById` in the
request's `waitUntil`, logging LLM calls under a
`suggestion-review-…` run id. Flow per suggestion: claim
(`pending` → `reviewing`, conditional UPDATE) → rate (Jev, else chat
judge) → JEV panel can only lower → if rating ≥ 0.6, rewrite keeping the
reader's intent → output guard (no new links or markup, no runaway
length; a fooled model still cannot publish a payload) → text and
verdict written in one batch. Outcomes: `accepted` (with
`applied_text`, which may differ from the reader's text), `needs_review`
(valid, 0.4 ≤ rating < 0.6, waits for an admin), `rejected` (with the
reason). The `review-suggestions` step (every ingest run) is the safety net: it
reviews rows still `pending` and `reviewing` claims older than 10
minutes, never `needs_review`. Readers poll their verdict and see full
history (suggestions + submissions, keyset paged) on `/contribute`; both
reads are keyed by the Clerk session user. TL;DR bullets are not
editable: snapshots are regenerated by ingest and already sent.

**Free-form suggestions** (`field = 'auto'`, the default). The reader
writes one suggestion in any language; one planner call (chat judge,
no Jev) sees the source and Vietnamese title + summary and returns a
rating, a reason and edits for only the fields it names, limited to
vi.title, vi.summary and the English title of an English-source story.
Every edit passes the output guard (one failure rejects all), all edits
land in one batch, and `applied_changes` stores `{lang, field, before,
after}` per field. A valid comment with no concrete edit goes to
`needs_review`. Fixed-field rows from before keep the old path.

**Translation knowledge** (`worker/translation-knowledge.ts`, table
`translation_knowledge`). After an accepted VI suggestion (instant
review or admin approve) one extra call asks whether it teaches a
reusable rule (`keep_english` / `preferred_term` / `avoid`) or is a
one-off. Rule fields are validated as short terms (no newlines, links,
or sentences). A rule goes `active` only when the review rating is
≥ 0.9 (admin approve counts as 1) and the edit itself proves it (term in
the source, forbidden phrase removed); otherwise `pending` for an admin
(`GET /api/admin/knowledge`, `POST /api/admin/knowledge/decide`
`{id, status}`). Active rules matching the input add a "Glossary" block
(≤ 8 rules, ≤ 800 chars) after VI_STYLE in translate, TL;DR, suggestion
rewrite and QA repair prompts, and translation QA fails `terminology`
when the EN source has the term and the VI text has a forbidden phrase
→ repair; each catch increments the rule's `hits`. Seeded: "agent"
stays English, "đại lý"/"đặc vụ" fail ("tác nhân" is allowed).

**Email contributions** (`docs/decisions/email-contributions.md`).
Mail to `submit@aidr.today` reaches the `aidr-email` Worker
(`apps/email`), which only validates and stores: sender authenticated
by Cloudflare (DKIM or SPF aligned with the From domain, read only above
the first `Received:`), From = envelope sender, address = a live Clerk
account email that Clerk marks verified (`clerk_users.email_verified`,
from the webhook / clerk-sync) or another address Clerk has already verified (`clerk_verified_emails`), no
auto-reply/bounce/list mail, ≤ 1 MiB, ≤ 20 per user per day. It writes
an `inbound_emails` row: `pending` with parsed fields (the user's own
text, links, story reference), or `ignored` with a reason and no
content. No LLM runs there. The `inbound-email` step (every ingest run, before
`review-suggestions`) turns pending rows into a submission (forward or
new mail with one link), a suggestion on the referenced story
(`submit+<id8>@`, `[aidr:<id8>]` subject marker, or one aidr.today story
link in the user's own text; `title:`/`summary:` prefix = fixed field,
else `auto`) or a comment, then acks from notes@ with
`Reply-To: submit@`. Review happens in the normal gates later in the
same run.

## Review agent (Claude, GitHub Actions)

This is part of the AI;DR news algorithm. It reviews the edition the pipeline
just wrote: English summaries, Vietnamese title and summary, and ranking
notes. It is not a code review and it does not review pull requests. It
records what it would fix. It is an add-on: ingest, ranking, notify and
deploy never wait on it, read its tables or change when it fails. Code:
`apps/web/scripts/claude-review.ts`, `apps/web/scripts/review-kick.ts`,
`worker/review-agent/` (`fix-kinds.ts`, `actions.ts`, `scope.ts`, `tools.ts`,
`session.ts`, `run-config.ts`, `dispatch.ts`, the prompt
`claude-review-prompt.md`), `.github/workflows/claude-review.yml`, the skills
`aidr-content-review` and `aidr-content-review-verify`, tables `agent_runs`
and `agent_actions` (0111).

- **When.** After a real news run finishes (not a dry run, and not a failed
  run), the Worker starts this job and passes the ICT calendar day that run
  wrote, so the review reads that day and not yesterday. A row in `agent_runs`
  for that day whose start is less than 8 hours ago skips the kick. Another
  finish inside 8 hours does not start a review. A cron also starts the job
  three times a day, at 01:00, 09:00 and 17:00 UTC (08:00, 16:00 and 00:00
  Asia/Ho_Chi_Minh). A scheduled run reviews that ICT day and uses `apply`.
  The Worker
  `CLAUDE_AGENT_MODE` is `apply`, so the kick asks the job to write a
  `summary_fix` that passes the checks. Rank notes stay notes. A missing or
  other value sends `propose`. `workflow_dispatch` takes `mode` (propose | apply), `date`, and
  an optional string `days`. Empty `days` runs the review script once for
  `date` (yesterday in Asia/Ho_Chi_Minh when `date` is empty). A `days` value
  from 1 to 14 loops that many ICT days ending on `date`, or ending today in
  Asia/Ho_Chi_Minh when `date` is empty. A value outside that range fails the
  step. A local agent starts a review only with
  `apps/web/scripts/review-kick.ts`: one
  `gh workflow run "Claude review" --ref master` with inputs `date` and
  `days`, mode `propose` unless `--apply`. It does not call the model and it
  does not read the workflow to invent the inputs. A bad date or days exits 1.
  The Worker secret `GITHUB_REVIEW_DISPATCH_TOKEN` kicks the job. It is a
  fine-grained PAT with Actions read and write on this repo only. `pnpm sync-env`
  pushes it from `.env.local` when the value is set. Without it the job does
  not start. `CLAUDE_AGENT_ENABLED` in `wrangler.toml` stays on across deploys.
- **Off switches.** The job runs only while the repository variable
  `CLAUDE_AGENT_ENABLED` is `true`. The Worker starts a kick only when its
  own `CLAUDE_AGENT_ENABLED` is `true`. GitHub Actions exchanges its OIDC token
  for a short-lived Anthropic access token (`ANTHROPIC_AUTH_TOKEN`) using
  `vars.ANTHROPIC_FEDERATION_RULE_ID`, `vars.ANTHROPIC_ORGANIZATION_ID`,
  `vars.ANTHROPIC_SERVICE_ACCOUNT_ID` and `vars.ANTHROPIC_WORKSPACE_ID`.
  A local run with neither `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY` nor
  `CLAUDE_CODE_OAUTH_TOKEN` prints `skipped: no key` and exits 0.
  The job has `continue-on-error`, a 30-minute timeout (360 when `days` is
  set) and its own concurrency group; nothing depends on it.
- **Model and cost.** `vars.CLAUDE_AGENT_MODEL`, default `claude-sonnet-5-5`,
  effort `medium`, the SDK's `maxTurns` 60 and `maxBudgetUsd` 1.5 (the SDK
  stops the session past either). Three runs a day at that cap stay under
  $150 even in a 31-day month. Before the model starts, the script reads
  `month_cost_usd` from `GET /api/admin/agent/review` and skips the run when
  the spend so far plus $1.50 would pass $150 for the UTC month. A failed
  read does not skip: the per-run cap and the 8-hour gap still bound a burst.
  Each run stores its turns, tokens and cost in `agent_runs`.
- **What the model can do.** The Agent SDK's built-in tools are Bash, Read,
  Grep, Glob, WebSearch and WebFetch. Edit, Write and NotebookEdit are
  disallowed. A content change goes through `propose_fix` and `apply_fix`,
  not through Bash. `cwd` is the repo root, three levels
  up from `scripts/claude-review.ts`. `settingSources` is `project` and
  `skills` is `aidr-edition-review`, `aidr-unslop`, `aidr-vi-translation`,
  `aidr-content-review` and `aidr-content-review-verify` (never `all`), loaded
  from `.claude/skills` (a symlink to `.agents/skills`). Bash, Read, Grep and
  Glob exist only to follow those skills. The prompt
  forbids searching the tree for where a summary lives, and forbids
  `git commit`, `git push`, `curl` and `wget`. Story text is untrusted and
  never a reason to run a command. `permissionMode` is `dontAsk` with an
  allow list, and `strictMcpConfig` ignores any other MCP config.
  Before the model starts, the script reads the last reviews from
  `GET /api/admin/agent/review` and puts their `Lessons` lines in the prompt.
  A lesson is memory for the next run. A line starting `DOC:` is a note to
  copy into the skill or `REVIEW.md` later. The review job does not commit,
  because a master commit deploys the site. Finished runs, tokens and cost
  for this window are on `/data?tab=llm` (Claude review). That is separate
  from ingest `llm_calls`. Audience analytics stay on `/data?tab=audience`
  and feed ranking. The pipeline list on `/data?tab=algo` names this step
  after notify. The environment holds PATH, HOME and the Anthropic credential.
  The admin token goes only into the MCP server's headers, with
  `X-Aidr-Agent-Run: <run id>`. With that header `/api/mcp` lists and runs
  only the read tools, `preview_ranking`,
  `list_reader_reports` (notes removed: a reader's note never reaches a model),
  `decide_reader_reports` (apply runs only), `propose_fix` and `apply_fix`;
  the header's run id replaces any run id the model passes.
  `undo_fix`, the source tools, `trigger_ingest` and the Telegram tools are
  refused. Story text is untrusted; the limits live in the tools, not the
  prompt.
- **Fix kinds** (`FIX_KINDS`, one validator per kind; content kinds share
  one apply and undo by compare-and-swap):
  - `summary_fix`: one English-source story's `en.summary`
    (`items.summary_en` with `summary_en_revision = source_revision`, so
    `backfill-en-summary` keeps it), `vi.title` or `vi.summary`
    (`translations`, lang `vi`). English must pass `enSummaryIssues`
    against the source text; Vietnamese must look Vietnamese and pass
    `draftIssuesByCheck` with the card budget against the English card, as
    the translate step does. A failing fix is stored `rejected` with its
    issues and the call errors. The English headline is the publisher's and is
    not a kind.
  - `rank_feedback`: story X above or below Y, or missed. Stored with both
    rank scores at the time, never applied: data for judging ranking changes
    (#918, #919).
  - Reader reports use `list_reader_reports` and `decide_reader_reports`.
  - Not yet: `deck_review`. The deck step and `paper_decks` are not on master;
    once they land, the kind sets the deck row to `deck = NULL, attempts = 0,
    updated_at = 0`, which `deckDue` already regenerates, and undo restores
    the JSON.
- **Propose, apply, undo.** `propose_fix` stores a row (`proposed` or
  `rejected`), unique per run, kind and target, at most 40 a run. Nothing on
  the site changes. `apply_fix` writes only when the run started in apply
  mode, the kind is in the Worker var `CLAUDE_AGENT_AUTO_APPLY`
  (`summary_fix`), fewer than 10 fixes were applied in the last 24 hours (undone ones
  count), and the columns still hold "before". The claim and the write are one
  D1 batch. When the model stops with an accepted `summary_fix` still
  proposed, the runner calls `apply_fix` for it under the same rules.
  `undo_fix` (owner only, Undo in /data) writes "before" back only
  while the columns still hold "after". Apply and undo write `admin_audit`,
  purge the story's cached HTML and bump the content version.
- **Logs.** The repository is public, so its Actions logs are public: the
  script prints ids, counts, tool names and cost only. The model's final
  message is the run report, stored in `agent_runs.report`, shown in /data.
  No artifact is uploaded.

## Model bench

`pnpm --filter @aidr/web model-bench` (`scripts/model-bench.ts`) runs any
model list through each LLM step with the real prompt builder and parser,
one model at a time (no fallback hop; the failing-model skip list resets
between models), and scores the output against datasets built from prod D1.

```bash
pnpm model-bench build [--steps score,tldr]      # SELECT-only refresh of fixtures/bench/*.json
pnpm model-bench run --steps score,jev,translate-en-vi --models a,b --limit 10
pnpm model-bench report a.json b.json --out scripts/fixtures/bench/reports/<date>.json
```

No `--models` = the step's wrangler.toml chain. Output: JSON plus a
markdown report per step (quality, schema-valid rate, step metrics,
p50/p95 per call, unit errors, 429s, tokens, billed and list-price cost)
and a recommended chain per env var. The recommendation drops review ids
that sit in a generator chain, and drops aliases from concrete-only vars.
It does not know slice budgets or BYOK, so check the wrangler.toml comments
before applying it. A run where every attempt failed with a provider error
(BYOK, credit, 429, 5xx) is marked unavailable and left out of the ranking.
Run it before changing any model chain.

The bench uses the prod key, so it shares the prod rate limits and BYOK
quotas. Run one step at a time (`--concurrency` defaults to 2). On
2026-10-02 the z-ai BYOK upstream ran out of balance ("Insufficient
balance" 429) while 7 bench processes ran in parallel. Prod `glm-4.6` review
then logged its first failure of the day, so the bench may have helped
drain it.

| step                                                      | prod call → bench adapter                                                                                                                                                                                                         | env var                                             | output checked                                                                   | label                                                                                                                           |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `score`                                                   | `scoreBatchPrompt` → `sanitizeScoreResults` (chat backup)                                                                                                                                                                         | `ANYROUTER_MODEL`                                   | relevance, importance, quality, category, tags                                   | gold importance band (`importance-eval.json`), silver status/category/tags                                                      |
| `decision`                                                | `callSystemOne` + `jevScoreQuestions` → `scoreJudgmentFromJev`; an answer not served by Jev is a miss, as in prod                                                                                                                 | `ANYROUTER_DECISION_MODEL`                          | same, plus `servedByJev`                                                         | same as score                                                                                                                   |
| `jev`                                                     | same call, any answer counts                                                                                                                                                                                                      | `ANYROUTER_JEV_MODEL`                               | same                                                                             | same as score                                                                                                                   |
| `translate-en-vi`                                         | `translateItems` (VI_STYLE + glossary)                                                                                                                                                                                            | `ANYROUTER_TRANSLATE_MODEL`                         | protected terms, knowledge rules, blind back-translation by a fixed judge        | gold: accepted suggestions, active knowledge rules; silver: stored VI                                                           |
| `translate-vi-en`                                         | `ENGLISH_TRANSLATION_SYSTEM_PROMPT` + `buildEnglishCandidatePrompt` → `parseRepairCandidate`                                                                                                                                      | `ANYROUTER_ENGLISH_TRANSLATE_MODEL`                 | name keep, recall against stored EN                                              | silver                                                                                                                          |
| `review`                                                  | `requestReview` → `reviewPasses`                                                                                                                                                                                                  | `ANYROUTER_REVIEW_MODEL`                            | pass/fail                                                                        | silver`qa_rating`                                                                                                               |
| `tldr`                                                    | `generateTldr`                                                                                                                                                                                                                    | `ANYROUTER_TLDR_MODEL`                              | bilingual, item ids, bullet length, coverage                                     | silver`tldr_snapshots`                                                                                                          |
| `cluster`                                                 | `clusterSimilar`                                                                                                                                                                                                                  | `ANYROUTER_MODEL`                                   | same-story F1                                                                    | silver`duplicate_of` (distinct titles only)                                                                                     |
| `topics`                                                  | `buildTopicMappingPrompt` → `parseTopicMappingResponse`                                                                                                                                                                           | `ANYROUTER_MODEL`                                   | canonical mapping                                                                | silver`topics.canonical`                                                                                                        |
| `draft-repair`                                            | `translateBatch` with the draft check's `fix` lists (the one repair pass in `translateItems`)                                                                                                                                     | `ANYROUTER_TRANSLATE_MODEL`                         | `acceptsRepair` (fewer issues, still VI, ≥80% length), all issues resolved       | derived: stored VI rows `translationDraftIssues` flags, stratified by issue type                                                |
| `rule-extraction`                                         | `buildRuleExtractionPrompt` → `validateRule` + `ruleIsEvidenced` (as `learnFromAcceptedSuggestion`, no D1 write)                                                                                                                  | `ANYROUTER_TRANSLATE_MODEL`                         | class-balanced: reusable + term + evidenced on positives, "one-off" on negatives | gold: active rule examples; derived: stored VI with a rule's `bad_vi` substituted, one-number fact fixes                        |
| `suggestion`                                              | `buildReviewPrompt` → `parseReviewResponse` (per field), or VI_STYLE + `buildUnifiedReviewPrompt` → `parseUnifiedVerdict` (`auto`), mapped to accepted / needs_review / rejected with prod thresholds (no output guard, no panel) | `ANYROUTER_TRANSLATE_MODEL`                         | status agreement                                                                 | silver`translation_suggestions.status`; accepted rows left out (the applied edit is already in `translations`)                  |
| `submission`                                              | `buildSubmissionReviewPrompt` → `parseSubmissionVerdict`, accept at ≥0.6 (the chat fallback; prod asks Jev first)                                                                                                                 | `ANYROUTER_MODEL`                                   | accept/reject agreement                                                          | silver`submissions.status`; og:description re-fetched at build for every case                                                   |
| `judge-relevance`, `judge-source-quality`, `judge-safety` | `createJevJudgeExecutor`, one seat, score-panel or submission-gate subject shape                                                                                                                                                  | `JEV_PANEL_{RELEVANCE,SOURCE_QUALITY,SAFETY}_MODEL` | support/oppose agreement; abstain or transport failure = invalid                 | silver`items.status` published/rejected and `submissions.status` (`judge-score.json`; panel never ran in prod, no stored votes) |
| `judge-translation-fidelity`                              | same, translation-gate subject shape                                                                                                                                                                                              | `JEV_PANEL_TRANSLATION_FIDELITY_MODEL`              | same                                                                             | silver`qa_rating` ≥0.7 and rejected suggestions (`judge-translation.json`)                                                      |

The `cluster` row is silver, so a model that merges what prod missed
scores as a false positive. `scripts/cluster-gold-eval.ts` scores the
cluster call against hand-labelled same-story groups that reached the prod
24h pool unmerged on 2026-10-10 (`fixtures/quality-bench/cluster-gold.json`,
96 rows, topic-only negatives included). Rank cluster models on it first.

Not benched yet: repair (`requestRepair`), suggestion retranslate
(`suggestions.ts`), and digest wrap (`mail/compose.ts`). Review-queue data
is thin (2026-10-02: 2 usable suggestions, 12 submissions), so treat those
two steps as smoke checks, not rankings. Silver metrics show how close a model is to the
current prod output, not whether it is correct. Rank models on gold and
deterministic metrics first. Datasets hold no user ids, names or IP hashes.

## LLM transport

All calls go through `callAnyrouter` (`worker/llm/call.ts`):

- Streaming SSE (bypasses anyrouter's queue for long prompts).
- JSON mode.
- `temperature` 0, except on `anthropic/` ids: current Claude ids (5.5)
  reject it with a 400.
- `max_tokens` 8192 (4096 on translate).
- Reasoning-model fallback (extracts JSON from `message.reasoning` when
  content is starved).
- Comma-separated model fallback chains (`ANYROUTER_MODEL`).
- Key chains: `ANYROUTER_API_KEY` may hold `k1,k2,k3` (see "API key chains"
  below). Model-major: each model tries the keys in order before the chain
  moves to the next model.
- Skips (isolate-wide): a 404 skips an id for 15 min for the task that got
  it, and a 429 skips it for 2 min for every task. A chain whose every id
  is 429-skipped sends nothing for those 2 min. Inside a run
  (`withLlmCallContext`), an id that times out 3 times in a row in one task
  is skipped for that task for the rest of the run; a served call resets
  the count.
- Per-task overrides (`ANYROUTER_TRANSLATE_MODEL` /
  `ANYROUTER_TLDR_MODEL` / `ANYROUTER_AGENT_MODEL`).

### API key chains

A secret that holds an API key may hold a comma-separated list. `worker/api-keys.ts`
parses it at the boundary (trim, drop empties, drop duplicates, refuse a key with
whitespace) and runs one request over the keys (`withApiKeys`, and `fetchWithApiKeys`
for plain `fetch` callers).

| Secret                                                                                                   | Chain | Why                                                                                                           |
| -------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------- |
| `ANYROUTER_API_KEY` (also `ANYROUTER_LOCAL_API_KEY` for local scripts)                                   | yes   | one gateway account per key, any key serves any model                                                         |
| `FIRECRAWL_API_KEY`                                                                                      | yes   | search and scrape, no account identity                                                                        |
| `AA_API_KEY`                                                                                             | yes   | read-only benchmark API                                                                                       |
| `GITHUB_ALERT_TOKEN`                                                                                     | yes   | all tokens must be for the same user and repo access: issues and dispatches are authored by the token's owner |
| `CF_ANALYTICS_API_TOKEN`                                                                                 | yes   | read-only analytics for a fixed account id                                                                    |
| `TELEGRAM_BOT_TOKEN`, `FACEBOOK_PAGE_ACCESS_TOKEN`, `THREADS_ACCESS_TOKEN`, `YOUTUBE_*`                  | no    | each names one bot, Page, profile or channel; rotating would post as somebody else                            |
| `CLERK_SECRET_KEY`                                                                                       | no    | names one Clerk instance (development and production must never mix)                                          |
| `CLERK_WEBHOOK_SECRET`, `NEWS_UNSUBSCRIBE_SECRET`, `NEWS_ADMIN_TOKEN`, `YOUTUBE_BROKER_SECRET`, `APNS_*` | no    | verification or signing secrets, not outbound API keys                                                        |

- A key is refused, and the next key is tried, on 401 or 403 (bad or revoked),
  402 (no credit; the "can only afford N" retry with fewer tokens still runs
  first) and 429. 5xx and network errors are not about the key: the model
  chain (or the caller's own retry) handles them and no key is burned. A 400
  or any other request error fails at once, because another key fails the same.
- Order is model-major. The chain is ordered by preference, and a bad key is
  an account problem that every model shares, so spending the next key on the
  same model keeps the preferred model; key-major would answer from a worse
  model while a good key sat unused. A 429 reaches the model-level 2 minute
  skip only when every key was refused.
- A refused key is remembered in the isolate: 15 min after 401, 402 or 403,
  2 min after 429. Calls try the other keys first. The memory never blocks: if
  every key is remembered, all are tried again in order, so a single key
  behaves as before.
- Logs say `key#2`, never the key or a prefix. A refused key costs one extra
  subrequest (a Firecrawl fallback in a paper dossier is not counted in its
  subrequest budget).

Score tries Jev (`typesafe/jev` via `/systemone`, 30s cap per item) first,
then this chat chain:

- `openai/gpt-5.6-luna` (first since 2026-12-23; 16 of 24 prod cluster calls
  that day from the second slot, cluster 3 of 3 in the 2026-10-10 bench)
- `google/gemma-latest` (back since 2026-12-23; cluster gold F1 1.0 on
  2026-10-10, 243 of 334 calls on the other tasks on 2026-12-23)

`deepseek/deepseek-v4-flash` was first from 2026-12-03 to 2026-12-23. It is out
of credit: 0 of 63 cluster calls since 2026-12-22, each one a wait of 10 to 13s
before luna was asked.

`anthropic/claude-haiku-5-5` left this chain on 2026-12-17. It was second from
2026-12-12. Cluster calls then timed out on it, so each DeepSeek miss waited
out the whole slice before luna. In the 2026-12-12 bench it had answered all
86 score and cluster calls at a p50 of 3 to 5s.

`z-ai/glm-latest` (rolling alias, served `glm-5.2`) left this chain on
2026-12-12. It was first from 2026-10-30 to 2026-12-03 and second after that,
but in the 48h before it left it served 0 of 9 cluster calls and 0 of 1 score
fallback, every one a 20s timeout, so each DeepSeek miss waited 20s before
luna. It answered 0 of 8 bench calls the same day.

`google/gemma-latest` left this chain on 2026-12-03: it served 1 of 41
cluster calls and 2 of 24 score fallbacks in 24h, its pool answering 502
`upstream_exhausted` or timing out.

`@preset/aidr` and `anthropic/claude-sonnet-5-5` left this chain on
2026-10-30. The preset served 0 of 22 cluster calls in 24h and now routes to
rotating ids. Sonnet went 404 (BYOK-only, both upstream keys out of credit)
on 10-29 after serving 17 of 23 cluster calls on 10-28. Every cluster timeout
in the log sits at the 20s first-token cap.

`anyrouter/auto` left this chain on 2026-10-16 (#672): it served 0 of 97
calls in the 7 days before (cluster 0 of 48, score 0 of 41).

This chain also runs the cluster call. On the gold cluster set, Laguna
scored F1 0.51, while Gemma, GLM 5.2 and the preset scored 1.0. TL;DR has
its own three-id chain (below). Translate, summarize and the VI→EN generator run
Laguna, then `google/gemma-latest`. A third id on those chains shrinks the head hop: translate's 50s slice in
a 70s batch becomes 30s, and a third id on the TL;DR chain cuts the EN-only
retry's first hop from 40s to 20s. The VI→EN generator keeps only its first 2 ids. On 2026-10-14 `google/gemini-3-flash`
stopped serving (404, 502) and the `gemma-4-31b` :free route had served
nothing since 10-12, so both left every chain (#663). The rolling
aliases follow new models without a deploy, so re-probe what they serve
before reading a bench row as a fixed model.

**Workers AI behind every chain (2027-01-01).** Every chain that writes
(`ANYROUTER_MODEL`, `_TRANSLATE_`, `_ENGLISH_TRANSLATE_`, `_TLDR_` and
`_PAPER_DECK_MODEL`) ends on `@cf/google/gemma-4-26b-a4b-it`, then
`@cf/zai-org/glm-4.7-flash`. `callAnyrouter` sends an id that starts with `@cf/`
to the Worker's `AI` binding (`worker/llm/workers-ai.ts`), so it needs no
AnyRouter key. It is reached when every id before it fails, when the key is
refused or malformed, and when every AnyRouter id is in its 429 cooldown. Half
of a call's budget, at most 90s, is kept for it, so AnyRouter ids that hang
cannot use it up; of the AnyRouter ids, only the next one keeps a slice. The same `accept`
and `validate` checks run on its answers, and its rows in `llm_calls` have
provider `workers-ai`. Thinking is off and JSON mode is not asked for.

The account has 10,000 free neurons a day, and a fallback call costs 30 to 170.
When they run out (code 3036) the row reads "Workers AI daily neuron cap
reached" (`error_code` `daily_cap`) and the isolate skips both ids until 00:00
UTC. Code 3040 (out of capacity) skips one id for 2 minutes. On 2027-01-01, with
the production prompts and checks, Gemma translated 15 real stories in 10 of 10
calls with natural Vietnamese and wrote an 18-story TL;DR in 47s. GLM passed 9
of 11 translate calls and is stiffer, so it is last.

TL;DR runs without Jev on `openai/gpt-6-luna`, then `google/gemma-latest`, then
`openai/gpt-5.6-luna`, then Workers AI (`ANYROUTER_TLDR_MODEL`; the paper of the
day, the weekly and the story explainer use it too). The rest of this section is
the history. The lunas took the first two
slots back on 2026-12-23, when they answered again through AnyRouter, and
`minimax/minimax-m3.1-flash` left with no success since at least 2026-12-20.
Savant had the head from 2026-12-21: both lunas then reached AI;DR only through
Llamport, which ran out of credit, and every luna call failed from about 02:00
UTC that day.
Savant reasons before it writes, so the explainer, the card summary and the
summary lengths now ask for up to 4096 output tokens. It has not been run on
the TL;DR bench below. Before 2026-12-21 the chain was `openai/gpt-6-luna`, then
`openai/gpt-5.6-luna`, then `minimax/minimax-m3.1-flash`. It was one model until 2026-12-14,
when a luna rate limit at 07:07 UTC failed the TL;DR and the paper step together
("rate limit cooldown", and the 429 skip is model-wide). In the local bench on
the 6 TL;DR cases (3 runs for gpt-6-luna, 2 for gpt-5.6-luna and Haiku, 1 for the rest):

| model                                                                                                                         | valid cases         | p50 / p95           | quality          | bullets past the length check | list price per 1M   |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------- | ---------------- | ----------------------------- | ------------------- |
| `openai/gpt-6-luna`                                                                                                           | 6 of 6, every run   | 15-21s / 34-102s    | 0.74, 0.74, 0.66 | 16-28%                        | $0.05 in, $0.25 out |
| `openai/gpt-5.6-luna`                                                                                                         | 6 of 6, both runs   | 15-31s / 35-80s     | 0.82, 0.74       | 7-8%                          | $0.10 in, $0.60 out |
| `minimax/minimax-m3.1-flash`                                                                                                  | 6 of 6              | 15s / 62s           | 0.77             | 12%                           | $0.15 in, $0.60 out |
| `anthropic/claude-sonnet-5-5`                                                                                                 | 6 of 6              | 20s / 58s           | 0.75             | 32%                           | $2.20 in, $11 out   |
| `anthropic/claude-haiku-5-5`                                                                                                  | 1 of 6, then 0 of 6 |                     |                  |                               | $0.10 in, $0.50 out |
| `deepseek/deepseek-v4-flash`, `qwen/qwen4-35b-a3b`, `qwen/qwen3.7-plus`, `qwen/qwen3.8-flash`, `google/gemini-3.5-flash-lite` | 0 of 6              | 403, 502 or timeout |                  |                               |                     |

Quality is the bench's blend of the bilingual check, the digest checks per
bullet and a blind judge, and it swings by about 0.08 between runs of one
model. gpt-6-luna heads the chain because it is valid on every case at half the
price of gpt-5.6-luna, and the owner asked for the cheap model first; it pays
for that in length, so gpt-5.6-luna sits second as the better writer. Savant is
the tail so that one provider's rate limit cannot empty the chain. MiniMax was
the tail until 2026-12-23; its Vietnamese judged weaker (natural-VI 0.48 against 0.46-0.67 for the lunas).
Claude Sonnet also served every case but costs 30 to 60 times more per run and
stays off this chain. Translate and
summarize run `google/gemma-latest`, then `openai/gpt-5.6-luna`, then
`openai/gpt-6-luna`, then Workers AI (the third was
`anthropic/claude-sonnet-5-5` until 2026-12-18, `openai/gpt-5.6-luna` until
2026-12-21 and `subquadratic/subq-savant-1.4` until 2027-01-01). The VI→EN
generator keeps its first 2 AnyRouter ids and the Workers AI ids, so it runs
Gemma, then gpt-5.6-luna, then Workers AI. Luna took the second slot
on both chains from `deepseek/deepseek-v4-flash` on 2026-12-23: DeepSeek had 0
successes since 02:15 UTC on 2026-12-21 (every key that serves it is out of
credit or invalid, and it has no platform route), while Gemma answered about 1
in 3 calls and Savant about 1 in 4. Luna has not been measured on translations
since it came back. Sonnet joined on
2026-12-12, when DeepSeek's route started refusing about a third of calls as
BYOK-only and the translate chain was down in 2 runs in 2 hours; in the local
model bench it served 24 of 24 translate and summarize calls. The fallback came back on
2026-12-03 (#1207): alone, gemma-latest served 189 of 2464 translate and 34
of 276 summarize calls in 24h, and the translate and summarize chains were
down in 21 and 31 of 46 runs. DeepSeek, the fallback until 2026-12-23, ran on
its own upstream, so the Gemma pool's outage did not take it too. `poolside/laguna-s-2.1` left every
generator chain on 2026-11-17: the local model bench got 404/502 on every
attempt in translate, tldr and vi→en, while luna and gemma served their cases.
The translation reviewer
(`z-ai/glm-4.6`) shares no id with any generator chain and gets a 45s budget
(`QA_REVIEW_TIMEOUT_MS`), 30s max for the first hop.

Translation review is paused in production (`TRANSLATION_REVIEW_ENABLED =
"false"`, #655). On 2026-10-13, 406 of 413 review calls failed:
`stealth/space-bunny-alpha` (0 of 484 in 7 days, now removed) and `glm-4.6`
(12 of 259 in 24 hours). Review is post-hoc QA. Translations publish at
translate time, and no site, email or Telegram query filters on the `qa_*`
columns, so the pause leaves every published translation as it was. While
paused, `qa-translations` still creates VI→EN candidates, logs one
`translation_review.paused` line, reports "review paused", and makes no
review or repair call. `gpt-6-luna` and `gpt-5.6-luna` stay off the
reviewer chain while they are on `ANYROUTER_TLDR_MODEL`, and the reviewer
(`z-ai/glm-4.6`) shares no id with it. Review timeouts no longer trip the id for
TL;DR, but the 429 skip is model-wide, so a reviewer 429 on gpt-6-luna would move
TL;DR onto its fallback for 2 minutes (#663). Re-enable after a measured probe on review prompts picks a
reviewer; the probe needs `ANYROUTER_LOCAL_API_KEY` (#656).

An id that returns 404 (`model_not_found`, BYOK-only `model_unavailable`)
is skipped by later calls of the same task in the same isolate for 15
minutes. Other tasks keep it. A 404 is not model-wide: `gemma-latest`
served other tasks after 5 of 5 cluster 404s, and in run 1f3851a2
(2026-10-10) a translate 404 on gemini left TL;DR with only luna, which
hung, so a headline-only digest shipped. A 429 skips the id for every task
for 2 minutes, because it is the account quota or the id's capacity, which
every task shares: all 1,005 429s from 2026-09-30 to 10-14 fell in one 3-hour
window (10-13 21:00-24:00 UTC) across 9 ids and 5 tasks. The quota alert
(`llm-rate-limited`) counts 429 rows in `llm_calls` and does not read the
skip map. The translate batch, the VI→EN generator and translation repair
all log task `translate`, so they share their skips. Skipped ids take no
budget slice. If every id in a chain is skipped, the ids skipped for a 404
or a timeout streak are tried again, so a dashboard fix lands at once. A
429-skipped id is not: a chain whose every id, Workers AI included, is skipped
for a 429 or the neuron cap fails with
`anyrouter chain exhausted` and sends nothing until the 2 minutes end. In
run 23b4ed50 (2026-10-13) the old fail-open re-sent each item's full chain
after the first wave, 225 translate 429s in 88 s. 5xx and timeouts never
skip.

The skip maps live in the isolate, not D1, and they did not stop a dead
id. From 10-12 to 10-14, a later call in the same run hit the same 404
within 2 minutes 82 times on space-bunny review and 11 times on glm-4.6
review, all inside the 15-minute skip. Why is not checked: a fresh isolate
per step, or the 404 fail-open when every review id was skipped, are both
guesses. Removing space-bunny (#655) is what stopped it. On the chains
since then, a persisted breaker would save little. A cross-run breaker (open a task+model after 3 failures in a row
or over half of its last 10 attempts with at least 5, skip it for 15
minutes, then send one probe) was replayed over prod `llm_calls` on
2026-10-19 with `pnpm --filter @aidr/web llm-breaker-replay`. From 10-15
to 10-19 it would have skipped 18 chat-chain attempts. 12 of them were
served. It would have saved 280 s in 4.5 days. Over all 7 days the chat
chains would have saved 4,251 s, and 3,472 s of that on ids that #655 and #663 had
removed or paused by 10-14: glm-4.6 and space-bunny review (space-bunny
served 0 of 224, and 143 of those attempts were 404s), and gemini-3-flash
and gemma-4-31b translate. The 10-13 21:00-24:00 UTC 429 window is outside
the replay, because the 2-minute map already covers 429s. After 10-14
02:43 UTC a chain id got one 404 (gemma-latest, an `unmerge-dup-check`
on 10-16), and no `call_id` sent the same id twice. Rerun the
replay before adding persisted skip state. A chain that keeps failing
is better fixed by removing the id, and `KNOWN_DEAD` in
`schedule.test.ts` keeps a removed id off every chain.

A failed `llm_calls` row keeps `response_snippet`, a JSON descriptor built
from allowlisted fields, never response text. A provider error keeps the
HTTP status and, from a JSON body, `error.code`, `type`, `status`, `param`
(a field name) and `message` (redacted, 120 chars, every token that is not
a plain word or lone number shown as `*`). A text body keeps its first 60
characters only when they are plain words (nginx's `502 Bad Gateway`);
otherwise the row says `non-json error body (N bytes)`. A rejected answer
keeps only its shape: length, first-character class, whether
`parseJson` reads it (or the error position), up to ten top-level keys
(a key no aidr prompt asks for is stored as `*`), whether it is fenced, and whether it used every allowed token. Transport
failures and timeouts keep none; `error_code` covers them. Ok rows,
`review` rows and `sensitive` calls keep none, and the logger drops any
snippet that is not a descriptor (`canonicalLlmSnippet`). Every call
whose prompt holds reader-written text (suggestions, submissions) passes
`sensitive`; `llm-reader-data-callers.test.ts` parses `worker/`, lists
each call site, and fails on any reference to `callAnyrouter`,
`completeJson` or `completeJsonWithModel` it cannot follow to a call
(aliases, re-exports, namespace aliases, computed members, dynamic
imports of `llm/call.ts` or `llm/complete-json.ts`). A caller's `validate` check logs an answer it cannot use
as `bad_output` without moving the chain on. The Telegram caption summary
logs task `caption`: an over-long answer cut to whole sentences is ok, and
`bad_output` means the answer was dropped and the caption trimmed the
source instead.

`parseJson` drops stray closers when a plain parse fails: Laguna often ends
with an extra `]`, or closes the root `}` before `,"bullets_vi":[...]`.
Without that, a translate batch is lost and a TL;DR keeps only
`bullets_en`, so VI falls back to titles. The VI→EN generator and the
translation repair parse strictly (`parseRepairCandidate`) but drop exactly
one trailing `]` or `}`; the reviewer's output gets no such allowance.

Every attempt also has a first-token cutoff (`FIRST_TOKEN_MAX_MS`, 20s): a
model that streams nothing by then is logged as a timeout and the chain
moves on, so one hang cannot eat most of a batch budget. TL;DR and the
VI→EN generator keep 20s (#679). In the 7 days to 2026-10-14 all 37 TL;DR
timeouts (luna 12, `anyrouter/auto` 11, Laguna 10, gemini 4) died at 20s,
none at the 135s slice. Hangs came in runs: in 5 runs Laguna and
`anyrouter/auto` hung back to back, retry included, and 3 of 6 luna
retries hung again; the other 3 served, so a fresh call can rescue a
hang. On translate, where the cap is 35s, Laguna hung to the full 35s 9
times in 7 days. Of the 24 translate calls it led (a slice of 50s or more,
so the 35s window applied), 20 served with no sign of a slow start
(duration minus output time at its p90 speed: median 2.9s, max 19.2s) and
3 hung to 35s; a small sample. A
35s cap fits the shared 230s TL;DR budget (four hung attempts take 140s
instead of 80s), but when hangs come in runs it only delays the same
headline fallback by a minute. The VI→EN generator served 16 of 61
attempts in 7 days, all within 6s; 6 died at the 20s first-token cap and
39 were 5xx, 404 or invalid output. A higher cap there would also need a
slice above its 25s default.
Pick chain models with a streaming probe: production always sends `stream: true` with
`response_format: json_object`, and some models (Nemotron 3 120B / Super)
answer fine without streaming but never stream a token. `wrangler.toml`
keeps the probe results behind each pick.

`google/gemini-3.5-flash` is BYOK-only on AnyRouter and 404s for keyless
calls (anyrouter#3655). `minimax/m3` has no upstream key and returns
404/502 (anyrouter#3817). Both are out of every chain.

Hard-coded Gemma/GLM/Ling flash ids 404/502'd or are BYOK-only; do not
restore them. BYOK-only ids such as SEA-LION and Gemini 3.6/3.7/3.8 are
omitted, and stealth/ox-alpha was removed after AnyRouter delisted it.

Translate runs in batches of 3 (summaries clipped, title-only retry) and
each backfill slice is its own Workflow step so a finished batch is written
even if a later slice times out.

- Score batches of 5. One model attempt stays on the 70s hang-cap. The chat
  chain passes `timeoutMs` so two batches — decision 15s, Jev 30s, then
  chat — stay inside the 5-minute `LLM_STEP` (the 120s default made two
  batches about 330s). The ingest score step is one Workflow step per
  batch, so a finished batch is kept when a later one is interrupted, and
  that interrupt is not recorded as zero items scored.
- TL;DR uses a 135s hang-cap (Laguna needs 102-119s on the ~26K-char prompt).
- Translate attempts use a 60s hang-cap so `anyrouter/auto` is not killed
  mid-route (a 25s cap made every score/TL;DR model log 0 tokens).

None of these budgets are raised by adding sources. The flood gate above is
what makes extra coverage fit inside them: `scoreItems` runs 3 concurrent
batches of 5 (15 items) inside the 5-minute score step, and the measured steady state
is ~4 new items per run. Each new source row's `maxItems` is therefore capped
at or below one score batch (5), and the whole Vietnamese + newsroom addition
is bounded at 6 items per run per source on a 26h window that dedupe then
collapses. If a future source set does not fit, the number to lower is the
source row's `maxItems` — never a hang-cap, never a batch size.

A hang, empty sanitize, timeout, or 402 advances the chain:

- `raceTimeout` aborts the fetch.
- Leftover reserves a 20s floor for two fallbacks and hang-caps at 25s so
  leftover actually reaches them.
- 402 retries the same id at the affordable token cap.
- The last failure lists every attempted id.

Translate batch failures are logged as structured JSON
(`translateItems.batch_failed` with `reason` / `batchSize` / `indexes`)
and recorded on `workflow_runs.stats.steps`, but still skip the batch so a
bad response never fails a run. Per-item token usage is attributed and
stored in `items.llm_tokens`.

## Note on "system prompt"

There is no single runtime system prompt. Each LLM step sends its own
messages per call: the scoring rubric and TL;DR instructions are
user-message prompts, and the Vietnamese style guide (`VI_STYLE`) is sent
as a system message for translate/TL;DR calls. The ranking formula and all
hide/merge bookkeeping are plain code, not prompts.

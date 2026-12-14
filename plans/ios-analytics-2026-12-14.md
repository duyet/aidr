# iPhone app analytics, 2026-12-14

Read-only look at who uses AI;DR for iPhone and how. Nothing was written to production. All counts are anonymous. No ids, emails or device identifiers appear here.

## Short answer

The app has a handful of users. The best floor from the Worker is **8 active readers on the busiest day (2026-12-10) and 1 to 3 on a normal day**. TestFlight shows 2 to 3 installs per build and one phone model sends 30 of 31 feedback notes, so the audience today is mostly the owner and a few testers. The public App Store build is 0.1.29.

PostHog holds the real usage events (screens, shares, language, notifications), but **the PostHog key available here cannot read the AI;DR project**, so feature usage, funnels, retention and the EN/VI split are unanswered. Fixing that read access is optimization 1.

## Sources and what each gave

| Source | Window | Status |
|---|---|---|
| Worker usage dataset `aidr_usage` (`agent clients` and a read-only Analytics Engine query) | 2026-11-30 to 2026-12-14 (dataset starts 11-30) | Used. Gives hits, versions, route mix, active-reader marker. |
| PostHog (MCP `exec`) | last 30 days | **Not reachable for AI;DR.** See below. |
| App Store Connect, TestFlight per-build usage and feedback (`verify-aidr-ios feedback`, read-only GET) | builds uploaded 12-11 to 12-13; feedback 12-04 to 12-14 | Used. |
| App Store Connect, Analytics Reports (installs, sessions, crashes) | ongoing request | Returns **no instances** at daily, weekly or monthly granularity. |
| App Store Connect, `ios_store_stats` in remote D1 | since 12-07 | Empty. The daily `ios-analytics` workflow posts 0 rows (see ASC row above). |
| App Store Connect, beta tester list | n/a | 403. The API key role cannot read testers. |
| D1 `push_devices` | all time | 0 rows. |
| D1 `push_device_topics` | n/a | Table does not exist. Topics live in `push_devices.kinds`, which is empty. |
| D1 `reader_reports` (client = ios) | all time | 2 rows, 1 reporter. |
| D1 `item_votes` | n/a | Has no client column, so iOS votes cannot be counted. |
| Bugsink (aidr project) | last 7 days | Reached. 23 issues seen, **0 from iOS** (all Worker and ingest). |
| Sentry | n/a | Not used for iOS. The app has no Sentry, Bugsink or MetricKit code. |
| Cloudflare zone analytics, requests with the app's User-Agent (dev builds excluded) | 2026-11-30 to 2026-12-14 | Used. Counts cached hits too, so it shows Models, Papers and event posts. |
| Cloudflare zone analytics, `/ios` page | 2026-11-16 to 2026-12-14 (28 days, sampled) | Used for the top of the funnel. |

### Why PostHog gave nothing

The MCP key reaches one project only, the AnyRouter one (id 392700). Its events are `key_created`, `checkout_*` and similar. It has no `platform` property and none of the nine iOS event names. Switching to the other project in the account returns 403. The Worker does have `POSTHOG_PROJECT_TOKEN` and `POSTHOG_HOST` set, and the token in `.env.local` differs from the AnyRouter project token. So the iOS events (shipped in 0.1.18 on 12-07) most likely land in a separate project this key cannot see. That is inferred, not proven. Nothing here shows the events are dropped, and the edge saw 182 event posts (`/api/e`) from real-app builds between 11-30 and 12-14, so the sender works.

## Headline numbers

All iOS numbers below exclude the `ios-dev` bucket (CI and local builds, version ending `+1` or `-verify`). That bucket made 51,578 hits between 11-30 and 12-14, 13 times the real app. Do not add it back. "Worker" rows count requests that ran the Worker. "Edge" rows count every request the Cloudflare edge saw, cached ones included.

| Metric | Value | Source and window |
|---|---|---|
| Active readers per day (floor) | 1, 1, 8, 6, 3, 1, 2 on 12-07, 12-09, 12-10, 12-11, 12-12, 12-13, 12-14 (none on 12-08) | Worker marker, 12-07 to 12-14. Only builds from 0.1.18 send it. |
| Peak daily active | 8 on 2026-12-10 | same |
| First-open markers | 15 (7 on 12-10, 5 on 12-11, 2 on 12-12, 1 on 12-07) | same. See caveat. |
| Repeat-day opens | 7 | same |
| Month-active proxy | 15 | same. Every first-open marker is also first of the month. |
| Weekly active readers | not derivable. The marker carries no id, so days cannot be joined | n/a |
| API hits, real app | 3,822 over 15 UTC days, peak 522 on 12-10 (edge count: 6,879) | Worker dataset and edge, 11-30 to 12-14 |
| For scale, same window | browser 77,611, web 50,880, mcp-client 16,230, Chrome extension 1,537 | Worker dataset, 11-30 to 12-14 |
| Top versions by hits | 0.1.17+330 at 27%, the two store builds (0.1.28, 0.1.29) at 10% together, the newest three (0.1.36 to 0.1.38) at 142 hits (4%) | Worker dataset, 11-30 to 12-14 |
| TestFlight installs per build | 1 to 3 (builds 449 to 544) | App Store Connect, per build |
| TestFlight sessions per build | 2 to 9 | same |
| Crashes | 0 on the 8 newest builds, 0 crash reports in the feedback list | App Store Connect, per build and feedback |
| Feedback notes | 31 (12-04 to 12-14), all with a comment, 30 from one phone model | App Store Connect |
| App Store state | 0.1.29 on sale, 0.1.34 waiting for review since 12-12 | App Store Connect |
| TestFlight newest | 0.1.38 (build 562), uploaded 12-13 | App Store Connect |
| Versions seen | 35 distinct builds in 15 days | Worker dataset, 11-30 to 12-14 |
| Language split EN/VI | not available | see Missing |
| D1 / D7 retention, funnels, sessions per user | not available | see Missing |
| Registered push devices | 0 | D1, all time. Expected, see below. |
| iOS reader reports | 2 (both "video broken"), from 1 reporter | D1, all time |
| `/ios` landing page | about 390 requests, about 350 visits in 28 days | Cloudflare zone, sampled to multiples of 10, includes bots |
| Home page for scale | 177,690 requests, 126,380 visits in 28 days | same |

### Caveats on these numbers

- **First-open marker is not "new installs".** The marker keeps its state in the app's local storage and starts at the first launch of any build from 0.1.18. A tester who upgraded from an older build, or reinstalled, counts as a first open. The 12-10 and 12-11 spike (12 markers) lines up with 0.1.28 and 0.1.29 going on sale, so some of it may be real new installs, but this is inferred.
- **Every count is a floor.** The Worker cache can answer a request before the Worker runs, and builds before 0.1.18 never send the marker.
- **The busiest install is invisible to the active-reader numbers.** Build 0.1.17+330 made 1,025 of 3,822 hits (27%) and was last seen 12-13. It predates the marker and the PostHog client. It is likely a single device refreshing in the background (inferred).
- **App Store builds are about 10% of hits.** Builds 405 and 423 (the two on sale) made 384 of 3,822 hits. The same build number can also reach testers through TestFlight, so this is an upper bound for store users.
- **Hits are not screens.** The background refresh prefetches up to 16 stories and thumbnails per run and also fetches the weekly digest. So `/api/story/:id`, `/api/thumb/:id` and `/api/week/:week` do not measure opens or Archive use. Only `/api/calendar` and `/date/:date.md` look user-driven, and that is inferred.
- **Store analytics are empty, not zero.** App Store Connect returns no report instances at all, including `App Crashes`. Either Apple has nothing above its privacy threshold for so few opted-in users, or the request is stuck. The first is likely, but unproven. The owner can check Analytics in App Store Connect.
- **One tester sends nearly all feedback.** 30 of 31 notes come from one phone model on one OS version. Treat "TestFlight users" as effectively one person plus 1 or 2 others.
- **Push registrations of 0 is expected.** The server push backend exists but `PUSH_ENABLED` is unset in `wrangler.toml`, and the app has no remote-registration code. Notifications today are local only.

## Route mix, real app, 2026-11-30 to 2026-12-14

| Route | Worker hits | Edge requests |
|---|---|---|
| `/api/thumb/:id` | 1,367 | 3,766 |
| `/api/story/:id` | 1,645 | 1,758 |
| `/api/week/:week` | 218 | 452 |
| `/api/feed` | 327 | 359 |
| `/date/:date.md` | 202 | 253 |
| `/api/e` (event posts) | not recorded | 182 |
| `/api/calendar` | 63 | 64 |
| `/api/papers` | not recorded | 27 |
| `/api/models` | not recorded | 16 |
| `/api/report` | not recorded | 2 |

Edge total for the real app is 6,879 requests. Models and Papers made 16 and 27 requests in 14 days, under 1% of traffic, so those two tabs are barely used or barely refreshed. Search and Settings make no request the dataset can mark, so their use shows only in PostHog.

Thumbnails are 55% of real-app edge requests. Of 3,765 thumbnail responses, 3,101 (82%) were a 302 redirect to the publisher's own image, 562 (15%) were a 200 with our resized copy and 102 (3%) were a 404. In the route code a 302 is the fallback when the resize fails or a recent miss is cached. The edge status counts include cached responses.

## Optimizations, ranked by expected impact

1. **Give the owner read access to the AI;DR PostHog project, then answer the open questions.** Today 0 of the requested families (feature usage, funnel, D1/D7, EN/VI split) can be read, and the app already sends the events (182 posts at the edge). Pin the AI;DR project in the PostHog MCP connection or issue a key with access to it. Cost is small and every product call below depends on it.
2. **Stop redirecting thumbnails to the publisher.** 82% of 3,765 thumbnail responses (3,101) were a 302 to the publisher's image, and thumbnails are 55% of all real-app requests. Each one is a second round trip and a full-size remote image on a phone, and the 302 is cached for only 5 minutes so it repeats. Fixing the resize path or storing a fallback copy removes the largest measured cost in the app. 102 more (3%) returned 404, which a placeholder would fix.
3. **Turn web readers into app users.** The `/ios` page got about 350 visits in 28 days against 126,380 home visits (0.28%, bots included), and active phone readers never passed 8. Install links already sit in the header, home rail and story end (`nav_click` placements), so the gap is click-through, and only the PostHog `nav_click` rows for `app_store` and `testflight` can show which placement works. Reaching 2% of home visits would be about 2,500 visits a month, seven times today. That target is a guess.
4. **Wire remote push so lapsed readers come back.** Repeat-day opens were 7 against 15 first opens. Local notifications fire only if iOS grants background time. The server push backend (trending, edition ready, weekly) is built and idle, with 0 registered devices. This is the one retention lever that is not an app-store change. The size of the effect is unknown.
5. **Submit to the store at a steady pace.** The App Store serves 0.1.29 while TestFlight is at 0.1.38, and 0.1.34 has waited for review since 12-12. Public users are nine releases behind testers, and 35 builds were active in 15 days. Submitting every few releases, so the store stays within about three of TestFlight, keeps the store audience on the current app and makes version numbers in the data meaningful.

## Missing, ordered by value

- **PostHog read access** for the AI;DR project (above).
- **A screen or feature event.** The nine iOS events are `app_open`, `story_open`, `read_original`, `open_aidr_page`, `share`, `like`, `language_switch`, `notify_toggle`, `signin`. There is none for Models, Papers, Explain, Archive, Search results, Settings or the topic filter. `story_open` carries a surface (`feed`, `today`, `weeks`, `calendar`, `notification`, `search`) but nothing else does.
- **Onboarding and permission events.** No event for onboarding done, notification permission shown or granted, or first story opened, so the install to first story funnel cannot be built.
- **A language on every event.** Language appears only on `language_switch`. The Worker usage dataset has no language field, and `push_devices` is empty.
- **A session id or per-install cohort in the Worker data.** The marker carries no id on purpose, so D1 and D7 cohorts exist only in PostHog, if at all. PostHog events use a random install id with person profiles off, so cohorts by install id are possible there.
- **App-side errors and crashes.** No SDK, so crashes are known only through TestFlight and App Store Connect, and the latter returns nothing.
- **Tester list access** (403 on the beta tester list) and **App Store analytics instances**.
- **A client column on `item_votes`**, if iOS votes should be counted.

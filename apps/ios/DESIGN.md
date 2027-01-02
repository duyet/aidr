# AI;DR for iPhone: design guide

The reference every lane follows. Plan: [plans/ios-app.md](../../plans/ios-app.md). Pipeline facts: [apps/web/ALGORITHM.md](../web/ALGORITHM.md). Audit of the five lanes: [docs/audit-2026-11-28.md](docs/audit-2026-11-28.md). Raw backend measurements: [docs/backend-measurements-2026-11-28.md](docs/backend-measurements-2026-11-28.md).

Goal: a first-class Apple news reader people open every day. Instant, offline-first, always fresh, honest about how fresh, simple.

Sources are tagged like [H1] (HIG), [A1] (Apple developer docs), [W1] (WWDC), [R1] (other). Full links in [Sources](#sources). A claim with no tag is a measurement of our own backend (labelled "measured") or a design judgment (labelled "judgment").

Method notes. The ios-design and ui-taste skills and their references were read in full. The optional Uizze reference connection returned no tool in this session, so it was skipped. Findings about Artifact, Particle and Hacker News clients are not included, because the pages could not be fetched.

## 1. Principles

1. **Open to content.** The first frame after launch is yesterday's edition from disk, never a spinner or a splash. The launch screen is the page color with the ";" mark in the middle and no text. With no edition on disk, the same mark stays in place and its dot blinks until the first one loads (`BrandLoadingView`). [H3] "Launch instantly", "Restore the previous state"; [H2] "Show something as soon as possible".
2. **Say how old it is.** Every screen that shows edition content says how long ago it was confirmed current, and says so again when offline. Never present a saved edition as live. [H10] "Consider integrating status feedback into your interface"; [R6] NYT "clearly indicates when the content was last updated" (third-party review).
3. **Cache first, network second.** Paint from disk, revalidate in the background, swap in new data without moving what the reader is looking at. This is stale-while-revalidate. [R1] RFC 5861; [R3] Reeder keeps your position and lets new items fill in above it.
4. **Native structure, glass on the system layer only.** Tab bar for peers, navigation stack for drill-down, sheets for bounded tasks, system search. Custom glass only on a few controls, never in the content layer. [H1], [H12], [H13] "Don't use Liquid Glass in the content layer", [A23] "Reduce your use of custom backgrounds".
5. **Calm by default.** One optional notification a day, at a time the reader chose, with honest copy. No badges, no streak threats, no re-engagement pings, no marketing. [H5] "Build trust by accurately representing the urgency"; [H6] "Avoid sending multiple notifications for the same thing"; [R2] guideline 4.5.4.
6. **Content before chrome.** The first headline starts in the top third of Today. One accent colour (the AI;DR yellow). Controls that change the view live behind one button, not in a row of icons. [H19]; ui-taste "one accent, locked".
7. **Everything scales.** Text styles through accessibility sizes, VoiceOver labels on every icon-only control, 44 pt targets, Reduce Motion and Increase Contrast honoured, light and dark both real. [H15], [H16], [H14], [W5] reading-app accessibility.
8. **Two editions, no fallback.** VI and EN never stand in for each other. Every state string exists in both. Offline, empty and error copy are localized, not translated at runtime.
9. **Prove it on the real surface.** A lane is done when the CI screenshot shows the state, in the appearance it claims (see the audit: five lanes captured "dark" screenshots that are light).

## 2. Freshness and offline architecture

### 2.1 What the backend does today (measured 2026-11-28)

Raw headers are in [docs/backend-measurements-2026-11-28.md](docs/backend-measurements-2026-11-28.md). Summary, and two corrections to the working assumptions.

| Endpoint              | No `?lang=`                                                        | With `?lang=en` (or `vi`)                                                                              |
| --------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `/api/feed?days=3`    | `private, no-store`, ETag present, `Vary: Cookie, Accept-Language` | `public, max-age=60, s-maxage=120, stale-while-revalidate=300`, ETag, edge HIT/MISS                    |
| `/api/public`         | `private, no-store`, ETag                                          | `public, max-age=120, s-maxage=300, swr=600`, ETag                                                     |
| `/api/story/:id`      | `private, no-store`, no ETag                                       | `public, max-age=300, s-maxage=600, swr=3600`, no ETag                                                 |
| `/api/week/:week`     | `public, max-age=60, s-maxage=300, swr=600` (open week), no ETag   | same, language-neutral                                                                                 |
| `/api/feed/freshness` | `public, max-age=60, s-maxage=120`, 164 bytes                      | same                                                                                                   |
| `/api/thumb/:id`      | needs `?u=<image_url>`, else 404 `no-store`                        | with `u`: 302 to the publisher image, `public, max-age=300` (resize did not happen for 2 of 2 samples) |

Corrections.

- **The no-store behaviour is not inherent.** The server downgrades to `private, no-store` only when the URL has no single explicit `lang` (`localeCacheControl` in `apps/web/src/lib/locale-url.ts`). The app should always send `?lang=`. Then URLCache can store the JSON and the Cloudflare edge serves it.
- **ETag exists on feed and public, and 304 works.** `If-None-Match` on `?lang=en` returned 304 (0 bytes). But the tag changes on every cache fill because `getFeed` puts `updatedAt: Date.now()` in the body (`feed-queries.ts:585`). On the default URL two calls a second apart give different tags. Measured: `/api/feed?days=3&lang=en` and `&lang=vi` differ only in `lang` and `updatedAt`. `/api/story/:id` differs only in `permalink`.
- **Therefore `Feed.updatedAt` is the server's response time, not an edition time.** Do not show it as "updated". Edition time comes from `/api/feed/freshness` (`latestRun.finishedAt`). At measurement time the newest run had finished 25 min earlier while `lastFetchedAt` (newest item ingested) was 56 min old. Units differ: `updatedAt` is milliseconds, `lastFetchedAt` and run times are seconds.
- Payload sizes (measured, br/zstd): feed `days=1` 25 KB, `days=3` 106 KB (343 KB raw), `days=7` 277 KB, public 10 KB (29 KB raw), freshness 164 B. 153 items in 3 days, 130 with `image_url` on 20+ publisher hosts.
- Cadence: a run starts every 30 minutes with a 25 minute coalesce (ALGORITHM.md). A reader gains nothing from polling faster than the edge TTL of 120 s.

### 2.2 One cache for everything: ContentCache

> **Status (kit lane).** The first cut is in `AIDRKit/Sources/AIDRKit/ContentCache.swift` and `ContentClient.swift`: `ContentKey` (feed, story, day, week, month), `ContentMeta` (fetchedAt, validatedAt, etag, provisional, schema), a synchronous file-backed `ContentCache` (one envelope file per key, excluded from backup, LRU cap on stories and days, `size()`/`clear()`), `ContentKey.freshness` (fresh, stale, final) and `ContentClient` (conditional GET, single flight per key, `?lang=en` on story because the app builds permalinks itself, and `?lang=<reader>` on feed because `briefCards` come only in the language asked for). Today, Brief, Story and Settings read it through `ContentClient` (`feed`, `story`, `cachedFeed`, `cachedStory`); `SnapshotStore` and `StoryCache` are gone. Not built yet: the `/api/feed/freshness` probe, `ContentLoader` streams, `NetworkMonitor`, the images tier.

Replace `SnapshotStore` with these types in `apps/ios/AIDRKit/Sources/AIDRKit/Content/`. Migrate every caller (TodayStore and each new lane store) in the same change, then delete `SnapshotStore`. Do not keep two caches that can disagree.

```swift
public enum ContentKey: Hashable, Sendable {
  case feed                       // /api/feed?days=3&lang=<reader>  one entry, stories in both languages, cards in the reader's
  case publicEdition(Lang)        // /api/public
  case story(id: String, Lang)    // /api/story/:id  (differs per language only in permalink)
  case week(String)               // "2026-W48"
  case freshness                  // /api/feed/freshness
}

public struct ContentRecord: Codable, Sendable {
  public var key: String          // stable string form of ContentKey
  public var fetchedAt: Date      // bytes last downloaded
  public var validatedAt: Date    // server last confirmed these bytes are current (200, 304, or unchanged probe)
  public var editionAt: Date?     // latestRun.finishedAt when known
  public var newestItemAt: Date?  // lastFetchedAt
  public var etag: String?
  public var schema: Int          // bump to drop incompatible entries
}

public actor ContentCache {       // disk + small memory layer
  public init(directory: URL = ContentCache.defaultDirectory)
  public func read(_ key: ContentKey) -> (data: Data, record: ContentRecord)?
  public func write(_ data: Data, record: ContentRecord, for key: ContentKey) throws
  public func markValidated(_ key: ContentKey, at: Date, edition: Date?)
  public func evict(now: Date)    // see 2.7
  public func clear()             // Settings: Clear cache
}

public actor ContentLoader {      // the only thing a screen talks to
  public func updates<T: Decodable & Sendable>(_ key: ContentKey, as: T.Type)
      -> AsyncStream<ContentState<T>>
  public func refresh(_ key: ContentKey, trigger: RefreshTrigger) async -> RefreshOutcome
}
public enum RefreshTrigger { case launch, foreground, pullToRefresh, retry, pathRestored, background }
public struct ContentState<T: Sendable>: Sendable {
  public var value: T?            // decoded from cache first, then from network
  public var record: ContentRecord?
  public var phase: Phase         // .idle, .refreshing, .failed(FetchFailure)
  public var freshness: Freshness // .fresh, .aging, .stale, .old (see 2.3)
}
```

Rules.

- Store the server's bytes untouched (exact replay, ETag stays valid). Decode on a background actor. Never decode in `body`.
- `APIClient` gains `get(_:query:ifNoneMatch:)` returning `.notModified` or `.body(Data, etag)`. Always add `?lang=<reader>` to feed (`briefCards` come only in that language; a saved feed with cards only in the other one is asked for again) and to story and public (permalink and stories are localized).
- Single flight per key. A pull to refresh that arrives while a foreground refresh is running joins it.
- Files. JSON in Application Support (survives low-disk purges, needed for the offline promise); images in Caches (regenerable). Set `isExcludedFromBackup` on both, every time you write [A22]. Use `.completeUntilFirstUserAuthentication` file protection so a background refresh can read and write after the first unlock [A21].
- Why not SwiftData: the payload is server bytes keyed by URL, replayed exactly, with no queries. Read state and saved stories are user data with queries; they may use SwiftData later (judgment; [A17], [W10]).
- The cache directory is injectable. If widgets ship, moving it to an App Group container is a one-line change. Free Apple IDs used with Sideloadly may not get App Groups, so decide at Phase 4 (judgment).
- `NetworkMonitor` (one `NWPathMonitor` wrapper, `@Observable`, started at launch) [A12]. Use it to (a) show the offline state, (b) trigger one refresh when the path returns to satisfied, (c) skip discretionary prefetch on constrained or expensive paths [A10], [A11]. Do not use it to veto a request; try the request and let it fail, then show the cache (judgment; [A9] documents the failure the app will see).

### 2.3 When to refetch (TTL per endpoint)

The edge TTL is 120 s and an edition lands every 30 min. Policy is three bands per key. "Probe" means `GET /api/feed/freshness` (164 bytes, edge-cached).

| Key             | Fresh (no network)                                     | Aging (silent revalidate) | Stale (label + visible refresh) | Notes                                                                       |
| --------------- | ------------------------------------------------------ | ------------------------- | ------------------------------- | --------------------------------------------------------------------------- |
| `feed`          | validated under 2 min ago                              | 2 to 35 min               | over 35 min                     | "Old edition" notice over 24 h. Keep the entry forever until replaced.      |
| `freshness`     | under 60 s                                             | n/a                       | n/a                             | matches `max-age=60`                                                        |
| `publicEdition` | under 5 min                                            | 5 to 35 min               | over 35 min                     | Used by background refresh, notification, widgets. 10 KB instead of 106 KB. |
| `story`         | under 10 min                                           | on open, if over 10 min   | n/a                             | Paint from the feed item first, then enrich from `/api/story`.              |
| `week`          | closed week: forever; `provisional: true`: under 5 min | on open                   | n/a                             | 12 KB                                                                       |

How to refresh the feed (launch, foreground, pull, path restored):

1. If fresh, do nothing but update the label. Done.
2. Probe. If `latestRun.id` and `lastFetchedAt` equal what the record stored, call `markValidated` and stop. No 106 KB download. (The run id changes every 30 min even when no new item arrives, so ranking and TL;DR changes are not missed.)
3. Otherwise `GET /api/feed?days=3&lang=<reader>` with `If-None-Match`. 304 means validated. 200 means store and publish.
4. If the probe fails, fall through to step 3 once. If that fails too, keep the cache and set the failure phase.

Until the backend makes the tag stable (ask B1), 304 only hits inside the 120 s edge window. The probe is what saves the bytes.

### 2.4 Background refresh

- Use `BGAppRefreshTaskRequest` with id `oneni.aidr.app.refresh` (already in `project.yml`) and the SwiftUI `.backgroundTask(.appRefresh(_:))` scene modifier [A6], [W2]. The system gives up to 30 seconds [A1]. It does not guarantee a start time, only "not before" `earliestBeginDate` [A3].
- Budget is not published. The system aligns refresh with app usage history: frequently used apps are more likely to be scheduled [W1]. Low Power Mode disables background refresh [A7]. So the app must be fully correct with zero background runs. Launch refresh is the primary path, background is a bonus.
- Schedule on every move to background and at the start of each handler (a new submit replaces the old one [A2]). `earliestBeginDate`: if the daily notification is on, the next (notification time minus 30 min); otherwise 60 min from now.
- Handler work, time-boxed to about 20 s: probe, `publicEdition` (10 KB), feed only if the probe says changed, top-N image prefetch, then `NotificationPlanner.replan` and `WidgetCenter.reloadAllTimelines()`. Save after each step. Stop at once on cancellation: observe it with `withTaskCancellationHandler` [A6].
- Do not use `BGProcessingTask` (for heavy, deferrable work [A1]) or a background `URLSession` (for large transfers [A1]). The payloads are small.
- Settings shows a one-line hint only when `backgroundRefreshStatus == .denied`. Never when `.restricted` [A7].
- To test on a device: the private `_simulateLaunchForTaskWithIdentifier` debugger call [A5]. Never ship it.
- Later, silent push removes the guessing: `content-available: 1`, `apns-priority: 5`, `apns-push-type: background`, rate limited above 3 per hour [A1]. The 30 minute cadence (2 per hour) fits. See backend ask B6.

### 2.5 Images

Measured: 130 of 153 items carry an `image_url` on more than 20 publisher hosts, some over 1 MB. `/api/thumb` currently redirects to the publisher.

Conflict to resolve. The plan says "images in a 200 MB URLCache". URLCache follows each publisher's headers, which vary and are often no-store, so it is not a reliable offline store [A8]. Decision: an app-owned `ImageStore` in AIDRKit.

- `ImageStore` actor. Key = SHA-256 of the URL plus a tier. Tiers: `row` (240 px longest side), `hero` (1200 px), `share` (original, memory only). Downsample at decode with ImageIO `kCGImageSourceThumbnailMaxPixelSize` [A20] so a 1 MB hero never becomes a 1200x800 bitmap in a row. Store the downsampled JPEG (q 0.8).
- Budget: 150 MB on disk, LRU by last access, 30 day max age. Memory: 40 MB `NSCache`. At the tier sizes that is roughly 600 heroes or 10,000 rows (estimate, not measured).
- Prefetch after each successful feed refresh: the 8 digest hero images and the first 20 row thumbs, 3 at a time, at most 6 MB per cycle. Skip on Low Data Mode and expensive paths unless the reader turned on "Download images on cellular" (default off) [A10], [A11]. User-initiated loads always go.
- A failed or missing image shows a category-coloured placeholder with the same aspect ratio. No layout shift. Never a black tile (see audit).
- Notification attachment: the `hero` tier file, copied to a temp URL. Limit for images is 10 MB [A13]. An invalid attachment makes the system drop the whole request, so on any attachment error schedule text-only [A13].
- Aspect. Most `image_url` values are link-preview cards (about 1.91:1, often with baked-in headline text). Never centre-crop them into a square. Rows use a 16:9 box or no image; the hero uses the image's own aspect ratio, capped at 60% of screen height.

### 2.6 Retry and backoff

- User-initiated (pull, "Try again"): one attempt, 15 s timeout, no hidden retry. Failure shows inline and keeps the cache.
- Automatic (launch, foreground, path restored): attempts at 0 s, 10 s, 60 s, 5 min, then stop until the next trigger. Add 20% jitter. Reset on success or on a fresh foreground. Honour `Retry-After` on 429 and 503.
- A 304 and a probe-unchanged both count as success.
- Treat NSURLErrorNotConnectedToInternet and NetworkConnectionLost as "offline", everything else as "couldn't refresh" [A9].
- Background path never retries; the next scheduled task is the retry.

### 2.7 Eviction

| Store         | Keep                            | Evict when                                |
| ------------- | ------------------------------- | ----------------------------------------- |
| feed          | 1 entry                         | replaced; never expires (offline promise) |
| publicEdition | 1 per language                  | replaced                                  |
| story         | 300 most recently opened, 30 MB | LRU, checked once a day                   |
| week          | 60, 1 MB                        | LRU by week                               |
| images        | 150 MB                          | LRU by last access, over 30 days          |
| everything    |                                 | `schema` bump, or Settings: Clear cache   |

Run `evict(now:)` at most once a day on a low-priority task after launch. iOS may also purge Caches while the app is not running [A8]; images must be re-fetchable.

### 2.8 Freshness UX

Two timestamps, never confused.

- **Checked** = `validatedAt`. The last time the server confirmed the content is current. This drives the visible label, because it is the claim the app can honestly make.
- **Edition** = `editionAt` (latest run finish) and **newest story** = `newestItemAt`. Shown only in the details popover.

Strings (RelativeDateTimeFormatter, abbreviated unit style, locale from the reader language) [A27]. Tick once a minute with `TimelineView(.everyMinute)`.

| Where                                              | EN                                                           | VI                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Today, under the date title                        | 36 stories · Updated 3m ago                                  | 36 tin · Cập nhật 3 phút trước                                                   |
| Tap the label (popover)                            | Checked 3m ago. Edition built 25m ago. Newest story 56m ago. | Đã kiểm tra 3 phút trước. Bản tin tạo 25 phút trước. Tin mới nhất 56 phút trước. |
| Refresh just ran, nothing new                      | Up to date (label shows this for 3 s, then the time)         | Đã là mới nhất                                                                   |
| Offline, cache exists                              | Offline · Saved 2h ago                                       | Ngoại tuyến · Đã lưu 2 giờ trước                                                 |
| Refresh failed, online                             | Couldn't refresh. Showing the edition from 3h ago. Try again | Không làm mới được. Đang hiển thị bản tin từ 3 giờ trước. Thử lại                |
| Stale over 24 h                                    | This edition is from yesterday. Pull to refresh.             | Bản tin này của hôm qua. Kéo xuống để làm mới.                                   |
| Edition looks delayed (no run finished for 75 min) | Newer stories are delayed.                                   | Tin mới đang chậm.                                                               |
| First launch, offline, no cache                    | Connect once to load today's edition. [Try again]            | Kết nối một lần để tải bản tin hôm nay. [Thử lại]                                |

Where it shows.

| Screen                     | Freshness                                                                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Today                      | Label under the date title. Offline or failed state is one banner row directly under the masthead, not a second label.                    |
| Story                      | Nothing while online. When offline: a quiet "Saved copy" tag next to the source line. Links that need network open Safari and fail there. |
| Brief                      | Cover page shows "Edition of 28 Nov · 8 stories · 2 min". End page shows "Updated 3m ago. Next check when you open the app."              |
| Calendar, Weeks, Day, Week | Past editions are immutable. No freshness label. Current month and open week show the Today label.                                        |
| Settings                   | Row: "Last checked", row: "Stored on this iPhone: 38 MB. Clear".                                                                          |
| Widget                     | "Updated 07:32" via `Text(date, style: .time)`. Never hide stale content behind a placeholder [H17].                                      |

New-stories pill. A refresh result never moves the list under a reader's finger.

- Compare ids of the new feed with the displayed one. If the reader is within the first screen and not scrolling, apply it silently with no animation for unchanged rows.
- Otherwise keep the old list, store the new one as pending, and show a pill under the nav area: "↑ 3 new stories" / "↑ 3 tin mới". Tap: scroll to top and apply. It disappears when the reader reaches the top. Same idea as Reeder, where new items "fill in above" the saved position [R3].
- No count when it is a re-rank of the same ids.
- Pull to refresh uses `.refreshable` [A16]. The system spinner is the only progress indicator [H9]. One light haptic only if new stories arrived; none otherwise. Haptics supplement the visible change, never replace it.

Loading and empty states.

- Never a skeleton when a cache exists. A skeleton only on first-ever launch, shaped like the final rows [H2].
- Never `ProgressView` on a full-screen white page.
- Empty or failed with no cache uses `ContentUnavailableView` [A28] with one action.
- VI never falls back to EN. A day with no Vietnamese TL;DR shows "Chưa có bản tiếng Việt cho ngày này" with a link to the story list, not English bullets.

### 2.9 How each screen reads the cache

| Screen                | Reads                                                                  | Cold start               | Refresh trigger                          |
| --------------------- | ---------------------------------------------------------------------- | ------------------------ | ---------------------------------------- |
| Today                 | `updates(.feed)`                                                       | cache or first-run state | launch, foreground, pull, path restored  |
| Story                 | feed item first, then `updates(.story)`                                | instant from feed item   | on open if over 10 min                   |
| Day (calendar, weeks) | `.feed` if within 3 days, else the day page JSON the archive lane owns | cache                    | on open                                  |
| Week                  | `updates(.week)`                                                       | cache                    | on open if provisional                   |
| Brief                 | `.feed` (tldr bullets, images)                                         | cache                    | same as Today                            |
| Widget                | `.publicEdition` from disk only                                        | last snapshot            | app reloads timelines after each refresh |
| Notification planner  | `.publicEdition`                                                       | n/a                      | after every successful refresh           |

## 3. Backend asks

Small, concrete, no change made by this work. Each ties to a measurement above.

- **B1. Stable ETag per edition.** Remove `updatedAt: Date.now()` from the hashed body, or set it to the edition time. Then the same edition gives the same bytes, so `If-None-Match` returns 304 for the whole 30 minutes, not just inside a 120 s edge window. `apps/web/src/lib/feed-queries.ts:585`; same check for `servePublicApi`.
- **B2. ETag on story and week.** Wrap `/api/story/:id` and `/api/week/:week` in the existing `withEtag` (`apps/web/src/lib/etag.ts`).
- **B3. Make the explicit-lang variant the documented client contract.** The day page already uses it. Document "native clients send `?lang=`" in the API notes, and keep `Vary` unchanged.
- **B4. Freshness endpoint.** Today: `{lastFetchedAt, latestRun:{id, startedAt, finishedAt, failed, degraded}}`. Ask for an `editionAt` (time of the latest `tldr_snapshots` upsert, which is what readers see) and an ETag. The app uses `latestRun.id` and `lastFetchedAt` as the change token until then. Note `degraded: true` was set at measurement time; the app must not show an error for it.
- **B5. Thumbnails.** `/api/thumb/:id?u=` answered 302 to the publisher for 2 of 2 samples, so the 144 px resize did not run in production. Investigate the `IMAGES` binding. Ask for fixed variants (`w=240`, `w=1200`) and a `thumb_url` field on feed items so the app does not rebuild the URL. Today rows and the notification attachment rely on a small image.
- **B6. Push later.** Silent push (`content-available`) at each new edition, and an alert push with `mutable-content` plus a Notification Service Extension to attach the image (30 s limit) [A14]. This closes the known gap that a local notification carries what the last refresh saw. Needs a device-token table, a privacy-manifest line, and no account.
- **B7 (optional). Smaller default.** Today only needs about 2 days. A `days=2` default for the app would cut the payload; measured `days=1` is 25 KB and `days=3` 106 KB compressed.

## 4. Screen patterns

Each block is the rule, then do and don't. The lanes own the code. Audit findings are in the audit file.

### Navigation

Four tabs: Today / Hôm nay, Feed (the same word in Vietnamese), Archive / Lưu trữ, and Search / Tìm kiếm as the system search tab (`Tab(role: .search)`) [A25], [H8]. The app opens on Feed. Archive holds Weeks and Calendar as a two-button segment at the top (remembered in `aidr.archive.segment`); each keeps its own navigation stack, and the segment bar steps aside while a page is pushed. A hashtag or keyword tapped anywhere (story tags, the story peek, a long press on a highlighted name in Feed) opens the Search tab with that query. The story peek under a long press is a compact card (row-sized picture, headline, source) over the menu (Open, Like, Search, Share, Copy link), so it comes up at once on a tall row with a large picture; tapping still opens the story. A "#..." query also matches as one phrase in a tag or in either headline, so a trending chip never opens an empty page. Under the exact hits, "Related stories" lists up to ten that share some of the words or two tags. With no exact hit the search relaxes (tester feedback, "Not found when search"): any word counts, also in the other language's headline or summary at half weight, a common word counts when nothing rarer matched, and the closest stories lend their tags. When even that finds nothing, "Top stories today" lists the newest day's stories, so a search never ends on a bare "No results". Settings is a sheet behind the sliders button, which only Today carries (`settings-button`). The iOS look uses the system font for titles and body (`ReaderPrefs.headFont = .sans`). Newspaper keeps serif. A saved serif title stays serif. Labels are sentence case, never letter-spaced capitals; mono is for numbers only.
Do: draw no scroll edge effect under the tab bar on Today, Archive and Search (`aidrNoTabBarBand`; testers asked twice for no blur band, #1239 and #1242); a story has no bottom bar of its own: its actions (Read original and aidr.today links, then like, sources, share and more in quiet capsules) sit inline under the tags, before Read next. The owner asked for this over a floating bar that covered the text. The four tabs stay under every story, wherever it opened (a notification's story is pushed on Today, not shown in a sheet): on iOS 26 the system tab bar tucks into its minimized Liquid Glass form as the page scrolls down (`tabBarMinimizeBehavior(.onScrollDown)`; iOS has no way to open it already minimized). The story page on screen hands its own vertical scroll view to UIKit (`setContentScrollView(_:for: .bottom)`, `StoryTabBarScrollTarget`): left to itself UIKit watched the sideways story pager, which never scrolls down, so the bar never minimized, and a tap on it brings the four tabs back. iOS 18 to 25 has no minimized form, so the standard bar stays. The story scrolls under the glass with no edge band, its end, actions and toasts sit above the bar, and the picture viewer and Safari still cover the whole screen.
Don't: add a fifth tab; put a search field inside Today; ship the story hero zoom (`StoryZoom.enabled`) before a device check.

**iPad, regular width.** Text pages keep the 680 pt column. The story picture is a rounded card in that column under the bar, with no fade and no pull stretch (edge to edge is a phone layout). The Feed cover and its earlier-day pages follow the same Automatic, List or Grid choice as Today: Automatic and Grid draw cards, two across in portrait and three in landscape, in as many whole rows as the page holds; List is the reading column with up to eight stories. Under two columns of room, or at an accessibility text size, they are the list. The layout button sits on the cover beside Suggest a story. Weeks is three cards across up to 1000 pt from a 900 pt pane, with the newest week's picture beside its words. Split View in compact width is the phone layout.

### Components

One system, assembled from these parts only (approved design proposal, 2026-12-11).

- **Corner radii.** `Radius.mark` 4 for marks and small tiles, `Radius.picture` 12 for pictures, thumbnails and fields, `Radius.card` 20 for cards and panels, and capsules. No other value. The share composer and the share card keep their own radius, which the reader styles.
- **Three control styles.** Glass (`aidrGlass`, `aidrGlassButton`) only for bars, sheets and buttons that float over content, grouped in one glass container. The quiet capsule (`QuietCapsule`, the page ink at 6%) for actions inside content. The signal pill (`aidrGlassButton(prominent: true)` tinted `Palette.signal`) for the one main action of a screen. Paper, never glass, for rows, cards, chips and banners.
- **One meta line** (`MetaLine`, `RowMeta`): the topic dot and name, then the source's mark and name, then the age. When space runs out the topic name goes first. At accessibility text sizes it is plain wrapping text (`RowMeta.text`, the words VoiceOver reads) with the badges under it: the row's age, count and badges refuse to shrink, and one row wider than the screen widened all of Today and cut every line on both sides.
- **Section headers** are sentence case. Mono is for numbers only.
- **Offline.** One `OfflineBanner` with one wording on every tab: "Offline · Saved 2 hr. ago" / "Ngoại tuyến · Đã lưu 2 giờ trước".

### Source marks

Do: a 16 pt mark beside the source's own name wherever a publisher is named (rows, the Feed page, Read original, the sources capsule), 20 pt in the sources sheet. Official assets, unchanged apart from scaling, bundled for the busiest hosts (`SourceMarks` in AIDRKit, `mark-<key>` in the asset catalog). A letter tile on a stable tint for every other host. The credit line in About names every bundled mark's owner. A mark is removed when its owner asks. App Store screenshots show letter tiles only. VoiceOver reads the name, never "logo"; E-ink draws the mark in grey.
Don't: show a mark alone, recolour or redraw one, or use a mark anywhere that is not next to that source's name or link.

### Today

Do: masthead with the date as the title (not the app name [H19]); one freshness line; one topic button in the toolbar that opens a sheet (below); the logo and "AI;DR" are the title and a quiet menu (a small muted chevron), so iOS 26 draws no glass capsule behind them (`aidrHiddenSharedBackground`); system search in the Search tab, not on Today [A25], [H8], [W6]; ranked list with source, category colour and age; read stories dim to secondary; restore scroll position when returning within 30 minutes.
Don't: stack more than three rows of chrome above the first headline; show unlabeled icon segments ("=" and "≡"); put the app name as a nav title; show a count the reader cannot explain; mutate the list while scrolling; show black or centre-cropped thumbnails.

**Under the brief.** The brief is the start of the day, not the end of the page. After "Show more", `MoreSection` lists every other story of the day under "More today" / "Thêm hôm nay", in rank order, in the same row style as the ranked list, with the chosen tag. First, under "For you" / "Dành cho bạn", up to 5 of those stories on the reader's interests, with a line that names them; a tag or "Only my topics" makes it step aside. A story the brief shows is not listed again; one that "Show more" lifts into the brief leaves this list. Then "Load earlier day" / "Xem ngày trước đó" appends the previous day under its date, one day per tap, until the server has none. A day comes from the saved 3-day feed when the feed holds all of it (its oldest day is cut off by the 72-hour window), else from `/api/feed?days=1&before=` as the web's feed pages back. Fetched days are kept in memory only; a new edition day starts over. A failed load says so and keeps the button. No sign-in. The list is a `LazyVStack`. Ranked mode is unchanged.

**Topic sheet.** A `Menu` with every topic and tag one per row ran off the screen. `TopicSheet` is a medium or large sheet with a drag indicator and the system's own background (glass on iOS 26), titled "View" / "Hiển thị" with Done on the same line. Top to bottom, in the order a reader decides: Show (the brief, all stories); "Stories in the brief" (brief only); Topics with the "Only my topics" switch in a card under them; Trending tags; Daily picks. The controls are capsule buttons, not segmented pickers, so each keeps its own accessibility id. Rule (owner's TestFlight note, build 473): every control shows its state and changes the page. So: the brief's lengths come from the brief (`BriefLength`): each step shorter than it, then the whole brief by its row count ("All 14" / "Cả 14"), never a 16 it cannot fill, and no control at 8 rows or fewer. Every topic is offered (`TodayStories.offeredInterests`; owner's note, build 502, "why only have a few categories", which supersedes the build 473 rule for topics): the ones with a story first with their count, then the others faded (60%) with no count, still selectable so a reader can set interests the day does not cover. Those faded topics wait behind a "More topics" / "Thêm chủ đề" row that opens in place and keeps the sheet open, so the sheet stays short with seventeen chips (the sheet opens at the medium detent and the full list is taller than it); the row folds again, and a topic the reader follows moves up beside today's topics, so what they follow is never hidden. With no story on the page at all there is nothing to fold away and every topic shows. Each chip wears its topic's SF Symbol in the topic color (`ReaderInterest.symbol`, defined once and shared by these chips, the interests tiles and rows and the taste test; no two topics share one, so AI engineering is a terminal, no longer the code brackets of Open source); a followed chip fills with the primary color. Topic counts, tag chips, "Only my topics", the For you and More today lists, All stories and the day header's count all read one set, `TodayFilter.stories`: the newest day's stories plus the ones the brief cites (`TodayStories.scope`), less the ones the reader hid, so a chip's count is always what the switch then shows: the day starts at midnight in the audience zone, so just after it the new day holds a few stories while the brief still cites yesterday's (measured 2026-12-13 01:38 ICT: 5 stories on the new day, 13 brief bullets all on the day before), and counting the new day alone left four topics and no trending tag. The caption under the heading says what the counts count ("18 stories in the brief and today") and what following does and what faded means. The switch shows what is in force: with no topic followed it is off and disabled, and unfollowing the last topic turns it off. "Clear filter" / "Bỏ lọc" sits on the Topics heading only while the switch or a tag narrows the lists; it turns the switch off, clears the tag and keeps the topics. There is no "All topics" capsule: it read as selected next to picked topics and next to the switch. Tags are at most 6, each on 2 or more of today's stories (`TodayFilter.tagLimit`, `tagFloor`): a tag that keeps one story is a link, and Search lists the rest. Daily picks are pages, so they are rows with a chevron in a card, not capsules that look switched off. A choice applies at once. Topics are a multiple choice: a topic, the switch or Clear filter keeps the sheet open and Done closes it; Show, the length, a tag and a daily pick close it. A tag no row of the brief carries leaves a line saying so in place of the brief. The bar's button reads "All topics" ("Chủ đề" in Vietnamese: the longer name plus the logo's chevron pushed Settings into the bar's overflow menu at the largest text size), the tag, or, with the switch on, the topics the lists keep ("Papers & research", "2 topics"). iOS moves a bar item that does not fit into "More", and the button was gone from Today once a long topic ("Data centers & energy", "Trung Quốc, địa chính trị") sat beside the logo. So the name is cut at 88 pt (`TopicMenu.nameWidth`) and the bar's two text items keep one size at every text size (`TopicMenu.barFont`), as UIKit's own bar items do; a long press shows them large (Large Content Viewer, with the topic's SF Symbol or the timeline's). `Font.inter` and `Font.headline` bake the system text size into a point size, so a `.dynamicTypeSize` cap does not shrink them: at AX5 the logo's wordmark grew to 204 pt and pushed the topic button and Settings into "More" (CI proves AX5 now). The logo mark, the button and Settings fit an iPhone 375 pt wide. The accessibility label keeps the full name and the id stays `topic-menu`; the sheet shows the name whole. Every capsule has a 44 pt tap target.

**Timeline menu.** Owner's TestFlight note, build 449: the logo and name in Today's bar open a `Menu` that switches what Today lists: News (the default), Paper of the day (the newest pick with the earlier picks under it) or Model releases. The paper and model pages are reused as Today's list, without their own title. The name beside the logo follows the choice (AI;DR, Papers, Models). The choice is saved in `ReaderPrefs.timeline`. The topic button shows only on News. In a window narrower than the narrowest iPhone (370 pt, `TodayBarLayout`; a narrow iPhone-app window on a Mac), the topic button is its symbol alone, before anything else gives: the bar squeezed the logo menu and the topic button down to a bare chevron each (owner's TestFlight note, 2026-12-14: "Fix missing logo and dropdown label on small screen"). The mark and the name are never what gives way.

### Story

Do: system navigation bar or a standard back button so edge-swipe back works; content scrolls under the bar with the system scroll edge effect [A24]; headline, source and time, hero at its own aspect ratio, AI;DR summary, one primary action "Read the source" (Safari view), one Share menu (link, copy AI;DR text, image), sources list. Paint from the feed item at once. Headline first (owner, 2026-12-23, story screen only): the language switch is one compact "EN / VI" capsule in the bar's trailing slot (`StoryLanguageSwitch`, each side a 44 pt target, the shown language bold); the image credit is small white text on the picture, bottom trailing, over a soft dark glow, not a box and no longer under the picture (this supersedes the older owner decision, build 0.1.22, that put it under the picture; the Feed page keeps its credit as it was; at accessibility text sizes it wraps and the picture count stacks above it, and the actions are two rows, sources then like, share and More); one line of small text, topic and age, is all that sits above the headline; the action row is Read original, N sources, then like, share and More, and the aidr.today link is an item in More (`story-read-page`).
Don't: let body text pass under the status bar or a floating button; show "Suggest a story" on every story (it belongs in Settings or the overflow menu); duplicate the headline in a cropped hero.

### Calendar and Weeks

Both live in the Archive tab, switched by its segment.

Do: month grid where intensity shows the number of stories and today has a ring (a cell's face is 40 pt on a 44 pt row pitch, so the tap target stays 44 pt tall); under the grid, tap a day and see its stories (owner, 2026-12-23): the day as a serif heading ("Monday, November 30") with a trailing "All 118 >" link to the day page, then the day's top stories (up to 5, from the day page JSON the preview already loads) as compact rows with no divider lines: number, headline up to 3 lines (whole at accessibility text sizes), one "Topic · source" line, a 52 pt square picture on the right only when the story has one; a row opens its story, or the day page when it has no id; week rows link to the week page; month arrows with a 44 pt hit area; at accessibility text sizes the month keeps its seven columns, so a day's number is as large as its column allows on a 56 pt face, and the month title, the legend, the day heading, the week heading and the Weeks and Calendar buttons stack; Weeks as a plain list of issue number, date range, intro line. A week page is previous and next, then the week in words on a flat panel with no pictures, then the "ranking" heading over the story cards.Don't: draw dashed outlines for 14 empty cells (use no fill); rely on colour alone for the heat scale (also expose the count to VoiceOver); mix a freshness label in (archives are immutable).

### AI;DR brief

Do: on a story page with a picture card, the picture sits right under the meta line and the buttons at the bottom, so neither moves from page to page; the spare height goes between the text and the buttons. Do: a finite edition. Cover shows date, story count and reading time. One story per page, vertical swipe. Ends on "You're all caught up". Presented as a full screen cover with an explicit Close, because it is immersive and modal [ui-taste navigation law 2]. Gradient backgrounds when the image is a text card.
Don't: use an OG text card as a full-bleed background under white text (measured contrast of the counter against the image: 1.4:1); show a video from another day inside today's brief; show a flame streak with loss framing (see §5); hide the tab bar and leave an unlabeled icon as the only way out.

### Settings

Do: a sheet with Done on every page [H12]. Root fits one screen without footers (owner, 2026-12-23): account, Language and Interests, the four style cards with the Look row, Notifications with its switch and Widgets and sharing, then Stored content, Privacy, About, and two small text buttons (Run setup again, Reset, which asks first). Rows show their value and are 46 pt high. Depth is two. Look holds style, text, colors and the story list in one page under a story in the reader's own choices. Footers live on the pages and explain only their own section. Notifications: toggle, a bar of the day (`NotifyDay`) with the daily edition, an example Trending story and the quiet hours, time, permission state with "Open Settings" when denied, background refresh hint. Widgets and sharing: the steps iPhone leaves to the reader. Stored content: last checked, stored size, Clear cache, Download images on cellular.
Don't: show "Send a test now" to everyone (debug build or when authorized only); put marketing copy inside a control card; ask for notification permission before the reader turns the toggle on [H4].

### Onboarding

Owner request, 2026-12-11: a reader can make the app theirs on first launch. Four screens, Skip on each: language, interests, look (appearance, accent, text size over a live story preview), daily brief time. Choices apply as they are made; Skip puts back what the reader had when it opened. It shows only to a new reader: `OnboardingGate` settles once per launch, before anything is saved, and a reader of an earlier build (saved prefs, a refresh time, a notification choice, or a saved edition) is marked finished and keeps every setting. Settings > Interests edits the topics and runs it again.
Interests (`ReaderInterest`, saved in `ReaderPrefs`) are the reader's topics, one multi-select set shared by onboarding, Settings > Interests and Today's topic sheet, and kept across launches. The topic table (seventeen interests: category, tag or title pattern) is a copy of `apps/web/src/lib/interests.json`; a unit test fails when they differ. Onboarding offers role presets (engineer, researcher, finance, legal, media, marketing) that fill the topics, which the tiles still toggle. Owner decision, #1325: topics move stories up, they do not hide any. The top 3 keep their place for everyone. Feed moves stories on the reader's topics ahead of the rest of the brief and labels them "For you"; Today keeps the brief as it is and lists up to 5 of the day's other stories on those topics under it, as "For you". "Only my topics" (`ReaderPrefs.onlyMyTopics`, off by default, in the topic sheet and Settings > Interests, kept across launches) narrows Today's lists to the topics: More today, earlier days and All stories. The brief is never personalised, and Feed does not change. With the switch on, the day header adds "N on your topics" beside the count of stories on the page (the day's and the ones the brief cites) and the brief's. When none of the day's stories is on the topics, the list says so and offers "Show all topics" / "Xem mọi chủ đề", which turns the switch off and keeps the topics. Skip in the setup keeps the topics. Nothing is sent.
**Taste test and what the phone learns** (`Taste` in AIDRKit, `TasteTest.swift`, plan in plans/personalization-2026-12.md). The setup's interests step offers "Take the taste test" ("Làm bài thử gu") above the tiles, and Settings > Interests offers "Redo the taste test", only once the edition is in and `Taste.deck` can fill six cards in the reader's language. The test is a full-screen cover: a stack of up to eight of today's stories, one in front and two peeking behind, answered by Hide, Skip and Like buttons (44 pt or more) or by a drag past a threshold (left hides, right likes), with progress, a Close that saves nothing and VoiceOver actions on the card. With Reduce Motion the card fades and does not tilt. The last screen says what it read, as two rows of removable chips ("More of", "Less of"), lets the reader add topics from the same tiles, and "Looks right" saves: kept topics are followed on top of the reader's own, each card teaches its tags and source, and an interview hide teaches without hiding the story. After that the phone learns from what the reader does: the heart (like, and unlike), Read original (open), and the story's More menu ("Show less like this", "Hide this story"). Each one moves the weights of the story's topics (full), tags (half) and source (a tenth) in a profile that fades by half every 30 days and lives in `UserDefaults` as `aidr.taste`; every write goes through `LearnedTaste`. The weights become three tiers of the published order: more, neutral, less ("less" beats a followed topic, being narrower and newer). Three guards against a bubble: the first 3 stories of a day never move, every 5th slot among the "more" stories goes to a neutral one, and "less" is a lower place, never a removal. A hidden story leaves the lists under the brief (More today, earlier days, For you, All stories); the brief and the Feed deck keep it, and Settings > Interests lists "Unhide N stories". "Why this story?" in the More menu names the reason in one line from the tier. "Reset what AI;DR learned" deletes the profile and keeps the followed topics. Nothing is sent, and no analytics event carries a story, topic, tag or source.
Don't: ask for notification permission unless the reader taps "Remind me" (Not now is the other choice); show it again to a reader who finished or skipped it; show it in a UI test or screenshot run that did not ask for it (`-aidr.ui.onboarding YES`).

### Paper of the day and model releases

Owner request, 2026-12-11: a reader can follow "AI paper of the day" and "Model releases". Both are pages pushed on Today, not tabs and not filters: the topic sheet's "Daily picks" row and Settings > Interests (which closes and opens the page on Today) lead there. Since build 449 each is also a timeline of its own on Today, from the logo menu (see Timeline menu). Contracts: [docs/decisions/paper-of-the-day.md](../../docs/decisions/paper-of-the-day.md) and ALGORITHM.md §8b.
Do: a compact card over the brief only on a day whose pick exists (`PapersPage.today`, the audience-zone day), closed with its × until the next pick (`aidr.paperCard.dismissed`); the paper's own date, a Preprint label and the authors' credit; the explainer of the reader's language drawn top to bottom as our own diagram (problem, key idea, numbered steps, result on a light signal wash, limits in a dashed outline), from the fields only; releases as a timeline (owner's TestFlight note, build 502: "keep this compact, simple, show model name and model logo, click to show detailed and all related news, keep like a timeline, showing benchmark and able to compare with another models"): a day, then one row per release on a thin rail with the organization's mark, the family, the organization and a small Open weights or API capsule, nothing else; the mark is the organization's real logo (owner's note, build 524: "Using real model or provider logo"): the `logo` the API sends, a lab's mark served from our own host or the organization's Hugging Face avatar, on a white tile with a hairline in light and dark alike (`ProviderMark`, loaded through `ImagePipeline`); the two letters on its own colour (`ProviderMonogram`, `Palette.monogram`) stay as the placeholder while it loads and the fallback when there is no logo; a tap opens the release (`Route.modelRelease`, `ModelReleaseScreen`) with the specs its listing states in one table, the benchmark results the model's own card states, every AI;DR story about it, the links out (Weights, API page and AnyRouter, each only when the model has the page, in the in-app browser), and Compare; Compare is a sheet that lists the other models of the history loaded so far and then shows the two in two columns (`ModelComparison`), specs first, then each benchmark either card states; in Compare a spec or a result one side did not state reads "Not published" ("Chưa công bố"), but the release screen hides it (owner's note, build 544: "Hide information not available. Link to anyrouter.dev if existing"): a spec row with no value is dropped, the specs card and its caption go when no row is left, and the Benchmark section goes when no model states a result, with no "no results" line. The "AnyRouter" capsule (a brand name, never translated) shows beside Compare and Weights only when `anyrouter_url` is set, which the server fills when AnyRouter's public catalog lists the model (ALGORITHM.md §8b). Both read the content cache first (`.papers`, `.models(lang, filter)`) and show the one offline line.

**The whole listing is English in Vietnamese too** (owner, 2026-12-14: "do not translate on model listing page"): title, month and day headings and dates (en locale), "Show more", empty, loading and error lines, the Epoch AI credit and every accessibility label on `ModelReleasesScreen` ignore the reader's language, which only picks the saved page. The timeline's own name follows: the logo menu reads "Models" over the listing and offers "Model releases" in both languages (`TodayTimeline.masthead`, `DailyPick.models.title`). The release screen and Compare keep the reader's language, except the model terms (kind, Flagship), which stay English there too.

**Model history** (owner's directives, 2026-12-13: "on app support click to show more", "support filter or highlight by upstream and flagship models only as well"). The timeline is a multi-year history from the server's `/api/models`, 50 releases a page by a `before` date cursor (the first page sends no `days`; shipped builds that send `days=14` keep the old window). The sliders button at the top right is the Models filter, not Settings or the news Customize sheet (owner's note, 2026-12-14: "Specific for this page only, not similar to the news"; `ModelFilterSheet`, a medium or large sheet; Settings stays one logo-menu switch away on News and Paper). Its badge is the number of controls set, and under the title "N filters on · Reset" shows while any is. The sheet's controls, each applied at once: All / Upstream / Flagship as one choice (Flagship is a subset of Upstream; `filter=`), Labs as multi-select chips with counts from the server's `facets.labs` (top twelve, then "Show all"; none when the server sends no facets), Weights Any / Open Weight / Closed (`weights=`), Context window ≥128K / ≥200K / ≥1M (`ctx_min=`, left out while fewer than 20 models state a context, `facets.context.known`) and Parameters <10B / 10–100B / >100B (`params_min`, `params_max`, billions). A range filter drops a model that states no such spec. Model terms stay English in Vietnamese too (owner 2026-12-13, so "Open Weight" not "Trọng số mở"); the sheet's other words follow the reader's language. The choice is `ModelFilter`, JSON in `aidr.models.filter`, per device, default none, and each choice has its own saved first page (`ContentKey.models`). A change reloads page one for that filter, because the server filters, so a page is never empty while older matches exist. The subtitle reads "Back to <month year>" from the oldest release loaded. Releases sit under a month and year header, then the day labels. A flagship release has a bolder family name, a signal-colored rail dot and a small Flagship badge (not shown in the Flagship view, where every row is one). The badge is text on a faint signal wash, so its text is `Palette.signalWashInk`: the near-black ink in light and the signal color itself in dark, Black and Night (owner's note, build 544: dark brown on dark brown was unreadable; `signalInk` is only for text on solid signal). The accent's own color in other accents, black or white in E-ink. At the end, a "Show more" capsule (`models-show-more`) loads the next page with a spinner in the button and disappears when `next_before` is null; an error leaves the button usable under a one-line note. Older pages are not saved: the saved copy of each filter is its newest page. The release screen and Compare read the pages loaded in the timeline (`ModelTimeline`). The last line credits the source, "History from Epoch AI · CC BY 4.0", and links to `credit.url`.
Owner's TestFlight note, build 502: more papers, and each paper's news and models. Under the pick's explainer, "Related news" / "Tin liên quan" lists the published stories that link or name the paper (each opens the story), and "Models using this paper" / "Model dùng paper này" lists the model releases whose Hugging Face tags cite it (each opens the model page). After the earlier picks, "Trending on Hugging Face" / "Đang nổi trên Hugging Face" (Hugging Face's own order) and "New on Hugging Face Papers" / "Paper mới trên Hugging Face" list the catalog, never repeating a pick: a row is the title and a line of date, upvotes and how many stories and models it has, and opens a page with the authors, Read the paper, and the same two sections. Each section shows only with rows; a story with no title in the reader's language is left out of that language's list.
Don't: show the other language's explainer or headline when one is missing (say "not ready", or "Read the story"); copy a figure from the paper; show a spec the listing did not state, or a benchmark number the model's card did not state (none from a leaderboard, a story or a guess); put specs, links or stories back on a timeline row; load a vendor's logo from another host; call yesterday's pick "today".

### Share card

Do: render with `ImageRenderer` at the output size, not the preview size; the preview and the export share one layout; hero at natural aspect ratio; three ratios (4:5, 1:1, 9:16) all verified in CI; the footer always shows the wordmark and aidr.today.
Don't: clip the card in the preview at 9:16; crop the hero (the card shows half a line of the image today); truncate the summary mid-word (end on a sentence or ellipsis at a word).

### Notifications

Do: one local request id `daily`, rebuilt after every successful refresh. Content rule: if the edition was validated within 2 h before the fire time, title is the top headline and the attachment is its image. Otherwise generic ("Today's AI;DR is ready", no image), because a saved headline from yesterday must not be delivered as today's. Interruption level Active; never Time Sensitive [H5], [A19]. Tapping opens Today at the top, or the brief if the notification said so. Foreground delivery is silent (the app already shows it) [H6]: no banner and no sound, for local notifications and for pushes from the server; it waits in Notification Center. Only the Debug "Send a test now" shows a banner. Times are the phone's own clock, also after a change of time zone.
Don't: add action buttons that only open the app [H6]; badge; send a second notification when the first was ignored; include private data [H6].

### Widgets

Do: draw the numbered brief by default, one whole headline in small, three stories in medium and six in large, with "Updated 07:32" (owner, 2026-12-23). A headline is never cut while a story, a summary or a picture can go instead. White paper follows dark mode; yellow is a setting. A picture keeps its shape, and no text sits on it. Every word follows the language of the stories. The app calls `reloadAllTimelines` after each refresh. A typical budget is 40 to 70 reloads a day, and reloads while the app is in the foreground are free [A15]. Clear and tinted icons get their own drawing: full-strength text, no grey, no picture. The widget reads the saved copy; it does not call the API.
Don't: ship a Live Activity. They are for ongoing tasks, not news [H18].

### App Shortcuts

Do: three verbs in a dedicated intents module [H11]. "Open today's AI;DR" (Today), "Read the brief" (opens the brief), "What's new" (answers with the top 3 headlines from the cache, works offline). Short, natural phrases, one per intent plus a variant. Add `AppEntity` only for stories if Spotlight needs it later (ios-app-intents skill).
Don't: mirror the tab bar as intents; add a parameter nobody will say aloud.

## 5. Daily habit loop

A reader returns because there is a short, finite, trustworthy edition at the time they expect it. Nothing else.

- **Time.** Default 07:00 local, set by the reader. The daily notification is opt-in from a quiet card on Today after the reader has opened the app on 3 different days, from the Settings toggle, or from "Remind me" in the first-launch setup (§4 Onboarding). Ask at most twice, 14 days apart. The setup is short and skippable [H4], and nothing prompts at first launch unless the reader taps "Remind me".
- **Content.** One headline, one image when fresh (§4 Notifications). Sentence case, complete sentence, no emoji, no urgency words, no "don't miss".
- **Continue reading.** Keep the last opened story id and its scroll fraction. Show one dismissible "Continue: <title>" row on Today when the story was opened in the last 7 days and scrolled past about 5%. Same rule Readwise Reader uses for its "Continue reading" view: started in the past week and not archived [R4]. Built as `ContinueRow` over `ContinueReading`: position in steps of 5%, read to the end at 90%, a dismissed story never comes back, and the title only in the reader's language.
- **Read state.** A local set of read story ids, pruned at 30 days. Read titles use the secondary text colour. No unread counts and no badges. Reeder drops unread counts entirely and records position instead [R3]. Optional "Mark all as read" in the menu.
- **Finish line.** The brief ends. That is the feature. Techmeme shows the river in reverse-chronological order and stops [R5]; AI;DR stops at 8, 12 or 16 and says so.
- **Streak.** Keep a quiet "Read 3 of the last 7 days" dot row. No flame, no "streak" word, no loss message when a day is missed, no notification about it, no streak freeze. The dark-pattern literature lists nagging and manipulative engagement; do not build near it [R7] (linked, not quoted).
- **Avoid.** Badges, re-engagement after N idle days, "X people are reading", artificial scarcity, a second notification for the same edition, a fake "new" dot, marketing in notifications (needs explicit opt-in and is never Time Sensitive [H5], [R2]).
- **Notification attributes.** Every kind sets a relevance score and an interruption level, so iOS stacks and Scheduled Summary rank them: daily brief 1.0, edition ready 0.8, trending 0.7, all Active; weekly 0.4, Passive. One thread per kind. One complete sentence with the fact first; no emoji in a title.

### Habit rules (a rule for every lane)

Approved 2026-12-11. A change that adds any of these does not ship.

- No badges on the app icon, no unread counts, no fake "new" dots.
- No streak counts, flames, freezes, or any "don't lose it" message.
- No notifications after days away, and never a second ping for the same edition.
- At most three alerts a day. Nothing uses the Time Sensitive level for news.
- No endless feed as the default. No points, rewards or countdowns.
- No marketing in notifications. No permission prompt at first launch.

## 6. Accessibility checklist

Run on every screen before a lane is called done. CI screenshots cover only the visible items; the rest need a device or simulator session.

- [ ] Text uses styles or `.inter(...)` and `.headline(...)` tokens only; scales to accessibility sizes. Capture one screenshot at AX3 per screen [H16], [H15], [A26]. The Settings size choices up to xxxLarge are fine; System must keep the full range.
- [ ] Layout switches at `dynamicTypeSize >= .accessibility1`, read as `dynamicTypeSize.isAccessibilitySize` (stack instead of side by side; drop thumbnails; no line limit on a headline, a summary or a meta line) [A26].
- [ ] No `.fixedSize()` text beside other text at those sizes. A vertical scroll view centres content wider than the screen, so one such row cuts the whole page on both sides.
- [ ] Every icon-only control has a label and a hint: Settings (sliders), layout, count, back, close, share, month arrows, brief exit.
- [ ] Targets at least 44 x 44 pt, including the Calendar chevrons.
- [ ] Contrast 4.5:1 for text, 3:1 for controls, in light and dark, with Increase Contrast on [H14], [H15]. Measured failures today: brief counter 1.4:1; Settings switch track against its card 1.6:1.
- [ ] Reduce Motion: brief page changes cross-fade, no parallax [H15]. Reduce Transparency: glass falls back to opaque [A23].
- [ ] Colour is never the only signal (category dots also carry text; heat cells expose their count).
- [ ] Reading order: headline, source, time, summary, actions. Row = one VoiceOver element: "01, Anthropic, headline, 2 hours ago, unread".
- [ ] Long text: the story body is a native `Text` with selection on, so line navigation and Speak Screen work [W5].
- [ ] Dark appearance is a real dark render in CI. Add a luminance check to the screenshot step (mean under 80 for files named dark).
- [ ] VI and EN screenshots for every state, including offline.

## 7. Performance checklist

Targets are goals to measure, not measurements. Follow measure, change, measure again (ios-design state-and-performance reference; [W3], [W4]).

- [ ] Signpost launch to first painted content. Target: under 400 ms on an iPhone 15 class device, release build, cold start, cache present. Record device, build, dataset.
- [ ] Decode feed JSON (831 KB, 385 stories on 2026-12-03) off the main actor, once per body: `DecodedMemo` keeps it, so a rebuilt store, a return to the app and a 304 reuse it. Build view-model arrays outside `body`.
- [ ] Stable ids (the story id) in every `ForEach`. `LazyVStack` for lists. No `GeometryReader` in rows.
- [ ] Images always downsampled to the tier size (§2.5). No `AsyncImage` in lists (no control over cache or downsampling; judgment).
- [ ] Memory: instrument a 30 screen navigation loop; no growth after eviction.
- [ ] Network: a foreground refresh with nothing new costs one 164 byte probe. Check in Charles or the Network instrument.
- [ ] Battery: a background refresh finishes under 20 s and 200 KB without images.
- [ ] Glass: one `GlassEffectContainer` per group; no glass in rows [A23].
- [ ] Animations only for state change; none on scroll, tab switch or push.

## Sources

HIG (fetched 2026-11-28 from the DocC JSON behind these pages)

- [H1] Tab bars https://developer.apple.com/design/human-interface-guidelines/tab-bars
- [H2] Loading https://developer.apple.com/design/human-interface-guidelines/loading
- [H3] Launching https://developer.apple.com/design/human-interface-guidelines/launching
- [H4] Onboarding https://developer.apple.com/design/human-interface-guidelines/onboarding
- [H5] Managing notifications https://developer.apple.com/design/human-interface-guidelines/managing-notifications
- [H6] Notifications https://developer.apple.com/design/human-interface-guidelines/notifications
- [H7] Lists and tables https://developer.apple.com/design/human-interface-guidelines/lists-and-tables
- [H8] Searching https://developer.apple.com/design/human-interface-guidelines/searching
- [H9] Progress indicators https://developer.apple.com/design/human-interface-guidelines/progress-indicators
- [H10] Feedback https://developer.apple.com/design/human-interface-guidelines/feedback
- [H11] App Shortcuts https://developer.apple.com/design/human-interface-guidelines/app-shortcuts
- [H12] Sheets https://developer.apple.com/design/human-interface-guidelines/sheets
- [H13] Materials https://developer.apple.com/design/human-interface-guidelines/materials
- [H14] Dark Mode https://developer.apple.com/design/human-interface-guidelines/dark-mode
- [H15] Accessibility https://developer.apple.com/design/human-interface-guidelines/accessibility
- [H16] Typography https://developer.apple.com/design/human-interface-guidelines/typography
- [H17] Widgets https://developer.apple.com/design/human-interface-guidelines/widgets
- [H18] Live Activities https://developer.apple.com/design/human-interface-guidelines/live-activities
- [H19] Toolbars https://developer.apple.com/design/human-interface-guidelines/toolbars

Apple developer documentation

- [A1] Choosing background strategies https://developer.apple.com/documentation/backgroundtasks/choosing-background-strategies-for-your-app
- [A2] Using background tasks to update your app https://developer.apple.com/documentation/uikit/using-background-tasks-to-update-your-app
- [A3] earliestBeginDate https://developer.apple.com/documentation/backgroundtasks/bgtaskrequest/earliestbegindate
- [A4] BGAppRefreshTask https://developer.apple.com/documentation/backgroundtasks/bgapprefreshtask
- [A5] Starting and terminating tasks during development https://developer.apple.com/documentation/backgroundtasks/starting-and-terminating-tasks-during-development
- [A6] backgroundTask(_:action:) https://developer.apple.com/documentation/swiftui/scene/backgroundtask(_:action:)
- [A7] backgroundRefreshStatus https://developer.apple.com/documentation/uikit/uiapplication/backgroundrefreshstatus
- [A8] URLCache https://developer.apple.com/documentation/foundation/urlcache
- [A9] waitsForConnectivity https://developer.apple.com/documentation/foundation/urlsessionconfiguration/waitsforconnectivity
- [A10] allowsExpensiveNetworkAccess https://developer.apple.com/documentation/foundation/urlrequest/allowsexpensivenetworkaccess
- [A11] allowsConstrainedNetworkAccess https://developer.apple.com/documentation/foundation/urlrequest/allowsconstrainednetworkaccess
- [A12] NWPathMonitor https://developer.apple.com/documentation/network/nwpathmonitor
- [A13] UNNotificationAttachment https://developer.apple.com/documentation/usernotifications/unnotificationattachment
- [A14] Modifying content in newly delivered notifications https://developer.apple.com/documentation/usernotifications/modifying-content-in-newly-delivered-notifications
- [A15] Keeping a widget up to date https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date
- [A16] refreshable(action:) https://developer.apple.com/documentation/swiftui/view/refreshable(action:)
- [A17] SwiftData https://developer.apple.com/documentation/swiftdata
- [A19] UNNotificationInterruptionLevel https://developer.apple.com/documentation/usernotifications/unnotificationinterruptionlevel
- [A20] kCGImageSourceThumbnailMaxPixelSize https://developer.apple.com/documentation/imageio/kcgimagesourcethumbnailmaxpixelsize
- [A21] completeUntilFirstUserAuthentication https://developer.apple.com/documentation/foundation/fileprotectiontype/completeuntilfirstuserauthentication
- [A22] isExcludedFromBackupKey https://developer.apple.com/documentation/foundation/urlresourcekey/isexcludedfrombackupkey
- [A23] Adopting Liquid Glass https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass
- [A24] scrollEdgeEffectStyle(_:for:) https://developer.apple.com/documentation/swiftui/view/scrolledgeeffectstyle(_:for:)
- [A25] TabRole https://developer.apple.com/documentation/swiftui/tabrole
- [A26] DynamicTypeSize https://developer.apple.com/documentation/swiftui/dynamictypesize
- [A27] RelativeDateTimeFormatter https://developer.apple.com/documentation/foundation/relativedatetimeformatter and TimelineView https://developer.apple.com/documentation/swiftui/timelineview
- [A28] ContentUnavailableView https://developer.apple.com/documentation/swiftui/contentunavailableview

WWDC (transcripts read for [W1], [W2], [W5]; the rest are titles verified on the session pages, not summarized)

- [W1] WWDC25 227 Finish tasks in the background https://developer.apple.com/videos/play/wwdc2025/227/ ("The system aligns these tasks with app usage history. Frequently used apps have an increased chance of being scheduled.")
- [W2] WWDC22 10142 Efficiency awaits: Background tasks in SwiftUI https://developer.apple.com/videos/play/wwdc2022/10142/
- [W3] WWDC25 306 Optimize SwiftUI performance with Instruments https://developer.apple.com/videos/play/wwdc2025/306/
- [W4] WWDC23 10160 Demystify SwiftUI performance https://developer.apple.com/videos/play/wwdc2023/10160/
- [W5] WWDC26 219 Enhance the accessibility of your reading app https://developer.apple.com/videos/play/wwdc2026/219/
- [W6] WWDC26 292 Design intuitive search experiences https://developer.apple.com/videos/play/wwdc2026/292/
- [W7] WWDC26 277 WidgetKit foundations https://developer.apple.com/videos/play/wwdc2026/277/
- [W8] WWDC25 219 Meet Liquid Glass https://developer.apple.com/videos/play/wwdc2025/219/ and 356 Get to know the new design system https://developer.apple.com/videos/play/wwdc2025/356/ and 323 Build a SwiftUI app with the new design https://developer.apple.com/videos/play/wwdc2025/323/
- [W9] WWDC22 10078 Reduce networking delays for a more responsive app https://developer.apple.com/videos/play/wwdc2022/10078/
- [W10] WWDC23 10187 Meet SwiftData https://developer.apple.com/videos/play/wwdc2023/10187/ and WWDC26 275 Code-along: Add persistence with SwiftData https://developer.apple.com/videos/play/wwdc2026/275/
- [W11] App Intents and Shortcuts: WWDC22 10169 Design App Shortcuts https://developer.apple.com/videos/play/wwdc2022/10169/, WWDC25 244 Get to know App Intents https://developer.apple.com/videos/play/wwdc2025/244/, WWDC26 310 What's new in Shortcuts https://developer.apple.com/videos/play/wwdc2026/310/

Other

- [R1] RFC 5861, stale-while-revalidate and stale-if-error https://httpwg.org/specs/rfc5861.html
- [R2] App Review Guidelines 4.5.4 Push Notifications https://developer.apple.com/app-store/review/guidelines/#push-notifications
- [R3] MacStories on Reeder: "no concept of an article that's been read or unread", position kept, new items "fill in above" https://www.macstories.net/reviews/reeder-a-new-approach-to-following-feeds/
- [R4] Readwise Reader default views, "Continue reading", "New in Feed" https://docs.readwise.io/reader/guides/filtering/default-views
- [R5] Techmeme About, River view in reverse chronological order https://www.techmeme.com/about
- [R6] NYT offline behaviour, third-party review (low authority) https://uxcam.com/blog/new-york-times-offline-strategy/
- [R7] FTC, Bringing Dark Patterns to Light (2022), linked not quoted https://www.ftc.gov/system/files/ftc_gov/pdf/P214800+Dark+Patterns+Report+9.14.2022+-+FINAL.pdf
- Apple News offline mode for News+ appears in the iPhone User Guide table of contents only, so no behaviour is claimed: https://support.apple.com/guide/iphone/get-started-with-news-iph0a16d1e29/ios
- Repo skills read: ios-design (with references), liquid-glass-design, ui-taste, swiftui-ui-patterns, swiftui-liquid-glass, swiftui-performance-audit, foundation-models, ios-app-intents.

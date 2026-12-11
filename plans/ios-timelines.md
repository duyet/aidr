# iOS timelines: the logo switches what the app is about

Status: design, 2026-12-11. No app code in this change. Owner request: the AI;DR logo becomes a hidden dropdown that switches the whole app between three timelines (AI;DR news, Paper of the day, Model releases). Each shows only its own content. A reader can shape each timeline (topics, sources, keywords, language, mutes), and notifications follow the timelines.

Read with: [apps/ios/DESIGN.md](../apps/ios/DESIGN.md), [apps/web/ALGORITHM.md](../apps/web/ALGORITHM.md) §8b, §10e and §12 Push, [docs/decisions/paper-of-the-day.md](../docs/decisions/paper-of-the-day.md), [docs/decisions/apns-transport.md](../docs/decisions/apns-transport.md), [plans/ios-improve-2026-12/005](ios-improve-2026-12/005-apns-ios-registration.md) and [012](ios-improve-2026-12/012-push-edition-weekly.md).

## 0. What exists today (checked at `a8580d6b`)

- **Logo.** `TodayView.masthead` draws `LogoMark` + "AI;DR" as a leading toolbar title with no glass (`aidrHiddenSharedBackground`). Only Today has it. The app opens on Feed.
- **Papers and models** are pages pushed on Today (`Route.paper(date:)`, `Route.models`), reached from the topic sheet's "Daily picks", Settings > Interests and the paper card. Data: `ContentKey.papers` (`/api/papers?limit=30`, both languages in one body) and `.models(lang)` (`/api/models?lang=&days=14`).
- **Interests.** `ReaderPrefs.interests` (8 topics) reorders only (`Personalize`). The topics lane (`origin/desk/local-issue-loop--topics-ios` `ab62ac21`, web half `c54c5afb`, both in `origin/ci/topics-1325`, not on master) adds 4 topics, tag and title rules from `apps/web/src/lib/interests.json`, and `onlyMyTopics`.
- **Notifications** are all local (`NotifyScheduler`, `NotifyMemory`, keys in `SettingsKey`): daily edition at a chosen time, edition ready, trending, weekly. The app never registers for remote push (privacy.md C8).
- **Server push** exists and is off: `PUT/DELETE /api/push/devices`, `push_devices`, `push_jobs`, kinds `trending | edition | weekly`, a silent `refresh`, cap 3 alerts per language per 24 h (2 trending). `PUSH_ENABLED` is unset and the APNs transport probe has not run.
- **`feat/ios-fb-modes` was not on origin** when fetched (2026-12-11 15:34 UTC), so it could not be read. This spec assumes what the brief says it holds: a basic logo menu and multi-select topics. Seams are in §9. If it already names the three modes, keep its names and drop `Timeline` here; do not add a second enum.

## 1. How other apps do it

| App | Pattern | What we take |
|---|---|---|
| Instagram | "tap on Instagram in the top left corner of your home page to choose what you see" (Following, Favorites) [S1] | The brand mark as the switch is a known gesture. |
| Threads | For You and Following sat behind a tap on the logo. "the Following feed is fairly hidden in the Threads app"; readers did not know it was there [S2] | A logo with no hint fails. Show a small chevron and one tip, and remember the choice. |
| Ivory | "Just tap on the Home title button at the top and you can select from one of your lists" [S3] | Title as a pop-up of timelines, current one checked. |
| Apple Sports | "a new drop-down navigation for the main scorecard views" to move between leagues, teams and feeds [S4] | Apple ships the same idea: a title drop-down that rescopes the main view. |
| Reeder | Home timeline plus saved filters ("custom timelines") by keyword, media type or feed type [S5, search summary] | A timeline is a saved filter with a name. Ours are fixed at three; the filter is the reader's. |
| Bluesky, Slack, Discord | Feeds and servers are always visible (tabs, a rail). Discord dropped a test layout that made server switching harder [S6, search summaries] | Visible switchers fit switches made many times an hour. Ours is a mode chosen rarely, so a menu is enough. |
| Apple Mail, Notes, Podcasts | No title switcher found. Notes leaves the title empty; Mail and Podcasts filter with buttons. Mail adds a Focus filter that limits accounts and their notifications [S7, S8] | The system way to make an app and its notifications follow a mode is a Focus filter (§5.5). |
| HIG | Pop-up button: "Give people a way to predict a pop-up button's options without opening it" and "Provide a useful default selection" [S9]. Tab bars: "Don't disable or hide tab bar buttons, even when their content is unavailable" [S10]. Titles: "Don't title windows with your app name", under 15 characters [S11] | A chevron and a changing title. Four tabs stay in every timeline. Short titles. |
| SwiftUI | `ToolbarTitleMenu`: "a menu that can be presented by tapping the navigation title" [S12], meant for actions on the content | Our title is a custom leading item, so use `Menu` with an inline `Picker`, not `toolbarTitleMenu`. |

## 2. Data model (AIDRKit)

```swift
public enum Timeline: String, Codable, CaseIterable, Identifiable, Sendable {
  case news, papers, models
}

/// What one timeline shows, for this reader, on this iPhone.
public struct TimelineConfig: Codable, Hashable, Sendable {
  public var mutedTopics: Set<ReaderInterest> = []   // news
  public var mutedSources: Set<String> = []          // news: SourceMark.id. models: org
  public var keywords: [String] = []                 // lift. At most 20, 2 to 40 characters
  public var mutedKeywords: [String] = []            // hide. At most 50
  public var modelKinds: Set<ModelKind> = []         // models. Empty means both
  public var language: Lang? = nil                   // nil follows the app language
}
```

- **Where.** `ReaderPrefs.timelines: [String: TimelineConfig]`, keyed by `Timeline.rawValue` (a string key keeps the JSON an object), in the same `aidr.prefs` value. A missing or unknown key is the default, like every other field. Settings > Reset clears it with the rest.
- **Topics are not copied.** The news timeline's followed topics stay `ReaderPrefs.interests` and `onlyMyTopics`, where onboarding, Settings and the topics lane already write them.
- **Selected timeline.** `SettingsKey.timeline = "aidr.timeline"`. It survives a relaunch. Debug launch argument `-aidr.ui.timeline papers`.
- **Notification choices** stay in `SettingsKey` / `NotifyPrefs` (§5), as today: Reset does not touch them and the background task reads them without the store.
- **One pure filter**, unit-tested, used by lists and by notifications:

```swift
public enum TimelineFilter {
  public enum Verdict: Equatable { case hidden, lifted, plain }
  public static func verdict(_ item: Item, prefs: ReaderPrefs) -> Verdict
  public static func keeps(_ paper: PaperOfDay, config: TimelineConfig) -> Bool
  public static func keeps(_ release: ModelRelease, config: TimelineConfig) -> Bool
}
```

Order: muted keyword, muted source, muted topic, then `onlyMyTopics` with no match: hidden. A followed topic or keyword: lifted (after the top 3, as `Personalize.keepTop` does now). A keyword matches a whole word, without case or diacritics (`SearchIndex.fold`), in either title, the tags and the source name. Mute wins over follow.

- **Sync: none in v1.** The config is on the device only. See §10, choice 3.

## 3. The logo menu

```
[;] AI;DR ⌄                         (topics) (settings)
 ✓ AI;DR news / Tin AI;DR
   Paper of the day / Paper trong ngày
   Model releases / Model mới ra mắt
 ─────────────
   Customize… / Tùy chỉnh…
```

- **Control.** One `TimelineMenu` view: `Menu { Picker(selection:) { … }; Divider(); Button("Customize…") }` with the label `LogoMark` + wordmark + `chevron.down` (9 pt, muted). Keep `aidrHiddenSharedBackground`: it still reads as a title, not a glass button. 44 pt target.
- **Wordmark names the timeline:** "AI;DR", "Papers" / "Paper", "Models" / "Model". The reader always sees where they are.
- **Where.** Today's masthead (as now) and the top-left of the Feed cover page, because the app opens on Feed. Archive and Search show the timeline in their title and search prompt, not a second menu.
- **Switching** applies at once from the cache, keeps the selected tab, pops each tab to its root (`.id(timeline)` on tab content) and refreshes that timeline's key if stale. No animation beyond the system menu.
- **Findable.** (1) The chevron. (2) One TipKit popover on the logo ("Tap AI;DR to switch to papers or models" / "Chạm AI;DR để chuyển sang paper hoặc model"), shown once after the third day of use or the first visit to the paper or models page, gone for good once the menu opens [S13]. (3) A "Timelines" row in Settings > Interests opens the same customize screen. (4) VoiceOver: "Timeline, AI;DR news. Button. Double tap to switch."
- **Kept.** The paper card, "Daily picks" in the topic sheet and Settings, and universal links still push the paper or models page on Today. They do not change the timeline.
- **Ids.** `timeline-menu`, `timeline-option-<name>`, `timeline-customize`.

## 4. Tabs per timeline

Four tabs stay in every timeline [S10]. Each shows only the selected timeline.

| Tab | AI;DR news | Papers | Models |
|---|---|---|---|
| Today | As now, through `TimelineFilter` | Today's pick as the page (the diagram), then "Earlier picks". Before the pick: the newest pick under its own date and one line, "Today's paper is not out yet" / "Paper hôm nay chưa có" | Releases by day, newest first (the `ModelReleasesScreen` body as the root) |
| Feed | As now | One pick per page, newest first, 30 picks | One day of releases per page, 14 days |
| Archive | Weeks and Calendar | One list of picks by month (`/api/papers?limit=60`). No segment bar | Days older than 14, paged with `/api/models?days=14&before=` |
| Search | Saved edition, as now | Saved picks: title, authors, one-line summary in the reader's language | Saved releases: family, organization, model names |

- Search gets two system scopes: the timeline (default) and Everything. A tapped hashtag always opens Everything, so it never lands on an empty page.
- The topic button on Today shows only in news. Settings stays on Today in all three.
- Where mutes hide: the same places "Only my topics" does (today's Feed deck, Today's lists) plus notifications. The brief text, earlier days, Archive and an opened story stay complete. Search says "3 hidden by your mutes · Show" / "3 tin bị ẩn · Hiện".
- A story opened from a paper or a release is that item's own story. It is not a leak.

## 5. Customize screen

`TimelineCustomizeScreen(timeline:)`: a sheet with Done, Settings style, depth two. From the menu's "Customize…" and from Settings > Interests > Timelines.

| Section | News | Papers | Models |
|---|---|---|---|
| Follow | Topic capsules (the fb-modes multi-select) and "Only my topics" | | Open weights / API |
| Keywords | Add words to lift | same | same |
| Mute | Topics, sources (those seen in the saved 3 days, with counts), words | Words | Organizations (seen in 14 days), words |
| Language | Same as app / English / Tiếng Việt | same | same |
| Notifications | One row with its value, pushes §6's page | same | same |
| Footer | "Today: 41 of 65 stories match. Your picks stay on this iPhone." Then "Reset this timeline". | | |

The count comes from the saved content, so it is true offline. A topic cannot be both followed and muted: picking one clears the other.

## 6. Notifications

### 6.1 Rules

1. **Per timeline, one cadence each.** A timeline has one switch and one time rule. Nothing changes what pushes just because the reader tapped the menu, unless they turn on "Only the timeline I'm on" (`aidr.notify.followSelected`, off by default; §10 choice 1).
2. **The server filters by timeline, the iPhone filters by taste.** The server only knows which kinds a device wants. Topics, keywords, sources and mutes never leave the phone. A timeline with any content rule, or a language that differs from the app's, uses the local path for that timeline.
3. **Three alerts a day, all timelines together** (habit rule, DESIGN.md §5). Each timeline's own notification takes one. Edition-ready and trending banners only use what is left. With all three timelines on there are no trending banners, and the footer says so.
4. **No fallback.** A paper with no explainer in the reader's language is not announced until that explainer lands. Never the other language.
5. **Works with push off.** Every kind has a local form built from the cache. Push only makes "when it's out" prompt.

| Timeline | Says | Cadence | Level, relevance, thread |
|---|---|---|---|
| News | Unchanged: daily edition, edition ready, trending, weekly | Daily at T (default 07:00) | As DESIGN.md §5 |
| Papers | "Paper of the day" / "Paper trong ngày", the paper's title, the one-line summary | When it's out (default, about 07:30 ICT), or daily at T | Active, 0.6, `aidr.paper` |
| Models | "3 new models" / "3 model mới", then the names. A day with none after filters sends nothing | Daily at T (default: the edition time) | Passive, 0.5, `aidr.models` |

### 6.2 Keys and types

```swift
// SettingsKey
notifyPapers = "aidr.notify.papers"            // Bool, absent = off
notifyPapersMinutes = "aidr.notify.papers.minutes"   // absent = when it's out
notifyModels = "aidr.notify.models"            // Bool, absent = off
notifyModelsMinutes = "aidr.notify.models.minutes"
notifyFollowSelected = "aidr.notify.followSelected"
notifyQuietStart = "aidr.notify.quiet.start"   // minutes after midnight; absent = no quiet hours
notifyQuietEnd = "aidr.notify.quiet.end"
```

- `NotifyContent.paper(_:lang:)` and `.modelsRoundup(_:lang:)`; `NotifyMemory.paperKey(lang)` (newest date announced) and `modelsKey(lang)` (newest release id announced). The first refresh only remembers, as the other kinds do.
- `NotifyBudget` (pure): given the switches and today's delivered count (a local counter, `aidr.notify.count.<day>`), says whether a banner may post.
- `RefreshJob` also fetches `.papers` and `.models(lang)` when their switch is on. `NotifyPrefs.earliestRefresh` adds 07:35 ICT when papers is "when it's out".
- A papers time before the pick is out sends nothing that day. It never sends yesterday's pick as today's.
- Every request sets `filterCriteria` to `news`, `papers` or `models` (§6.5).
- A tap opens the paper or the models page on Today (`userInfo["route"]`: `paper:2026-12-11` or `models`, through the existing `AppState.routeRequest`). It does not switch the timeline.

### 6.3 Quiet hours

One window for the whole app, off by default, suggested 22:00 to 07:00. Inside it a notification arrives at the passive level with no sound. It is not held and not dropped. A chosen time inside the window shows "This arrives silently during quiet hours". For a server push a Notification Service Extension (planned in DESIGN.md B6, not built yet) lowers the level on the phone, so the server stores no schedule. Verify that on a device. If iOS ignores the change, send `quiet_start` and `quiet_end` with the registration and let the consumer set the level per device; that adds two fields to the privacy text.

### 6.4 Push (later, `PUSH_ENABLED` stays off)

- The app registers a kind only when the server form is right for this reader: the timeline is on, it has no content rule, its language is the app's, the cadence is "when it's out", and the budget has room (trending needs two free slots, since the server may send two).
- Everything else stays local, woken by the silent refresh.
- "Only the timeline I'm on" re-plans local requests and re-registers kinds on each switch.

### 6.5 Focus filter (optional lane)

"When someone engages a Focus, the system executes your app's custom SetFocusFilterIntent. Define a version of this intent to update your app's configuration and filter incoming notifications." [S14] One intent with a Timeline parameter and "Notify for this timeline only": turning on a Focus selects the timeline and its predicate keeps only that `filterCriteria`. The payload key is `filter-criteria`: "The criteria the system evaluates to determine if it displays the notification in the current Focus." [S15]

### 6.6 Privacy

- No new data leaves the phone, and no new analytics event (§10 choice 5). The App Store label does not change.
- `apps/ios/AppStore/privacy.md`: extend C4 ("timeline, topics, muted sources and words, quiet hours stay in UserDefaults") and add C15: no request carries a topic, keyword, source or mute. Check: `rg -n "mutedKeywords|mutedSources|keywords" apps/ios/AIDRKit/Sources/AIDRKit/{APIClient,AnalyticsClient}.swift` returns nothing. C8 holds until plan 005.
- `apps/web/src/routes/privacy.tsx`, iPhone section, EN and VI: add paper of the day and model releases to the notification kinds, and one sentence: "What you follow, mute or search for in a timeline stays on your iPhone."
- Customize footer and Settings > Privacy carry the same sentence.

## 7. Web API changes

Nothing changes for content: `/api/feed`, `/api/public`, `/api/papers`, `/api/models` stay as they are, and the phone filters. Push gets one kind. All of it is inert while `PUSH_ENABLED` is unset.

**7.1 `PUT /api/push/devices`.** `kinds` accepts `"paper"`. No new field, no migration (`push_devices.kinds` is a comma list).

```json
{"install_id":"<uuid>","token":"<hex>","env":"production","lang":"en",
 "kinds":["trending","paper"],"tz":"Asia/Ho_Chi_Minh","app_version":"0.1.40"}
```

`200 {"sending":["trending","paper"]}`: the kinds the server really sends now (`[]` while push is off). An unknown kind is still `400 {"error":"invalid_kinds"}`. `DELETE` is unchanged. There is no `models` kind: the roundup fires at the reader's own time, which the server does not know.

**7.2 Paper job.** `worker/push/jobs.ts` gains one deriver, not from `notifications`: for each language, when today's `paper_of_day` row (audience-zone day) has `explainer_<lang>`, `INSERT OR IGNORE INTO push_jobs (kind, lang, ref)` with `('paper', lang, date)`. The first run seeds. A language whose explainer lands on a later run that day gets its job then. This is the one push that does not come from a Telegram row: the pick is already an editorial choice shown on the site. Say so in ALGORITHM.md §12.

```json
{"aps":{"alert":{"title":"Paper of the day","subtitle":"<paper title, at most 300 chars>","body":"<explainer tldr>"},
        "thread-id":"aidr.paper","sound":"default","interruption-level":"active",
        "relevance-score":0.6,"filter-criteria":"papers"},
 "kind":"paper","date":"2026-12-11","storyId":"<item_id>"}
```

Headers: `apns-push-type: alert`, `apns-priority: 10`, expiry 12 h, `apns-collapse-id: paper-2026-12-11`. VI: title "Paper trong ngày", subtitle `title_vi` or the paper's own title (a name, as `PaperOfDay.title` does), body from `explainer_vi` only.

**7.3 Silent refresh.** A `refresh` job with ref `paper:<date>` when the pick lands, to every registered device: `{"aps":{"content-available":1},"kind":"refresh","scope":"papers"}`, collapse id `refresh-papers`. The edition refresh gains `"scope":"news"`. An older build ignores `scope`.

**7.4 Caps per timeline.** `overCap` counts news kinds only (trending, edition, weekly): 3 per language per 24 h, 2 trending, as now. `paper` is one per language per day by its key and is not counted against news, so a papers-only reader never loses the pick to trending. The per-device limit of three is held by what the app registers (§6.4).

**7.5 Small.** `trendingPush` adds `"filter-criteria":"news"`. Docs: ALGORITHM.md §12 Push, `privacy.tsx`. No `algorithm.ts` entry: no ranking, prompt or model chain changes. Later, not now: `/api/papers?before=YYYY-MM-DD` once there are more than 60 picks.

Noticed, not changed: the server's trending title is "🔥 Trending" while DESIGN.md §5 says no emoji in a title and the local banner says "Trending".

## 8. Edge cases

| Case | Behaviour |
|---|---|
| News filtered to nothing | The topics lane's empty view: says why, offers "Show all stories", plus "Edit mutes" |
| No paper today, or not yet | Newest pick under its own date. Never "today" for an older pick |
| No releases in 14 days after filters | "No model releases match" / "Không có model nào khớp", with "Edit filters" |
| Offline, timeline never loaded | The one offline line and Try again. The menu still works; other timelines open from the cache |
| Offline, loaded before | Saved content with the existing offline banner. Customize counts still work |
| VI explainer missing | "Not ready in Vietnamese yet", as the paper page does now. No English shown, no auto switch, no VI notification |
| Timeline language differs from the app | That timeline's content and local notifications use it. Its push kind is not registered |
| Language changed | `.models(lang)` and notification memory are per language already. The deck restarts |
| Unknown timeline or config from a newer build | Falls back to news and default config. One bad key drops only itself |
| Notification for another timeline | Opens its page on Today. The selected timeline stays |
| All three timelines notify | Three a day, no trending or edition-ready banners. The footer says so |
| Permission denied | Per-timeline switches are off and disabled under the existing permission row |
| Quiet window over midnight, DST | Computed with `Calendar`, in local time |
| UI tests and screenshots | Timeline is news unless `-aidr.ui.timeline` is passed. The tip never shows in a test run |

## 9. Build plan

Lanes commit to branches with no PR and land with `pnpm ship`. iOS lanes are proved by the `ios.yml` run (unit tests, UI journeys, EN and VI screenshots in light and dark) and `verify-aidr-ios drive`. Web lanes: `pnpm exec biome lint <path>`, `pnpm --filter @aidr/web test`, `check-types`.

**Before.** `feat/ios-fb-modes` and the topics lane (#1325) land. Seams: its logo menu becomes `TimelineMenu`; its multi-select keeps writing `ReaderPrefs.interests`; its mode value, if any, becomes `Timeline`.

| Phase | Lane | Size | Does | Verify |
|---|---|---|---|---|
| 1 Switch | T1 kit | S | `Timeline`, `TimelineConfig`, `TimelineFilter`, `SettingsKey.timeline`, lossy decode | `TimelineConfigTests`, `TimelineFilterTests`: mute beats follow, unknown key, both title columns |
| 1 | T2 Today + menu | M | `TimelineMenu`, wordmark, Today roots for papers and models, DESIGN.md §4 | `TimelineJourneyTests`: switch, relaunch keeps it, paper card still pushes. Screenshots per timeline |
| 1 | T3 Feed, Archive, Search | M | Decks, archive lists, search scopes | Journeys: no news row in Papers or Models on any tab; hashtag opens Everything |
| 2 Customize | T4 screen | M | `TimelineCustomizeScreen`, counts, empty states, Settings row | Journey: mute a source, count drops, row gone on Today and Feed; AX3 screenshot |
| 2 | T5 discover | S | TipKit tip, VoiceOver labels | Tip shows once, never in tests; VoiceOver reads the timeline |
| 3 Notify, local | T6 kit | M | Keys, `NotifyContent.paper` and `.modelsRoundup`, memory, `NotifyBudget`, quiet hours, refresh fetches | `NotifyTests`: first refresh silent, no VI without the explainer, budget of three, quiet is passive, muted item never announced |
| 3 | T7 settings | S | Per-timeline sections, quiet hours, "Only the timeline I'm on", privacy.md C4 and C15 | `SettingsJourneyTests`; test notification on a device |
| 4 Push, blocked | T8 web | M | §7.1 to §7.5, ALGORITHM.md, privacy.tsx | `push-jobs.test.ts`, `-push.devices.test.ts`: paper job per language, caps per timeline, `sending` empty when off |
| 4 | T9 iOS | M | Registration rules of §6.4, `scope` refresh, extension lowers the level in quiet hours | Probe on a device after plan 005 and the transport probe. `PUSH_ENABLED` is the owner's switch |
| 4 | T10 Focus filter | S | §6.5 | On a device: a Focus selects Papers and holds a news banner |

T1 to T3 ship as one batch: a half-built switch would show news inside Papers. Phase 3 does not wait for Phase 2: with no rules the filter keeps everything. Phase 4 waits for plans 004 and 005 and a recorded 200 in the transport decision. After Phase 1 ships: the aidr-release flow and a /changelog entry (English only).

Done when: on a device, each timeline shows only its own content on all four tabs in EN and VI, the choice survives a relaunch and works offline, a muted word is gone from lists and notifications, and no day brings more than three alerts.

## 10. Open choices and recommendations

| # | Choice | Recommend | Why |
|---|---|---|---|
| 1 | Notifications follow the selected timeline, or per-timeline switches | Per-timeline switches, with "Only the timeline I'm on" as an opt-in | A menu tap that silently stops news alerts breaks trust. The opt-in gives the focus reading |
| 2 | Four scoped tabs, or fewer tabs in Papers and Models | Four scoped tabs | HIG [S10]; the tab bar must not change shape per mode |
| 3 | Sync the config to the account | No. Device only now; later iCloud key-value store across the reader's own devices | Account sync adds linked data, a table, an endpoint and a label change. The web keeps its own prefs in localStorage. iCloud needs a new entitlement and profile, an owner step |
| 4 | Fine filters for push on the server | No, on the phone | No new tracking. Cost: a customized timeline relies on the silent refresh, which iOS may delay |
| 5 | Analytics for timeline use | None | The brief says no new tracking. If wanted later: one enum-only value on an existing event |
| 6 | Do mutes also strip the brief text | No | Same rule the topics lane set: the brief stays whole |
| 7 | Language per timeline | Yes, in Phase 2 | A VI reader can read papers in English by choice. That is not a fallback |
| 8 | Models: one roundup, or one alert per release | One daily roundup, passive | Several releases land on some days; three alerts a day is the limit |
| 9 | Fully hidden logo, or a hint | Chevron and one tip | Threads [S2] |
| 10 | Logo menu on every tab | Today and the Feed cover only | Archive and Search have their own bars; a title there is enough |

## Sources

Fetched 2026-12-11 unless marked. Apple pages were read from the DocC JSON behind them.

- [S1] Instagram, Favorites and Following https://about.instagram.com/blog/announcements/favorites-and-following
- [S2] TechCrunch, 2024-11-06 https://techcrunch.com/2024/11/06/for-you-feeds-fail-on-election-night-offering-outdated-information-angering-users
- [S3] Tapbots, Ivory timeline tips https://tapbots.com/support/ivory/tips/timeline
- [S4] Apple Newsroom, Apple Sports, 2024-08 https://www.apple.com/ca/newsroom/2024/08/apple-sports-is-ready-for-football-season/
- [S5] Reeder, App Store listing and MacStories review (search summary only) https://apps.apple.com/us/app/reeder/id6475002485 and https://www.macstories.net/reviews/reeder-a-new-approach-to-following-feeds/
- [S6] Search summaries only: Bluesky pinned feeds https://www.howtogeek.com/blueskys-alternate-approach-to-feeds-is-one-of-its-best-features/ ; Slack 2020 bottom bar https://9to5mac.com/2020/05/11/slack-ios-major-update-bottom-bar-ui/ ; Discord 2023 layout https://www.dexerto.com/tech/discord-fixes-major-design-complaint-with-new-mobile-layout-as-it-finally-launches-2416750/
- [S7] HIG Toolbars, Titles ("Notes doesn't title the current note…") https://developer.apple.com/design/human-interface-guidelines/toolbars
- [S8] Apple Support, Filter emails in Mail on iPhone, Focus filter (search summary only) https://support.apple.com/guide/iphone/filter-emails-iph057d5e515/ios ; Podcasts library (search summary only) https://support.apple.com/guide/iphone/organize-your-podcast-library-iph4003ecb12/ios
- [S9] HIG Pop-up buttons https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons
- [S10] HIG Tab bars https://developer.apple.com/design/human-interface-guidelines/tab-bars
- [S11] HIG Toolbars https://developer.apple.com/design/human-interface-guidelines/toolbars
- [S12] SwiftUI ToolbarTitleMenu https://developer.apple.com/documentation/swiftui/toolbartitlemenu
- [S13] TipKit and WWDC24 10070, Customize feature discovery with TipKit (search summary only) https://developer.apple.com/documentation/tipkit
- [S14] App Intents, Focus https://developer.apple.com/documentation/appintents/focus
- [S15] Generating a remote notification, payload keys https://developer.apple.com/documentation/usernotifications/generating-a-remote-notification

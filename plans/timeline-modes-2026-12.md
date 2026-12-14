# Timeline modes, a personal timeline, and notifications that follow

Status (2026-12-14, chore/plans-sweep): PARTIAL. Web menu, `interests.json` timelines, the push backend and the analytics pair shipped (U5 on this branch, sweep); iPhone notification plan and settings (U3, U4) are open behind feat/ios-phase0.

Item status (2026-12-14):

- DONE: U0 12-topic table on iPhone: `ReaderInterest.swift` (17 topics), `InterestTableTests.swift`.
- DONE: U1 timelines in `interests.json`: version 3; `interests.ts:71,77`.
- DONE: U2 web masthead menu: `header/TimelineMenu.tsx` (2f6643e5, W2 variant).
- OPEN: U3 iPhone NotifyPlan, NotifyBudget, paper and models kinds: blocked: overlaps unmerged feat/ios-phase0 (keep/discard is an owner call, see branch-triage).
- OPEN: U4 iPhone settings, launch on Today, route: blocked: overlaps unmerged feat/ios-phase0 (keep/discard is an owner call, see branch-triage).
- DONE: U5 analytics pair: 2ba4394a (sweep) adds `timeline_switch` and the paper and models notify kinds on the web and iOS lists, and the `TimelineMenu` track call.
- DONE: U6 push backend follows the choice: migration 0091_push_device_topics, `push/jobs.ts`; `PUSH_ENABLED` still off.
- OPEN: U7 amend plan 005: part of ios-improve 005; needs U3 first.
- OPEN: U8 likes suggest a topic, U9 scope Feed: marked later; gated on `timeline_switch` data.
- OWNER-ONLY: iOS prefs-sync dependency: feat/ios-prefs-sync waits on the App Privacy label; its migration takes the next free number at merge time.
- OWNER-ONLY: Owner choices 1-6: 1 and 2 effectively decided (A, W2 shipped); choice 6 (App Store privacy label after push) is the owner's.

Written as: design, 2026-12-12. No app code in this change. Checked against master `6c8f665c`, `origin/feat/ios-fb-modes` `9791a45a`, `origin/ci/topics-1325` `4004effc`, `origin/feat/ios-prefs-sync` `c0513ce1` and `origin/docs/ios-timelines` `a9cf48a8`.

Owner's words: "research logo as hidden dropdown to switch timeline between AIDR, paper of the day and model release only timeline for the one want to focus on these topics also. support customize timeline based on personal like, notification also need to follow that."

The smallest change that meets it is to keep the logo menu that `feat/ios-fb-modes` built, close its gaps, add the same menu to the web masthead as links to the three pages that already exist, and make one choice (timeline plus topics) decide what a reader is notified about, first on the phone and then in the push registration.

## 1. Decisions in short

| #   | Decision                                                                                                                                                                                                      | Why                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1   | Three timelines with the ids `news`, `papers`, `models`. The reader sees them as "AI;DR", "Paper of the day", "Model releases".                                                                               | The enum is already `TodayTimeline` on fb-modes. One name, no second enum.                          |
| 2   | On the iPhone, keep the fb-modes menu. Add a Settings row, launch on Today outside news, and notification rules. Feed, Archive and Search stay news in v1.                                                    | Gaps, not a rewrite (section 3).                                                                    |
| 3   | On the web the timeline is the URL. `/`, `/papers` and `/models` exist. The masthead gets a small menu of those three links. The logo still links home. No `?timeline=` and no redirect.                      | Two URLs for one page hurt caching and search. The logo to home habit is kept (section 4).          |
| 4   | For the personal timeline, the chosen topics (`interests`) move stories up and "Only my topics" filters. Both exist. The topic table stays `apps/web/src/lib/interests.json`, and it gains the timeline list. | One table for web, iPhone and the Worker.                                                           |
| 5   | Notifications follow the timeline. News readers get the news kinds. Papers readers get the paper of the day and nothing else. Models readers get one roundup a day. Trending respects "Only my topics".       | The owner's sentence, and the example in the brief.                                                 |
| 6   | For push, the mode is stored as `kinds` (new kinds `paper` and `models`). One new column, `push_devices.topics`, filled only while "Only my topics" is on. No account.                                        | A second mode column could disagree with `kinds`. Topics need a column or the server cannot filter. |
| 7   | The cap is three alerts a day for each device. On the server the cap counts for each language and timeline. On the phone one counter guards every banner.                                                     | A device is in one timeline, so the group cap is the device cap.                                    |
| 8   | Telegram, email and Facebook do not change.                                                                                                                                                                   | They are one post for everyone (section 6.5).                                                       |

## 2. What exists

Each row was read in code. "fb-modes" paths are at `9791a45a`.

| Area                          | State                                                                                                                                                   | Evidence                                                                                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iPhone logo menu              | Built on fb-modes, not merged. A `Menu` behind the logo and name with three rows and a checkmark. The name in the bar follows the choice.               | fb-modes `apps/ios/AIDR/Today/TimelineMenu.swift:35-80`, rows `:42-52`, names `:15-21`                                                                                                      |
| Where the choice is kept      | `ReaderPrefs.timeline`, saved in `aidr.prefs`. An unknown value falls back to news.                                                                     | fb-modes `apps/ios/AIDRKit/Sources/AIDRKit/ReaderPrefs.swift:54-56`, `:92`, `:122`                                                                                                          |
| What the menu changes         | Today only. Papers and Models reuse the two pushed pages as Today's list. The topic button shows only on news.                                          | fb-modes `apps/ios/AIDR/Today/TodayView.swift:70-79`, `:94-99`                                                                                                                              |
| What the menu does not change | Feed, Archive, Search and notifications never read `timeline`.                                                                                          | `git grep -n timeline origin/feat/ios-fb-modes -- apps/ios/AIDR/Brief apps/ios/AIDR/Archive apps/ios/AIDR/Search apps/ios/AIDRKit/Sources/AIDRKit/Notify*.swift` finds only `BriefTimeline` |
| The app opens on Feed         | So a papers reader lands on news at launch.                                                                                                             | `apps/ios/AIDR/App/RootView.swift:39-49`, `apps/ios/DESIGN.md:245`                                                                                                                          |
| iPhone topics                 | fb-modes has 8 topics matched by category, multi-select, `onlyMyTopics`, and a brief that is never narrowed.                                            | fb-modes `ReaderInterest.swift:8`, `:81-84`, `ReaderPrefs.swift:87-95`                                                                                                                      |
| iPhone topics, other lane     | `ci/topics-1325` has 12 topics with tags and title patterns, a copy of the web table held by a test. It is not in fb-modes or prefs-sync.               | `origin/ci/topics-1325` `ReaderInterest.swift:9`, `apps/ios/AIDRKitTests/InterestTableTests.swift:22-38`; `git merge-base --is-ancestor` says no for both                                   |
| Web topics                    | On master since #1330. 12 topics, top 3 kept, matches move up, "Only my topics" filters, saved in `localStorage`.                                       | `apps/web/src/lib/interests.ts:5`, `:81`, `:93-98`, `:113`; `apps/web/src/lib/prefs.ts:125-127`, `:169`; `apps/web/src/components/FeedDays.tsx:80`                                          |
| Web masthead                  | The logo and "AI;DR" are one link to `/`. The nav has Today, Weeks, Calendar, Models. Papers is not in it.                                              | `apps/web/src/components/header/Brand.tsx:10-28`, `apps/web/src/components/header/lib.ts:104-114`                                                                                           |
| Web pages                     | `/papers`, `/papers/:date`, `/models`, `/models.xml`, `/api/papers`, `/api/models`. The home page shows the paper card only when the Papers chip is on. | `apps/web/src/routes/papers.index.tsx:21`, `apps/web/src/routes/models.tsx:21`, `apps/web/src/routes/index.tsx:359-360`                                                                     |
| iPhone notifications          | All local. Kinds: daily, edition ready, trending, weekly. No paper or models kind. No remote registration.                                              | `apps/ios/AIDRKit/Sources/AIDRKit/SettingsKeys.swift:6-13`, `RefreshJob.swift:70-74`, `apps/ios/AppStore/privacy.md:31`                                                                     |
| Local cap                     | None. A day can post daily, edition ready, each new trending story and weekly.                                                                          | No budget code in `NotifyScheduler.swift`; every banner passes `post` at `:206-215`                                                                                                         |
| Push backend (plan 004)       | On master, switched off. Anonymous row keyed by the hash of an install id. `kinds` is a comma list. Only trending is sent.                              | `apps/web/migrations/0088_push_devices.sql:6-19`, `apps/web/worker/push/devices.ts:10`, `apps/web/src/routes/api/push.devices.ts:41-58`, `apps/web/wrangler.toml:386-389`                   |
| Push cap                      | 3 alerts for each language in 24 hours, 2 of them trending. It is not a count for each device.                                                          | `apps/web/worker/push/jobs.ts:28-31`, `:107-124`, `apps/web/ALGORITHM.md:3592-3595`                                                                                                         |
| Push trigger                  | Only Telegram `sent` rows. Nothing for the paper or for models.                                                                                         | `apps/web/worker/push/jobs.ts:49-63`, `apps/web/ALGORITHM.md:3585-3590`                                                                                                                     |
| APNs transport                | The probe has not run.                                                                                                                                  | `docs/decisions/apns-transport.md:39-41`                                                                                                                                                    |
| Account sync                  | prefs-sync sends every `ReaderPrefs` key, so `timeline` and `interests` sync with no extra work. Waits for migration 0110.                              | `origin/feat/ios-prefs-sync` `PrefsSync.swift:94-98`, `apps/web/migrations/0091_user_prefs.sql`                                                                                             |
| Earlier design                | `plans/ios-timelines.md` on `origin/docs/ios-timelines` is iPhone only and was written before fb-modes could be read (its line 14). It has ten lanes.   | `git show origin/docs/ios-timelines:plans/ios-timelines.md`                                                                                                                                 |
| Habit rules                   | One optional notification a day by default, no badges, no streaks, at most three alerts a day.                                                          | `apps/ios/DESIGN.md:17`, `:343-346`                                                                                                                                                         |

Two branches disagree. `ci/topics-1325` says "Only my topics" also narrows today's Feed deck (its `apps/ios/DESIGN.md:297`). fb-modes says Feed does not change and the brief is never personalised (its DESIGN.md Onboarding paragraph, commit `0b393892`). Use the fb-modes rule. It is the later commit and the one going out in iOS 0.1.33. Take only the 12-topic table and its test from `ci/topics-1325` (unit U0).

## 3. Timeline modes on the iPhone

### 3.1 What each mode shows

|                       | AI;DR (`news`)                                      | Paper of the day (`papers`)                          | Model releases (`models`) |
| --------------------- | --------------------------------------------------- | ---------------------------------------------------- | ------------------------- |
| Today                 | Day header, the brief, More today, For you. As now. | The newest pick as the page, earlier picks under it. | Releases by day, 14 days. |
| The brief             | The same for every reader. Topics never narrow it.  | Not shown.                                           | Not shown.                |
| Topic button          | Shown.                                              | Hidden.                                              | Hidden.                   |
| Launch tab            | Feed, as now.                                       | Today (new).                                         | Today (new).              |
| Feed, Archive, Search | News.                                               | News in v1.                                          | News in v1.               |
| Paper card on Today   | On a day with a pick.                               | Not needed.                                          | Not needed.               |
| Notifications         | Section 6.                                          | Section 6.                                           | Section 6.                |

### 3.2 The menu as built, and its gaps

The control is right. It is a system `Menu`, so the rows scale with text size and VoiceOver reads them. The label says "AI;DR, News" with a hint (`TimelineMenu.swift:73-76`). The bar item stays at the bar's size and a long press shows it large (`:71-72`). The choice survives a relaunch (`ReaderPrefsTests.theTimelineSurvivesARelaunchAndStartsOnNews`, `PapersJourneyTests.testTheLogoMenuSwitchesTodaysTimelineAndARelaunchKeepsIt`).

| Gap                                                                                                                                                                   | What to do                                                                                                            | Unit   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------ |
| G1. The app opens on Feed, which is news in every mode.                                                                                                               | Launch on Today when the timeline is not news. One line in `RootView.AppTab.launch`.                                  | U4     |
| G2. The only hint is a 10 pt chevron (`TimelineMenu.swift:60-62`). Threads hid Following behind its logo and readers did not find it [R2].                            | Add a "Timeline" row with the same three choices to Settings, Interests. A hidden gesture needs a visible second way. | U4     |
| G3. The row says "News" (`TimelineMenu.swift:8`). The owner says "AIDR". The web menu needs the same words.                                                           | Row titles: "AI;DR", "Paper of the day", "Model releases". The bar keeps "AI;DR", "Papers", "Models".                 | U4     |
| G4. Notifications ignore the timeline.                                                                                                                                | Section 6.                                                                                                            | U3, U4 |
| G5. A tapped notification can only open a story (`NotifyDelegate.swift:18-20`, `NotifyContent.swift:146-150`).                                                        | Add a route key for the paper and the models page. The tap pushes the page on Today and never changes the timeline.   | U4     |
| G6. The topic table differs from the web (8 topics by category against 12 by category, tag and title).                                                                | Bring the `ci/topics-1325` table and test onto the fb-modes line.                                                     | U0     |
| G7. No event says the menu was used, so nobody can tell if readers find it. `notify_toggle` accepts four kinds only (`apps/web/src/lib/analytics/events.ts:503-509`). | One enum-only event `timeline_switch` and two more toggle kinds.                                                      | U5     |
| G8. Feed, Archive and Search are not scoped.                                                                                                                          | Leave for v1 and say so in DESIGN.md. Scope Feed next if `timeline_switch` shows use (U9).                            | later  |

Not gaps: large text, the checkmark, the selected trait, persistence, the unknown-value fallback, and reuse of the two pages.

Deep links. The app has no URL handling today (no `onOpenURL`, no associated domains). Do not add one for this. When universal links arrive, `/papers` and `/models` map to `Route.paper` and `Route.models` (`apps/ios/AIDR/App/Route.swift:15-17`) and leave the timeline alone.

## 4. Timeline modes on the web masthead

On the web the three timelines are already three pages. The missing part is a way to move between them from the logo, and any link to `/papers` in the nav.

**Look.** `[;] AI;DR ⌄` on the home page. `[;] AI;DR · Papers ⌄` on `/papers` and `/papers/:date`. `[;] AI;DR · Models ⌄` on `/models`. Under 700 px the mode word hides and the chevron stays.

**Behaviour.** The logo and "AI;DR" stay one link to `/`. The chevron beside them is a button that opens a small panel with three links: AI;DR (`/`), Paper of the day (`/papers`), Model releases (`/models`). The current one carries `aria-current="page"` and a checkmark. Each link keeps the reader's language the way `Brand` does (`Brand.tsx:12`).

**Why the logo stays a link.** Readers have learned that the logo goes home, and a page that follows the habit "reduces confusion by matching your UI to users' expectations" [R6]. `Brand.test.tsx` holds that link. A link also opens in a new tab and works before the page hydrates. The owner asked for the logo itself to be the dropdown. If that is wanted on the web too, it is a small change inside the same component: the whole brand becomes the button and the first link in the panel goes home. See section 7, choice W.

**Accessibility.** Use the disclosure pattern, not the `menu` role. Site navigation "does not provide the complex functionality" a menu widget promises to a screen reader [R5]. The button has `aria-expanded` and `aria-controls`. Enter and Space toggle it. Escape closes it and puts focus back on the button. Tab moves through the links. The hit area is 44 px on phones. At 200% zoom on a 320 px screen the header must not scroll sideways. The ui-sdk package ships `navigation-menu`, `menu`, `collapsible` and `popover`. Read its docs first (AGENTS.md, ui-sdk) and pick the part that renders links. `GetAIDRMenu.tsx:15-32` is the house example of a header popover.

**Persistence.** The URL is the state. A reader who wants papers bookmarks `/papers`. The home page never redirects to a saved timeline. Its HTML is cached for everyone, and a client redirect would flash the news first. So the web saves no timeline in v1. When account prefs reach the web, add `Prefs.timeline` then.

**What does not change.** `/models` stays in the nav (`lib.ts:114`). The Papers chip and its card stay on the home page. There is no `/?timeline=papers`, because `/papers` is the canonical page (`papers.index.tsx:44`).

**Notifications on the web.** A reader gets none from the web itself. The web offers email, Telegram, Facebook and `/models.xml`, so there is nothing to follow in v1.

## 5. Personal timeline

### 5.1 How topics shape the ranking

This part is built on both platforms. Keep it.

- The first 3 stories of a day keep their place for everyone (`KEEP_TOP`, `interests.ts:93`; `Personalize.keepTop`, fb-modes `ReaderInterest.swift:105`).
- After them, stories on the reader's topics move up. Each group keeps its published order (`personalizeDays`, `interests.ts:113-145`; `Personalize.order`, fb-modes `ReaderInterest.swift:116-133`).
- "Only my topics" removes the rest. It is off by default and does nothing with no topic chosen (fb-modes `ReaderPrefs.swift:95`).
- The brief and the AI;DR digest are never personalised.
- Nothing is scored again and nothing is sent. The ranking runs on the device from the feed every reader gets.

### 5.2 How it composes with the timeline

`timeline` picks the set of content. `interests` order the news. `onlyMyTopics` filters the news. Papers has one pick a day and Models is a dated list, so topics do nothing there in v1. Notifications are a function of the same three values (section 6).

### 5.3 "Based on personal like": two readings

1. What the reader likes, meaning the topics they chose. Built.
2. The Like button. Likes are kept on the phone by story id with a time, not by topic (`apps/ios/AIDRKit/Sources/AIDRKit/StoryLikes.swift:6-19`, `:46-47`).

This design takes reading 1 for v1. For reading 2 it proposes a suggestion, not a silent reorder (U8, later). When the reader likes a story, count its topics in a small on-device table. When a topic the reader does not follow reaches 3 likes in 30 days, the topic sheet shows one line, "You liked 3 stories on Chips & infra. Follow it?". A reader can explain a list they chose. They cannot explain one that moved by itself.

### 5.4 Data shape

One table, `apps/web/src/lib/interests.json`, version 2. It keeps `interests` and `roles` and gains `timelines`:

```json
"timelines": [
  { "id": "news",   "notify": ["daily", "editionReady", "trending", "weekly"], "push": ["trending", "edition", "weekly"] },
  { "id": "papers", "notify": ["paper"],  "push": ["paper"] },
  { "id": "models", "notify": ["models"], "push": ["models"] }
]
```

| Type                                                                  | Where                                  | Shape                                                           | New?                                 |
| --------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------- | ------------------------------------ |
| `TimelineId`                                                          | `apps/web/src/lib/interests.ts`        | `"news" \| "papers" \| "models"`, derived from the table        | new                                  |
| `TIMELINES`, `timelineOfPushKind(kind)`                               | same file                              | the table rows, and the row a push kind belongs to              | new                                  |
| `InterestId`, `TopicChoice`                                           | same file, `:5`, `:95-98`              | `{ interests, onlyMyTopics }`                                   | exists                               |
| `TodayTimeline`                                                       | `AIDRKit/ReaderPrefs.swift`            | `news, papers, models`                                          | exists on fb-modes                   |
| `ReaderPrefs.timeline`, `.interests`, `.onlyMyTopics`, `.topicFilter` | same file                              | the saved choice                                                | exists on fb-modes                   |
| `NotifyKind`                                                          | `AIDRKit`, new file `NotifyPlan.swift` | `daily, editionReady, trending, weekly, paper, models`          | new. Today the kinds are loose keys. |
| `NotifyPlan`                                                          | same file                              | pure functions, below                                           | new                                  |
| `PushChoice`                                                          | same file                              | `{ kinds: [String], topics: [String] }`, what the app registers | new                                  |
| `Registration.topics`                                                 | `apps/web/worker/push/devices.ts`      | `InterestId[]`                                                  | new field                            |
| `PushKind`                                                            | same file, `:10`                       | adds `"paper"`, `"models"`                                      | changed                              |

```swift
public enum NotifyPlan {
  /// The kinds this timeline may post. Read from the table copy.
  public static func kinds(for timeline: TodayTimeline) -> Set<NotifyKind>
  /// True when the timeline allows the kind and its switch is on.
  public static func allows(_ kind: NotifyKind, prefs: ReaderPrefs, defaults: UserDefaults) -> Bool
  /// True when a trending story may be announced: no topic filter, or the story is on it.
  public static func announces(_ item: Item, prefs: ReaderPrefs) -> Bool
  /// What to send to PUT /api/push/devices. Topics only while "Only my topics" is on.
  public static func registration(prefs: ReaderPrefs, defaults: UserDefaults) -> PushChoice
}
```

The iPhone keeps its Swift copy of the table, held by `InterestTableTests`, which reads the JSON file in the repo. Add the timeline rows to that test. The Worker imports the JSON, so it cannot drift.

The choice lives on the device (`aidr.prefs` on the iPhone, `news_prefs` on the web). With prefs-sync it also follows a signed-in account, because that lane sends every `ReaderPrefs` key. A second iPhone then adopts the timeline, and its notifications follow. That is right, because the timeline is the reader's choice, not the phone's. Add the two new switches to `NotifyChoices` in that lane.

## 6. Notifications follow the choice

### 6.1 The rule

| Timeline         | Kinds offered                                           | Says                                                                                  | When                                                                                                                                    | Topics                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI;DR            | Daily edition, edition ready, trending, weekly. As now. | As now.                                                                               | As now.                                                                                                                                 | For trending, with "Only my topics" on, only a story on the topics is announced. With it off nothing changes. The daily edition, edition ready and weekly never change, because the brief is the same for everyone. |
| Paper of the day | Paper                                                   | "Paper of the day", the paper's title, the one-line summary in the reader's language. | Once, when a refresh first sees a pick with that language's explainer. The pick is published from 00:30 UTC (`ALGORITHM.md:2942-2943`). | None.                                                                                                                                                                                                               |
| Model releases   | Models                                                  | "3 new models", then their names. Passive level.                                      | Once a day, when a refresh first finds releases newer than the last one announced. A day with none posts nothing.                       | None.                                                                                                                                                                                                               |

- A papers reader gets the paper and no trending, no daily edition and no weekly. That is the example in the brief.
- Switching the timeline switches what is offered. Each switch keeps its own saved value, so going back to AI;DR restores the reader's news choices.
- Settings, Notifications opens with one line: "Notifications follow your timeline: Paper of the day." and a "Change" link to the Timeline row. Below it are only the rows that timeline offers. Nothing changes without the reader being able to see it on this screen.
- No fallback across languages. A Vietnamese reader hears about the paper once `explainer_vi` exists (`apps/web/migrations/0089_paper_of_day.sql:23-24`).
- The first refresh in a timeline only remembers what is there, as trending and edition do now (`NotifyMemory.swift:38-40`, `:61`). Memory keeps recording in every timeline, so a switch back to AI;DR does not dump a backlog.
- A tap opens the paper or the models page on Today. It does not change the timeline.

### 6.2 On the iPhone (works today, no server)

- One guard, not four. `NotifyPrefs.daily`, `editionReady`, `trending` and `weekly` (`SettingsKeys.swift:36-45`) ask `NotifyPlan.allows`. The scheduler and the settings screen already read those functions, so both follow.
- `RefreshJob.run` (`RefreshJob.swift:70-74`) also fetches `.papers` or `.models(lang)` when the timeline is that one, and calls the two new notes. Outside news it cancels the pending daily requests.
- `NotifyMemory.trending` (`NotifyMemory.swift:64-68`) filters its candidates with `NotifyPlan.announces` before it takes the first.
- `earliestRefresh` (`SettingsKeys.swift:57-69`) asks for a refresh soon after 00:30 UTC in the papers timeline.
- The cap. Add `NotifyBudget`. It keeps the times of the banners posted in the last 24 hours in UserDefaults. `NotifyScheduler.post` (`:206-215`) is the one door for every banner that fires at once, so the check goes there. The scheduled daily request counts as one while it is on. With the budget spent a banner is dropped, not queued. Papers and Models post at most one a day, so only AI;DR can reach the cap.

### 6.3 Push: what the server stores for a device, with no account

Today a row holds the install hash, token, env, `lang`, `kinds`, `tz` and the app version (`0088_push_devices.sql:6-19`).

- **The mode is stored as `kinds`, with no new column.** The app registers the kinds its timeline allows and the reader left on. A papers reader registers `["paper"]`. `kinds` is already a comma list, so the two new kinds need no migration. A `timeline` column beside `kinds` could say "papers" while `kinds` says "trending". With one field that state cannot exist.
- **One timeline for each device.** `parseRegistration` refuses kinds from two timelines with `invalid_kinds`. This makes the cap in 6.4 hold for a device.
- **`models` is accepted and stored now, and sent later.** The roundup stays local in v1. The `sending` answer already tells the app which kinds the server really sends (`push.devices.ts:54-58`), so a later server change reaches old builds.
- **Topics need one new column.** `topics TEXT NOT NULL DEFAULT ''`, a comma list of interest ids. Empty means every story. The app sends topics only while "Only my topics" is on. A reader whose topics only move stories up sends none.

```json
PUT /api/push/devices
{"install_id":"<uuid>","token":"<hex>","env":"production","lang":"en",
 "kinds":["trending"],"topics":["policy","chips"],"tz":"Asia/Ho_Chi_Minh","app_version":"0.1.40"}
```

`200 {"sending":["trending"]}`. `topics` is optional, at most 12 known ids (`cleanInterests`, `interests.ts:71-74`), else `400 invalid_topics`.

Sending:

- Trending. The consumer works out the story's topics once with `matchesInterest`, the same function the web list uses. The device query (`apps/web/worker/push/consume.ts:108-113`) adds `AND (topics = '' OR instr(',' || topics || ',', ?) > 0 OR ...)`, one `instr` for each topic of the story. A story on no topic goes only to devices with no filter. `storyCopySql` (`apps/web/worker/notify/index.ts:473-487`) returns the category and URL but not the tags, so the unit adds what `matchesInterest` needs.
- Paper. A new deriver in `jobs.ts` reads the paper table, not Telegram rows. For each language, when today's `paper_of_day` row has that language's explainer, insert the job `('paper', lang, date)`. The first run seeds, like the others (`jobs.ts:85-105`). The payload carries `kind: "paper"` and `date`, thread `aidr.paper`, collapse id `paper-<date>`, a 12 hour expiry. This is the one push that does not mirror a Telegram post. Say so in ALGORITHM.md, which now states that a push never carries a story the channel did not choose (`:3585-3586`).
- The silent refresh does not change. It goes to every device (`consume.ts:106-109`) and wakes the app for the local kinds.

Privacy. The row stays anonymous (`push.devices.ts:41-43`). The new fact is that up to 12 coarse topic ids sit beside a push token while "Only my topics" is on. They go when the reader turns the switch off, turns notifications off, or the token dies. Update the iPhone paragraph of `apps/web/src/routes/privacy.tsx` (near `:255`) in English and Vietnamese, and `apps/ios/AppStore/privacy.md`. The App Store label is an owner item.

### 6.4 The cap of three a day

- Server. `overCap` (`jobs.ts:107-124`) counts jobs for a language across all alert kinds. Change it to count within the job's timeline (`timelineOfPushKind`). News keeps 3 with 2 trending. A paper job is one a day by its key and is never blocked by news traffic that papers readers do not get. A device is in one timeline, and a topic filter only removes sends, so no device gets more than its group's cap.
- Phone. `NotifyBudget` (6.2). When the server sends a kind, the app stops its own banner for that kind (plan 005 owns this), so the two paths do not add up.

### 6.5 Telegram, email and Facebook stay as they are

They are one post for a whole channel. `subscribers` holds an email, a language and mail format choices, and no topic (`apps/web/migrations/0004_subscribers.sql:1-7`). A digest for each reader would break the rule that the brief is the same for everyone, and it needs a renderer for each reader. Not planned. A reader who wants only model releases by feed has `/models.xml`.

## 7. Alternatives

|                                                 | A. One choice drives everything (recommended)                                                                 | B. Same, but the server never sees topics                                                                                             | C. Switches for each timeline (the earlier iPhone plan)                       |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| What the reader does                            | Picks a timeline and topics. Notifications follow.                                                            | The same.                                                                                                                             | Sets a switch and a time for each timeline, plus mutes and keywords.          |
| Matches "notification also need to follow that" | Yes, by default.                                                                                              | Yes on the phone. Late or missing for filtered readers on push.                                                                       | Only if the reader turns on "Only the timeline I'm on".                       |
| Server stores                                   | `kinds`, and `topics` while "Only my topics" is on.                                                           | `kinds` only.                                                                                                                         | `kinds` only.                                                                 |
| Trending for a reader with "Only my topics" on  | Pushed in minutes, filtered on the server.                                                                    | The app does not register `trending` and waits for its own refresh, which iOS may run hours later. That delay is why plan 004 exists. | The same as B.                                                                |
| Cap                                             | One group cap equals the device cap.                                                                          | The same.                                                                                                                             | Three timelines share three slots. With all on there is no room for trending. |
| Privacy text                                    | One new sentence, an owner check of the label.                                                                | No change.                                                                                                                            | No change.                                                                    |
| Size                                            | 6 units, 1 migration.                                                                                         | 6 units, no migration.                                                                                                                | 10 lanes, four scoped tabs, a customize screen, quiet hours.                  |
| Risk                                            | The reader switches timeline and news alerts stop. Covered by the line at the top of Settings, Notifications. | Filtered readers think trending is broken.                                                                                            | Many settings for a calm app.                                                 |

The recommendation is A. It is what the owner asked for and it has the fewest settings. B is the fallback if the owner does not want topics on the server. The only difference is one rule in `NotifyPlan.registration` (no `trending` kind while a topic filter is on) and no migration. C stays useful as research. Its scoped tabs, mutes, quiet hours and Focus filter are deferred, not rejected.

Choice W, the web trigger:

|                        | W1. Split: logo links home, chevron opens the menu (recommended) | W2. The whole brand opens the menu                |
| ---------------------- | ---------------------------------------------------------------- | ------------------------------------------------- |
| Owner's words          | A dropdown at the logo, not the logo itself.                     | Exact. Same as the iPhone.                        |
| Logo goes home         | Yes.                                                             | No. Home is the first row, or the Today nav item. |
| New tab, no JavaScript | Work.                                                            | The brand does nothing before hydration.          |
| Phone header width     | One more 44 px target beside the search box.                     | No extra target.                                  |
| Tests                  | `Brand.test.tsx` unchanged.                                      | Rewrite it.                                       |

The share of readers who use the logo link cannot be measured today, because `Brand` and the Today nav item send the same event (`Brand.tsx:13`, `HeaderNav.tsx:36`).

## 8. Implementation units

Order matters. Each unit is one branch with no PR, landed with `pnpm ship`. iOS units cannot be built on this host. The check is an `ios.yml` run, so the agent pushes, starts the run, reports the run id and stops.

Before any unit, `feat/ios-fb-modes` must land (another session owns it).

| #   | Unit                                                                                                                                                                                                                                                                                               | Size        | Files owned                                                                                                                                                                                                                                                                                                                                                                       | Verify                                                                                                                                                                                                                                                                                                                                          | Migration                                                                                                                                                                                                                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U0  | iPhone uses the 12-topic table. Port `ReaderInterest` (4 topics, tags, title patterns), `ReaderRole` and `InterestTableTests` from `origin/ci/topics-1325` onto master after fb-modes. Keep the fb-modes rules: Feed unchanged, brief untouched.                                                   | S           | `apps/ios/AIDRKit/Sources/AIDRKit/ReaderInterest.swift`, `apps/ios/AIDRKitTests/InterestTableTests.swift`, `PersonalizeTests.swift`, the role step in `apps/ios/AIDR/Onboarding/OnboardingFlow.swift`                                                                                                                                                                             | `gh workflow run ios.yml --ref <branch>`, unit tests green                                                                                                                                                                                                                                                                                      | none                                                                                                                                                                                                                                                  |
| U1  | The table names the timelines. Add `timelines` to the JSON (version 2). Export `TimelineId`, `TIMELINES`, `timelineOfPushKind`.                                                                                                                                                                    | S           | `apps/web/src/lib/interests.json`, `interests.ts`, `interests.test.ts`                                                                                                                                                                                                                                                                                                            | `pnpm --filter @aidr/web test -- interests`, `pnpm exec biome lint apps/web/src/lib`, `pnpm --filter @aidr/web check-types`                                                                                                                                                                                                                     | none                                                                                                                                                                                                                                                  |
| U2  | Web masthead menu (section 4, W1). New `TimelineMenu.tsx` beside `Brand`, placed in both header rows. New nav event placement if the event list needs one.                                                                                                                                         | M           | `apps/web/src/components/header/TimelineMenu.tsx` and its test, `WideRow.tsx`, `CompactRow.tsx`, `apps/web/src/lib/analytics/events.ts` (placement only)                                                                                                                                                                                                                          | `pnpm --filter @aidr/web test -- header`, `check-types`, `biome lint`. After merge, once: the bundle budget (`apps/web/scripts/check-bundle-budget.ts:32`) and `verify-aidr drive` on `/`, `/papers`, `/models`                                                                                                                                 | none                                                                                                                                                                                                                                                  |
| U3  | iPhone kit: notifications follow the choice (6.1, 6.2). `NotifyKind`, `NotifyPlan`, `NotifyBudget`, `NotifyContent.paper` and `.modelsRoundup`, memory keys, two switches, the refresh fetches, the trending topic filter, the timeline rows in `InterestTableTests`. Needs U0 and U1.             | M           | `apps/ios/AIDRKit/Sources/AIDRKit/NotifyPlan.swift` (new), `NotifyContent.swift`, `NotifyMemory.swift`, `NotifyScheduler.swift`, `SettingsKeys.swift`, `RefreshJob.swift`, `apps/ios/AIDRKitTests/NotifyPlanTests.swift` (new), `NotifyTests.swift`                                                                                                                               | `ios.yml` unit tests. Cases: a papers reader gets no trending; the first refresh is silent; no Vietnamese paper without `explainer_vi`; a fourth banner in 24 hours is dropped; trending off-topic is not announced with the filter on and is announced with it off                                                                             | none                                                                                                                                                                                                                                                  |
| U4  | iPhone app: the settings and the small gaps (G1, G2, G3, G5). Notification rows by timeline with the top line, the Timeline row in Interests, launch on Today outside news, the notification route, DESIGN.md and `privacy.md`. Needs U3.                                                          | M           | `apps/ios/AIDR/Settings/NotificationSettingsScreen.swift`, `InterestsSettingsScreen.swift`, `apps/ios/AIDR/Today/TimelineMenu.swift`, `apps/ios/AIDR/App/RootView.swift`, `apps/ios/AIDR/Notifications/NotifyDelegate.swift`, `apps/ios/AIDRUITests/SettingsJourneyTests.swift`, `apps/ios/DESIGN.md`, `apps/ios/AppStore/privacy.md`                                             | `ios.yml` journeys and EN and VI screenshots of the three notification screens. Then `verify-aidr-ios drive` from the main session                                                                                                                                                                                                              | none                                                                                                                                                                                                                                                  |
| U5  | Analytics pair. `timeline_switch { to }` and the toggle kinds `paper`, `models`, in the web list and the Swift list, which a test holds equal (`ALGORITHM.md:789`).                                                                                                                                | S           | `apps/web/src/lib/analytics/events.ts`, `apps/ios/AIDRKit/Sources/AIDRKit/AnalyticsEvent.swift`, their tests, the two `track` calls                                                                                                                                                                                                                                               | `pnpm --filter @aidr/web test -- events`, then `ios.yml`                                                                                                                                                                                                                                                                                        | none                                                                                                                                                                                                                                                  |
| U6  | Push backend follows the choice (6.3, 6.4). Kinds `paper` and `models`, one timeline for each device, `topics`, the paper job and payload, the topic filter, the cap by timeline, `sending`, ALGORITHM.md, `privacy.tsx`. `PUSH_ENABLED` stays off. Needs U1.                                      | M           | `apps/web/migrations/<next>_push_device_topics.sql`, `docs/decisions/migration-rollback.md` (one line), `apps/web/worker/push/devices.ts`, `jobs.ts`, `consume.ts`, `apns.ts`, `apps/web/src/routes/api/push.devices.ts`, `apps/web/worker/__tests__/push-*.test.ts`, `apps/web/src/routes/api/-push.devices.test.ts`, `apps/web/ALGORITHM.md`, `apps/web/src/routes/privacy.tsx` | `pnpm --filter @aidr/web test -- push`, `test -- migration`, `check-types`, `biome lint apps/web/worker/push`. Cases: mixed kinds refused; a device with topics `policy` gets a policy story and not a chips story; a device with no topics gets both; a paper job for each language with an explainer; a capped news day still sends the paper | yes. Additive: `ALTER TABLE push_devices ADD COLUMN topics TEXT NOT NULL DEFAULT ''`. Next free number: 0091 belongs to `feat/ios-prefs-sync`, so 0092 if that lands first. Old Worker code ignores the column, so a rollback leaves the schema alone |
| U7  | Plan 005 registers with `NotifyPlan.registration`. Not new code here: when 005 runs, its registration body takes `kinds` and `topics` from U3, it registers again when the timeline, the topic filter, the language or a switch changes, and it stops the local banner for each kind in `sending`. | part of 005 | `plans/ios-improve-2026-12/005-apns-ios-registration.md` (amend before it runs)                                                                                                                                                                                                                                                                                                   | 005's own checks                                                                                                                                                                                                                                                                                                                                | none                                                                                                                                                                                                                                                  |
| U8  | Later. Likes suggest a topic (5.3).                                                                                                                                                                                                                                                                | S           | `StoryLikes.swift`, the topic sheet                                                                                                                                                                                                                                                                                                                                               | `ios.yml`                                                                                                                                                                                                                                                                                                                                       | none                                                                                                                                                                                                                                                  |
| U9  | Later. Scope the Feed tab to the timeline, if `timeline_switch` shows readers use Papers or Models.                                                                                                                                                                                                | M           | `apps/ios/AIDR/Brief/*`                                                                                                                                                                                                                                                                                                                                                           | `ios.yml` journeys                                                                                                                                                                                                                                                                                                                              | none                                                                                                                                                                                                                                                  |

U1 goes first. U2 and U6 are web and share no file, so they can run at once. U0, U3 and U4 are one iPhone line, in that order. U5 also edits `events.ts`, so it lands after U2 and with U4. After U2 or U4 ships, add a `/changelog` entry in English and run the aidr-release flow. No `algorithm.ts` entry is needed, because no ranking, scoring, prompt or model chain changes.

The work is done when all of these hold:

- On a device each timeline shows its own Today and posts only its own kinds.
- A papers reader gets one paper banner and no trending.
- With "Only my topics" on, a trending story off the topics posts no banner.
- No day brings more than three alerts.
- On the web the menu reaches all three pages with a keyboard.
- With push on in a test, a device with topics gets only matching trending pushes.

## 9. Open choices for the owner

| #   | Choice                                                                                      | Recommended                                                                            |
| --- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | Topics on the server for push (A) or never (B)                                              | A                                                                                      |
| 2   | Web trigger: split (W1) or the whole brand (W2)                                             | W1                                                                                     |
| 3   | An AI;DR reader who also wants the paper alert                                              | Not in v1. It would be a fourth alert. Add a switch later and count it in the news cap |
| 4   | Feed, Archive and Search scoped to the timeline                                             | Later (U9), after the event shows use                                                  |
| 5   | Mutes, keywords, a language for each timeline, quiet hours, Focus filter (the earlier plan) | Deferred                                                                               |
| 6   | App Store privacy label after U6 and plan 005                                               | Owner checks                                                                           |

## References

- [R1] Instagram: "tap on Instagram in the top left corner of your home page to choose what you see". https://about.instagram.com/blog/announcements/favorites-and-following
- [R2] TechCrunch, 2024-11-06: "the Following feed is fairly hidden in the Threads app". https://techcrunch.com/2024/11/06/for-you-feeds-fail-on-election-night-offering-outdated-information-angering-users
- [R3] Tapbots Ivory: "Just tap on the Home title button at the top and you can select from one of your lists". https://tapbots.com/support/ivory/tips/timeline
- [R4] HIG, Pop-up buttons: "Give people a way to predict a pop-up button's options without opening it". https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons
- [R5] W3C ARIA Authoring Practices, disclosure navigation menu. https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/
- [R6] Nielsen Norman Group, homepage links. https://www.nngroup.com/articles/homepage-links/
- [R7] Firebase Cloud Messaging topics: a device opts in to a topic with no account, for "publicly available information like weather alerts". The same idea as 6.3, kept in our own table. https://firebase.google.com/docs/cloud-messaging/topic-messaging

R1 to R4 come from `plans/ios-timelines.md` on `origin/docs/ios-timelines`, fetched there on 2026-12-11 and not fetched again. R5 to R7 were fetched on 2026-12-12 through a page summary tool, so check a quote at its link before reusing it.

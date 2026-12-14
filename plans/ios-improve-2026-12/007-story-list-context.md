# Plan 007: A story opened from a Day or Week screen swipes through that screen's list

Status (2026-12-14, ecb98a80): OPEN. blocked: overlaps unmerged feat/ios-phase0 (keep/discard is an owner call, see branch-triage). `DayScreen.swift:54`, `WeekScreen.swift:48`, `TodayView.swift:180-182` still write `storyIDs` passively.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- apps/ios/AIDR/Archive/DayScreen.swift apps/ios/AIDR/Archive/WeekScreen.swift apps/ios/AIDR/Today/TodayView.swift apps/ios/AIDR/Today/DigestSection.swift apps/ios/AIDRUITests/ArchiveJourneyTests.swift`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Why this matters

`AppState.storyIDs` is one app-wide list, "the list the open story belongs to".
`RouteDestination` reads it at push time. The Day and Week screens write it
passively (when their content loads), but Today also writes it passively, on
appear and every time its ranked list changes, including after a background
refresh while the reader is in another tab. So the reader opens a Day or Week,
Today refreshes underneath, and the tapped story gets Today's list: no swipe
neighbours from the day or week, and a wrong "Read next". The fix is to make
every list owner write the list when a row is tapped (as `StoryRow` already does)
and drop the passive writes, so nothing can overwrite the list while a screen
is open.

## Current state

Verified at HEAD (e9296911; the Archive files are unchanged since d22d4cdd except as noted by the drift check).

Files:

- `apps/ios/AIDR/App/AppState.swift` — the global list (line 18: `var storyIDs: [String] = []`).
- `apps/ios/AIDR/App/RouteDestination.swift` — reads it at push time:

  ```swift
  12    case .story(let id): StoryScreen(id: id, lang: lang, list: appState.storyIDs)
  ```
- `apps/ios/AIDR/Archive/DayScreen.swift` — passive write, lines 11 and 52-54:

  ```swift
  11   @Environment(AppState.self) private var appState
  ...
  52     .onChange(of: model.day?.stories.map(\.storyId) ?? [], initial: true) { _, ids in
  53       if !ids.isEmpty { appState.storyIDs = ids }
  54     }
  ```

  Rows that push a story and set nothing on tap: `DigestBulletRow` (line 111,
  `NavigationLink(value: Route.story(id: id)) { row(item, topic, color) }`
  then `.buttonStyle(.plain)`) and `RankedRow` (line 197,
  `NavigationLink(value: Route.story(id: story.storyId)) {` ... line 225
  `.buttonStyle(.plain)`). `DayDigest` (line 79) builds the digest rows
  (`DigestBulletRow(bullet: bullet, stories: stories, lang: lang)`, line 89);
  `DayRanked` (line 147) builds `RankedRow(story: story, item: ..., lang: lang, thumbs: true, summaries: ..., stories: stories)` (lines 161-163). `DayScreen.content` calls
  `DayDigest(day: day, stories: model.stories, lang: lang)` and
  `DayRanked(day: day, stories: model.stories, lang: lang)` (lines 70-71).
  The list the screen means is `day.stories.map(\.storyId)` (ranked order).
- `apps/ios/AIDR/Archive/WeekScreen.swift` — passive write, lines 11 and 50-52:

  ```swift
  50     .onChange(of: stories.map(\.itemId), initial: true) { _, ids in
  51       if !ids.isEmpty { appState.storyIDs = ids }
  52     }
  60   private var stories: [ArchiveWeekStory] { model.edition?.stories(in: lang) ?? [] }
  ```

  `WeekStoryCard` (line 239) is the only row; its link is
  `NavigationLink(value: Route.story(id: story.itemId)) {` (line 246), then
  `.buttonStyle(.plain)` (line 253). It is built twice in `WeekScreen.content`:
  `WeekStoryCard(story: story, style: .hero, blurbLines: story.rank == 1 ? nil : 3, lang: lang)` (line 167)
  and `WeekStoryCard(story: story, style: .tile, lang: lang)` (line 170).
- `apps/ios/AIDR/Today/TodayView.swift` — the stomping writes, lines 160-164 (`ranked` is
  `TodayStories.filter(today.stories, category: category, tag: tag)`, line 120):

  ```swift
  160     .refreshable { await refresh() }
  161     .onAppear { appState.storyIDs = ranked.map(\.id) }
  162     .onChange(of: ranked.map(\.id), initial: true) { _, ids in
  163       appState.storyIDs = ids
  164     }
  ```

  DigestSection is built at line 148:
  `DigestSection(store: store, feed: feed, lang: lang, category: category, tag: tag)`.
- `apps/ios/AIDR/Today/DigestSection.swift` — the Today digest rows open a story via
  the opener and set NO list; they rely on TodayView's passive write today
  (so that write cannot just be deleted). Lines 128-149: `private struct DigestLink`
  has `@Environment(\.storyOpener) private var opener` (line 140) and the button
  action `case .story(let id): opener?.open(.story(id: id))` (line 146). It is built
  at lines 34-36 inside `DigestSection.body`.
- Writers that are already correct and must stay: `StoryRow.swift` lines 42 and 50
  (`if !neighbors.isEmpty { appState.storyIDs = neighbors }`; the NavigationLink branch uses
  `.simultaneousGesture(TapGesture().onEnded { ... })` — the pattern to copy),
  `TrendingStrip.swift` line 33, `BriefStoryPage.swift` line 75.
- `apps/ios/AIDR/Story/StoryScreen.swift` — do NOT edit (another lane edits it). Facts
  you rely on: `init(id:lang:list:)` reads the list once (line 32,
  `_ids = State(initialValue: Self.pages(list, opening: id))`); `pages` returns `[id]`
  when the list does not contain `id` (line 40); line 86
  `.onChange(of: appState.storyIDs) { _, list in adopt(list) }` with
  `adopt` (line 101) guarded by `ids == [id], focus == id`: it only fills in a screen that
  opened alone, right after the push. `ReadNext` (lines 403, 427) reads
  `appState.storyIDs` too. So the list must be set at tap time (or just after), and must not
  change afterwards. After this plan no screen writes passively, so it cannot change.
- Out of this plan: `CalendarTab.swift` lines 625 and 684 (calendar highlight cards and
  edition tiles) are also plain `NavigationLink(value: Route.story(...))` with no list; same
  bug class, left for a follow-up.
- Conventions: UI strings are inline `lang == .vi ? "..." : "..."` (none needed here).
  Tap-time write pattern is `StoryRow.swift:49-51`. Views read
  `@Environment(AppState.self) private var appState`.
- Tests: AIDRKitTests uses Swift Testing (`import Testing`, `@Test`); UI tests use
  XCTest in `apps/ios/AIDRUITests`. This change is view wiring with no pure logic to unit test.

## Commands you will need

There is no Mac or Swift toolchain on this machine; Swift is verified on CI only.

| Purpose           | Command                                                                         | Expected on success                             |
| ----------------- | ------------------------------------------------------------------------------- | ----------------------------------------------- |
| Local text checks | `rg -n "storyIDs" apps/ios/AIDR --glob '*.swift'`                               | matches the lists in Steps                      |
| Push for CI       | `git push -u origin feat/ios-story-list-context`                                | branch pushed                                   |
| CI status         | `gh run list --workflow ios.yml --branch feat/ios-story-list-context --limit 1` | latest run `completed success`                  |
| Full iOS check    | `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`            | exit 0 (waits for the run, downloads artifacts) |

## Scope

**In scope** (the only files you should modify):

- `apps/ios/AIDR/Archive/DayScreen.swift`
- `apps/ios/AIDR/Archive/WeekScreen.swift`
- `apps/ios/AIDR/Today/TodayView.swift`
- `apps/ios/AIDR/Today/DigestSection.swift`
- `apps/ios/AIDRUITests/ArchiveJourneyTests.swift` (one new test)
- `plans/ios-improve-2026-12/README.md` (status row)

**Out of scope** (do NOT touch):

- `StoryScreen.swift`, `StoryRow.swift`, `BriefPager.swift`, `BriefStoryPage.swift`, `BriefTab.swift`, `StoryActions.swift` — branch `feat/ios-read-like` (commit 32edcb16, unmerged) edits them. This plan must not need them.
- `AppState.swift`, `RouteDestination.swift`, `CalendarTab.swift` (see follow-up above).
- `AIDRApp.swift`, `SettingsScreen.swift`, `project.yml` (`feat/ios-clerk`), `apps/ios/AppStore/**`.

## Git workflow

- Branch: `feat/ios-story-list-context` from master (the `feat/ios-*` prefix triggers iOS CI).
- Conventional commits, e.g. `fix(ios): set the story list when a Day or Week row is tapped`, `test(ios): ...`. End each message with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push the branch for CI. Do NOT open a PR or merge; the operator lands it with `pnpm ship feat/ios-story-list-context`.

## Steps

### Step 1: Day rows set the list on tap; drop the Day passive write

In `DayScreen.swift`:

1. Delete the `.onChange(of: model.day?.stories.map(\.storyId) ?? [], initial: true) { ... }` block (lines 52-54) and the `@Environment(AppState.self) private var appState` line (11) of `DayScreen` (it becomes unused there).
2. Add to `DigestBulletRow`, `RankedRow` and `DayDigest`: a `let neighbors: [String]` property. `DayDigest(day:stories:lang:)` passes `neighbors: day.stories.map(\.storyId)` to each `DigestBulletRow`; `DayRanked` passes the same expression to each `RankedRow`. (Compute it once per body as `let ids = day.stories.map(\.storyId)`; `DayDigest` and `DayRanked` both already hold `day`, so no new parameter is needed on them.)
3. In `DigestBulletRow` and `RankedRow` add `@Environment(AppState.self) private var appState`, and right after the link's `.buttonStyle(.plain)` add:

   ```swift
   .simultaneousGesture(TapGesture().onEnded {
     if !neighbors.isEmpty { appState.storyIDs = neighbors }
   })
   ```

   (Same shape as `StoryRow.swift:49-51`. In `DigestBulletRow` it goes on the `NavigationLink` branch only, not the non-link `else` branch.)

**Verify**: `rg -n "storyIDs" apps/ios/AIDR/Archive/DayScreen.swift` → exactly 2 matches, both `appState.storyIDs = neighbors`; `rg -n "appState" apps/ios/AIDR/Archive/DayScreen.swift` → matches only inside `DigestBulletRow` and `RankedRow` (none in `DayScreen` itself).

### Step 2: Week cards set the list on tap; drop the Week passive write

In `WeekScreen.swift`:

1. Delete the `.onChange(of: stories.map(\.itemId), initial: true) { ... }` block (lines 50-52) and `@Environment(AppState.self) private var appState` (line 11) of `WeekScreen`.
2. Give `WeekStoryCard` a `let neighbors: [String]` (place it after `let style`, before `var blurbLines` so the memberwise call order stays valid) and `@Environment(AppState.self) private var appState`. Pass `neighbors: stories.map(\.itemId)` at both call sites (lines 167 and 170; `stories` is `WeekScreen.stories`, line 60 — compute once in `content` as `let ids = stories.map(\.itemId)` if the ViewBuilder allows, else inline).
3. After the link's `.buttonStyle(.plain)` (line 253) add the same `.simultaneousGesture(TapGesture().onEnded { ... })` as Step 1.

**Verify**: `rg -n "storyIDs" apps/ios/AIDR/Archive/WeekScreen.swift` → exactly 1 match (`appState.storyIDs = neighbors`); no `.onChange(of: stories` left.

### Step 3: Today digest rows set the list on tap

In `DigestSection.swift`: add `let storyIDs: [String]` to `DigestSection` (after `let tag: String?`, documented as "the ranked list below, in order: a digest story opens inside it") and `let neighbors: [String]` to `DigestLink`, passed as `neighbors: storyIDs` in the `DigestLink(...)` call (lines 34-36). In `DigestLink` add `@Environment(AppState.self) private var appState` and change line 146 to:

```swift
case .story(let id):
  if !neighbors.isEmpty { appState.storyIDs = neighbors }
  opener?.open(.story(id: id))
```
In `TodayView.swift` line 148 pass `storyIDs: ranked.map(\.id)` to `DigestSection` (same list the passive write used, so a digest story outside the ranked list still opens alone, as before).

**Verify**: `rg -n "DigestSection\(" apps/ios/AIDR` → one call site (TodayView) and it contains `storyIDs:`.

### Step 4: Remove Today's passive writes

In `TodayView.swift` delete lines 161-164 (the `.onAppear { appState.storyIDs = ranked.map(\.id) }` and the `.onChange(of: ranked.map(\.id), initial: true) { ... }` that only writes `appState.storyIDs`). Keep the `.onChange(of: today.stories.map(\.id), initial: true)` block that sets `marks`. If `appState` is then unused in the file's view that declares it (TodayView line 8 / the page view that holds it), remove that declaration; if still used elsewhere keep it. Today's other tap paths already set the list: `StoryRow` (ranked, search results via `RankedSection` lines 39 and 75), `TrendingStrip`, and now the digest.

**Verify**: `rg -n "storyIDs" apps/ios/AIDR --glob '*.swift'` → no match in `TodayView.swift`; matches only at: AppState.swift (declaration), RouteDestination.swift:12, StoryScreen.swift (3 reads, untouched), BriefStoryPage.swift, TrendingStrip.swift, StoryRow.swift (2), DayScreen.swift (2), WeekScreen.swift (1), DigestSection.swift (1). Also `git diff --stat` must not list any Story*/Brief* file.

### Step 5: UI regression test

In `ArchiveJourneyTests.swift` add, next to `testCalendarWeekSwipe`, `@MainActor func testDayStoryPagesAlongTheDay()`: `continueAfterFailure = false`; `launch(language: "en", locale: "en_US")`; `openTab(app, "Calendar")`; `waitForCalendar(app)`; tap a day cell and the day page exactly as `runJourney` does (lines ~96-117: `calendar-day-*` → `calendar-open-day` → `day-screen`); scroll until `day-story-1` exists (the `for _ in 0..<12 ... app.swipeUp()` loop at line 123), `Driver.tap` it, wait for `story-screen` and `story-headline`, then follow `StoryJourneyTests.testSwipePagesBetweenStories` (lines 41-55): record the headline label, `app.swipeLeft()`, expect the label to change while `story-screen` still exists. Reuse the file's private helpers; do not add new ones. Honest limit: this proves the tap path pages along the day's list; it cannot reproduce the Today-refresh race, which needs a background refresh in another tab.

**Verify**: `rg -n "testDayStoryPagesAlongTheDay" apps/ios/AIDRUITests` → 1 match.

### Step 6: Prove it on CI

Commit (one commit per step is fine), `git push -u origin feat/ios-story-list-context`, then `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`.

**Verify**: exit 0, and `gh run list --workflow ios.yml --branch feat/ios-story-list-context --limit 1` shows `completed` / `success`. If only the new UI test fails twice for flakiness (live content), remove that test, say so in the report, and re-run; do not weaken other tests.

## Test plan

- New: `ArchiveJourneyTests.testDayStoryPagesAlongTheDay` (Step 5). Pattern: `StoryJourneyTests.testSwipePagesBetweenStories`.
- Existing coverage that must stay green: `StoryJourneyTests` (Today -> story swipe, Read next), `TodayJourneyTests` (digest rows), `ArchiveJourneyTests.runJourney`, Brief journeys.
- Manual check for the reviewer (cannot be automated here): open a Day from Calendar, force a Today refresh in the other tab, return and open a ranked story; its swipe neighbours are that day's stories.

## Done criteria

- [ ] `rg -n "storyIDs" apps/ios/AIDR --glob '*.swift'` shows no write in `TodayView.swift` and no `.onChange`-driven write in `DayScreen.swift` / `WeekScreen.swift`; every write is inside a tap handler or button action
- [ ] `git diff --stat master..HEAD` lists only the in-scope files
- [ ] iOS CI run on `feat/ios-story-list-context` is green (`verify-aidr-ios drive --no-push` exit 0)
- [ ] `plans/ios-improve-2026-12/README.md` status row for 007 updated

## STOP conditions

Stop and report (do not improvise) if:

- The Current state excerpts do not match the live files (drift), or `git log origin/master --oneline -- apps/ios/AIDR/Archive apps/ios/AIDR/Today` shows new commits since d22d4cdd touching these rows.
- The change seems to need an edit to `StoryScreen.swift` or `StoryRow.swift` (the unmerged `feat/ios-read-like` lane owns them). Check with `git log origin/master --oneline -- apps/ios/AIDR/Story/StoryScreen.swift apps/ios/AIDR/Today/StoryRow.swift`; if that lane has landed, the line numbers above shifted, re-read before relying on them.
- `simultaneousGesture(TapGesture())` on a `NavigationLink` stops the push in CI (existing Archive/Story journeys fail twice after one fix attempt).
- Another place pushes `Route.story` from Today without setting a list (grep `Route.story\|\.story(id` in `apps/ios/AIDR/Today`) — then Step 4 would regress it.

## Maintenance notes

- Rule after this plan: the list is written only at tap time by the screen that owns it. Any new surface that opens a story must set `appState.storyIDs` in its tap handler. Known gap left: `CalendarTab.swift` lines 625 and 684 (highlight cards, edition tiles) still open stories with whatever list was last set; fix them the same way next.
- VoiceOver activation of a `NavigationLink` may not run the `TapGesture`; `StoryRow` has the same limit. A Button-with-path push would remove it, but the Calendar tab has no opener.
- Reviewer: check the Today digest tap still pages along the ranked list, and that no file under Story/ or Brief/ changed.

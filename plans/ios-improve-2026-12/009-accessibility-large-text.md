# Plan 009: Primary screens adapt to accessibility text sizes, announce state, and have 44 pt targets

Status (2027-01-02, feat/ios-large-text): PARTIAL. The code moved since 2026-12-03, so each step was checked again.
Done on the branch: step 1 (`StoryRow`, and `DigestRowView`), step 3 (`StoryActions` stacks, "Copied" is announced), step 5a (`CalendarTab` day cells), plus the cause of Today running off both sides of the screen: `MetaLine` was one row of text that refuses to shrink.
Already true in the code: step 3d (the More menu is 44 x 44 pt) and step 5b (`calendar-open-day` is 44 pt tall).
Gone: step 2 (`TrendingStrip`) and step 4 (`FilterChips`) no longer exist.
Open: step 6 (Feed) waits for feat/ios-speed, which rewrites those files. Step 7 (new UI tests) is dropped: UI changes get no new tests; `TodayJourneyTests` takes Today at AX5. No screenshot of the new layout has been looked at yet.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat d22d4cdd..HEAD -- apps/ios/AIDR/Today/StoryRow.swift apps/ios/AIDR/Today/TrendingStrip.swift apps/ios/AIDR/Today/FilterChips.swift apps/ios/AIDR/Story/StoryActions.swift apps/ios/AIDR/Brief/BriefStoryPage.swift apps/ios/AIDR/Archive/CalendarTab.swift apps/ios/AIDRUITests`
> The in-scope files are expected to show changes from the feat/ios-read-like lane
> (see "Depends on"); compare each "Current state" excerpt below with the live
> code. A difference outside the read-like additions described in step 1 and
> step 6 is a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED
- **Depends on**: the `feat/ios-read-like` branch (commit 32edcb16 at planning time) must be merged to master first. It edits `BriefStoryPage.swift`, `StoryRow.swift` and `StoryActions.swift`, and this plan edits the same files. Check: `git log origin/master --oneline -- apps/ios/AIDRKit/Sources/AIDRKit/ReadState.swift` prints a commit. If it prints nothing, STOP.
- **Category**: ux
- **Planned at**: commit `d22d4cdd`, 2026-12-03 (the working tree was at e9296911 when the excerpts were read; no in-scope file differs between the two)

## Why this matters

DESIGN.md promises that the app scales through the accessibility text sizes, switches layout at `accessibility1`, and has 44 pt targets. The code does none of the layout part: no view reads `isAccessibilitySize`, `RootView` lets "System" text size run up to `.accessibility5`, and the Feed tab (the default tab) can push "Read more" off the page. A reader on a large text size sees clipped calendar cells, a 64 pt thumbnail squeezing the headline, an action row that cannot fit, and a "Copied" confirmation that VoiceOver never announces. After this plan the primary screens (Today list, Trending strip, Feed story page, story actions, Calendar) stack or shed decoration at accessibility sizes, the copy confirmation is announced, and the small controls reach 44 x 44 pt.

## Current state

Verified at HEAD by `grep -rn "isAccessibilitySize\|accessibility1\|AccessibilityNotification" apps/ios/AIDR`: no matches (findings A11Y-01 and A11Y-03 confirmed). `CalendarTab.swift` day cells already carry `.isSelected` (line 327), so that part of the audit is already fixed; do not touch it.

**Design constraints** (apps/ios/DESIGN.md, section "6. Accessibility checklist"):

- line 19: "7. **Everything scales.** Text styles through accessibility sizes, VoiceOver labels on every icon-only control, 44 pt targets, ..."
- line 304: "Text uses styles or `.inter(...)` and `.headline(...)` tokens only; scales to accessibility sizes. Capture one screenshot at AX3 per screen ... The Settings size choices up to xxxLarge are fine; System must keep the full range."
- line 305: "Layout switches at `dynamicTypeSize >= .accessibility1` (stack instead of side by side; drop thumbnails) [A26]."
- line 307: "Targets at least 44 x 44 pt, including the Calendar chevrons."

**Text size plumbing**: `apps/ios/AIDR/App/ReaderPrefs+SwiftUI.swift:17-27` maps `.system` to `.xSmall ... .accessibility5` and fixed sizes to one size; `RootView.swift:66` applies it with `.dynamicTypeSize(prefs.textSize.dynamicTypeRange)`, so `@Environment(\.dynamicTypeSize)` in any child view returns the clamped value. SwiftUI's `DynamicTypeSize.isAccessibilitySize` is true from `.accessibility1` up, which is exactly the DESIGN.md threshold; use it, do not invent a constant.

**Excerpts to change** (file:line at HEAD):

`apps/ios/AIDR/Today/StoryRow.swift`

```swift
36:  private var showsThumb: Bool { thumbURL != nil }
...
79:      if showsThumb {
80:        StoryPicture(url: thumbURL, boxAspect: 1, glyph: glyph, maxPixel: 288, radius: 12)
81:          .frame(width: 64)
82:      }
```

`apps/ios/AIDR/Today/TrendingStrip.swift`

```swift
52:  private func card(_ story: TodayStory) -> some View {
54:    return HStack(alignment: .top, spacing: 10) {
55:      StoryPicture(url: ThumbURL.url(...), boxAspect: 1, glyph: ..., maxPixel: 144, radius: 9)
59:        .frame(width: 44)
60:      Text(story.title)
63:        .lineLimit(3)
67:    .padding(10)
68:    .frame(width: 264, alignment: .leading)
```

`apps/ios/AIDR/Story/StoryActions.swift` (body is one HStack; the more menu label is 32 pt wide)

```swift
21:  @State private var copied = false
25:    HStack(spacing: Spacing.lg) {
26:      Button(action: readSource) { ... .frame(minHeight: 44) ... }
38:      if copied {
39:        Label(lang == .vi ? "Đã chép" : "Copied", systemImage: "checkmark")
44:      Spacer(minLength: 0)
45:      if sourceCount > 0 { sourcesButton }
46:      shareButton
47:      moreMenu
48:    }
102:        UIPasteboard.general.string = StoryShare.copyText(item, lang: textLang)
103:        copied = true
124:      .frame(minWidth: 32, minHeight: 44)
```
(After read-like merges, a `StoryLikeButton(...)` line sits between the Spacer and `sourcesButton`.)

`apps/ios/AIDR/Today/FilterChips.swift:109-115`

```swift
        .padding(.horizontal, Spacing.md)
        .frame(minHeight: 30)
        .background(isOn ? Palette.primary : Palette.muted, in: Capsule())
        // 30pt pill, 40pt target.
        .padding(.vertical, 5)
        .contentShape(Rectangle())
```

`apps/ios/AIDR/Brief/BriefStoryPage.swift` (the page is a fixed-height paging page: `BriefPager.swift:75` gives every page `.containerRelativeFrame([.horizontal, .vertical])` inside a vertical paging ScrollView, so the page cannot itself scroll)

```swift
36:      if let url = story.imageURL {
37:        BriefImageCard(url: url).padding(.top, Spacing.lg)
38:      }
39:      Spacer(minLength: Spacing.lg)
40:      Text(attributed)
41:        .lineSpacing(4)
42:        .minimumScaleFactor(0.6)
43:        .frame(maxWidth: .infinity, alignment: .leading)
44:        .layoutPriority(1)
45:      if let id = story.row.itemId {
46:        Button { open(id) } label: { ... }   // read-like turns this into HStack { Button ...; Spacer; StoryLikeButton }
...
57:        .accessibilityIdentifier("brief-read-more")
```
`BriefImageCard` is `.accessibilityHidden(true)` (line 157), so dropping it loses nothing for VoiceOver.

`apps/ios/AIDR/Archive/CalendarTab.swift`

```swift
137: private let cellHeight: CGFloat = 52
389:   .font(.mono(9))                 // WeekCell week label
393:   .frame(height: cellHeight)      // WeekCell; also lines 413, 418
439:   Color.clear.frame(height: cellHeight)   // DayCell; also line 485 ".frame(height: cellHeight)"
745: NavigationLink(value: Route.day(date: summary.date)) {
746:   Text(lang == .vi ? "Mở" : "Open")
747:     .font(.inter(12, .semibold, relativeTo: .caption))
748:     .padding(.horizontal, 10)
749:     .padding(.vertical, 6)
750: }
751: .aidrGlassButton()
753: .accessibilityIdentifier("calendar-open-day")
```
`cellHeight` is used only inside `WeekCell` (lines 393, 413, 418) and `DayCell` (439, 485).

**Conventions**: UI strings are inline `lang == .vi ? "..." : "..."` pairs; English and Vietnamese never fall back to each other. Swift 6 strict concurrency, iOS 18 minimum (`AccessibilityNotification.Announcement` is iOS 17+, fine). Format: 2-space indent, match surrounding code.

## Commands you will need

There is no Mac or Swift toolchain on this machine; Swift is verified only by CI.

| Purpose          | Command                                                                               | Expected on success                      |
| ---------------- | ------------------------------------------------------------------------------------- | ---------------------------------------- |
| Local text check | `rg -n "isAccessibilitySize" apps/ios/AIDR`                                           | the matches each step names              |
| Push for CI      | `git push -u origin feat/ios-accessibility-large-text`                                | branch pushed, ios.yml starts            |
| Run status       | `gh run list --workflow ios.yml --branch feat/ios-accessibility-large-text --limit 1` | status `completed`, conclusion `success` |
| Wait + artifacts | `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`                  | exit 0 (green); screenshots downloaded   |

## Scope

**In scope** (the only files you should modify or create):

- `apps/ios/AIDR/Today/StoryRow.swift`, `apps/ios/AIDR/Today/TrendingStrip.swift`, `apps/ios/AIDR/Today/FilterChips.swift`
- `apps/ios/AIDR/Story/StoryActions.swift`
- `apps/ios/AIDR/Brief/BriefStoryPage.swift`
- `apps/ios/AIDR/Archive/CalendarTab.swift`
- `apps/ios/AIDRUITests/AccessibilityTextTests.swift` (create; XcodeGen globs it in, XCTest like every other file in that folder)
- `plans/ios-improve-2026-12/README.md` (status row only)

**Out of scope** (do NOT touch):

- `RootView.swift`, `ReaderPrefs+SwiftUI.swift`: the text-size range stays as is; "System must keep the full range" (DESIGN.md line 304).
- `BriefPager.swift`: no ScrollView inside a page (it would fight the vertical paging gesture).
- Calendar chevrons, week strip (`stripHeight = 64`, line 190) and the `.mono(9)` label font: not in the vetted findings; mention in the PR if the AX3 screenshot shows clipping.
- Any redesign, new strings other than the existing "Đã chép" / "Copied", `project.yml`, `AIDRApp.swift`, `SettingsScreen.swift`, `apps/ios/AppStore/**` (other unmerged lanes own those).

## Git workflow

- Branch: `feat/ios-accessibility-large-text` from current master (the `feat/ios-*` prefix triggers iOS CI).
- Commit per step, conventional commits, e.g. `fix(ios): stack story actions at accessibility text sizes`, `test(ios): large text journey`. End every message with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push the branch for CI. Do NOT open a PR or merge; the operator lands it with `pnpm ship <branch>`.

## Steps

### Step 1: Today rows drop the thumbnail at accessibility sizes (StoryRow.swift)

Add `@Environment(\.dynamicTypeSize) private var typeSize` next to the other `@Environment` properties (line ~24-26). Change the `if showsThumb {` at line 79 to `if showsThumb && !typeSize.isAccessibilitySize {`. Do not change `showsThumb` itself (line 36). Leave the rest of the file, including the read-like additions (`marks`, context menu), untouched.
**Verify**: `rg -n "isAccessibilitySize" apps/ios/AIDR/Today/StoryRow.swift` → exactly 1 match.

### Step 2: Trending card sheds its thumbnail and grows at accessibility sizes (TrendingStrip.swift)

Add the same `typeSize` environment property to `TrendingStrip`. In `card(_:)`: wrap the `StoryPicture(...).frame(width: 44)` in `if !typeSize.isAccessibilitySize { ... }`; change `.lineLimit(3)` to `.lineLimit(typeSize.isAccessibilitySize ? 6 : 3)`; change `.frame(width: 264, alignment: .leading)` to `.frame(width: typeSize.isAccessibilitySize ? 320 : 264, alignment: .leading)`.
**Verify**: `rg -n "isAccessibilitySize" apps/ios/AIDR/Today/TrendingStrip.swift` → 3 matches.

### Step 3: Story actions stack, and "Copied" is announced (StoryActions.swift)

a. Add `@Environment(\.dynamicTypeSize) private var typeSize` and `private var stacked: Bool { typeSize.isAccessibilitySize }`.
b. Replace the outer `HStack(spacing: Spacing.lg) { ... }` with a layout that is vertical when stacked, keeping the children and modifiers unchanged:

```swift
let layout = stacked
  ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xs))
  : AnyLayout(HStackLayout(spacing: Spacing.lg))
layout {
  ... same children ...
}
```
Make `Spacer(minLength: 0)` conditional: `if !stacked { Spacer(minLength: 0) }` (a Spacer in the vertical layout would add empty height). Keep the trailing modifiers (`.font`, `.animation`, `.task`, `.sensoryFeedback`, `.sheet`) on the layout result.
c. Announce the copy. In the "Copy AI;DR" button action (line ~102-103), after `copied = true` add:

```swift
AccessibilityNotification.Announcement(lang == .vi ? "Đã chép" : "Copied").post()
```
d. More-menu target: change `.frame(minWidth: 32, minHeight: 44)` (line 124) to `.frame(minWidth: 44, minHeight: 44)`.
**Verify**: `rg -n "AccessibilityNotification|minWidth: 44|AnyLayout" apps/ios/AIDR/Story/StoryActions.swift` → 3+ matches, and `rg -n "minWidth: 32" apps/ios/AIDR` → no matches.

### Step 4: Filter chip target is 44 pt (FilterChips.swift)

Replace the comment and padding at lines 113-114 with:

```swift
// 30pt pill, 44pt target.
.padding(.vertical, 7)
```
The pill (`minHeight: 30` plus `Capsule` background) stays 30 pt, so the look does not change; only the tappable frame grows.
**Verify**: `rg -n "44pt target|padding\(.vertical, 7\)" apps/ios/AIDR/Today/FilterChips.swift` → 2 matches.

### Step 5: Calendar cells scale; "Open" button reaches 44 pt (CalendarTab.swift)

a. Delete the global `private let cellHeight: CGFloat = 52` (line 137; keep `cellRadius`). In both `WeekCell` and `DayCell` add `@ScaledMetric(relativeTo: .callout) private var cellHeight: CGFloat = 52` as the first stored property after the `let`s/`@Binding`. All five uses (393, 413, 418, 439, 485) then resolve to the scaled value, so rows stay the same height as each other.
b. In `AgendaRow` (line 745-750) make the label the target: remove `.padding(.vertical, 6)` and add `.frame(minHeight: 44)` after `.padding(.horizontal, 10)`.
**Verify**: `rg -n "ScaledMetric" apps/ios/AIDR/Archive/CalendarTab.swift` → 2 matches; `rg -n "^private let cellHeight" apps/ios/AIDR/Archive/CalendarTab.swift` → no match.

### Step 6: Feed story page keeps "Read more" on screen (BriefStoryPage.swift)

a. Add `@Environment(\.dynamicTypeSize) private var typeSize`.
b. Show the image only at normal sizes: `if let url = story.imageURL, !typeSize.isAccessibilitySize {`.
c. Give the action block priority over the headline so the headline shrinks (it already has `.minimumScaleFactor(0.6)`) rather than the button being pushed off: put `.layoutPriority(2)` on the outermost view of the `if let id = story.row.itemId { ... }` block (the `Button` before read-like, the `HStack(spacing: Spacing.md)` after it). Leave `.layoutPriority(1)` on the headline.
**Verify**: `rg -n "isAccessibilitySize|layoutPriority\(2\)" apps/ios/AIDR/Brief/BriefStoryPage.swift` → 2 matches.

### Step 7: Add the large-text UI journey, then run CI

Create `apps/ios/AIDRUITests/AccessibilityTextTests.swift`: `final class AccessibilityTextTests: XCTestCase` with `override func setUp() { continueAfterFailure = false }`. Launch helper (the system text size is set by the standard launch argument; reader prefs stay default so the range is "System" and AX3 applies):

```swift
@MainActor
private func launch(tab: String) -> XCUIApplication {
  let app = XCUIApplication()
  app.launchArguments = [
    "-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-aidr.ui.tab", tab,
    "-aidr.prefs", Driver.defaultPrefs,
    "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL",  // AX3
  ]
  app.launch()
  return app
}
```
Three tests, each calling `attachShot(app, "<name>")` (from AppDriver.swift) at AX3, with ids from the code above (use `Driver.element(app, id)`, `Driver.reveal`, `Driver.onScreen`, `Driver.waitForDigest`):

1. `testTodayAndStoryAtAccessibilityText`: launch tab `today`; `Driver.waitForDigest(app)` must be true; assert `chip-all` `.frame.height >= 44` (step 4); `attachShot "a11y-today-ax3"`; tap `digest-row-1`, wait for `story-screen` (15 s); `Driver.reveal` `story-share-menu`; assert its frame width and height are >= 44 (step 3d); assert `story-share`.frame.minY > `story-read-source`.frame.minY (the actions are stacked, which also proves AX3 took effect); `attachShot "a11y-story-ax3"`.
2. `testFeedStoryAtAccessibilityText`: launch tab `feed`; wait for `brief-cover` (45 s); swipe up (`app.swipeUp()`, 0.8 s sleep, up to 16 times) until an element whose identifier begins with `brief-progress-story-` exists (use `NSPredicate(format: "identifier BEGINSWITH %@", ...)`; after read-like, read stories can be hidden, so do not assume story-1); assert `Driver.onScreen(app, "brief-read-more") != nil` with message "Read more is pushed off the page"; `attachShot "a11y-feed-story-ax3"`.
3. `testCalendarAtAccessibilityText`: launch tab `calendar`; wait for `calendar-grid` (30 s) and at least one identifier starting `calendar-day-` (60 s poll, as `ArchiveJourneyTests.waitForCalendar` does); `attachShot "a11y-calendar-ax3"`; tap the first `calendar-day-` element; wait for `calendar-open-day` (10 s); `Driver.reveal` it; assert frame height >= 44 and width >= 44; `attachShot "a11y-calendar-open-ax3"`.
   On a wait failure call `failWithScreen(app, name, message)`. Commit, push, and run the CI verification below.
   **Verify**: `git push -u origin feat/ios-accessibility-large-text`, then `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push` → exit 0. Open the downloaded screenshots `a11y-today-ax3`, `a11y-story-ax3`, `a11y-feed-story-ax3`, `a11y-calendar-ax3`, `a11y-calendar-open-ax3`: text must visibly be at accessibility size, rows without thumbnails, actions stacked, "Read more" visible. Save the artifact paths in your report.

## Test plan

- New: `AccessibilityTextTests` (3 tests above), modeled on `BriefJourneyTests.testCoverAndDayAtLargeText` (XCTest, launch-args driven, `attachShot`). They encode the intent: at AX3 the stacked layout is used, the Feed page keeps its primary action reachable, and the small controls meet 44 pt.
- Not machine-testable: that VoiceOver speaks "Copied" (step 3c). It is checked by `rg` only; say so in the report.
- Existing UI journeys run unchanged in the same CI run (chips, Today rows, story actions, calendar); they must stay green.
- Verification: CI run for the branch is green, including the 3 new tests (check the UI step log: `gh run view --log | rg AccessibilityTextTests`).

## Done criteria

All must hold:

- [ ] `rg -n "isAccessibilitySize" apps/ios/AIDR` matches StoryRow (1), TrendingStrip (3), StoryActions (the `stacked` property), BriefStoryPage (2: the property use and the image condition)
- [ ] `rg -n "AccessibilityNotification.Announcement" apps/ios/AIDR` → 1 match in StoryActions.swift
- [ ] `rg -n "minWidth: 32" apps/ios/AIDR` → no matches; `rg -n "^private let cellHeight" apps/ios/AIDR` → no matches
- [ ] CI run of `ios.yml` on the branch concludes `success`, with the three new tests passing and AX3 screenshots downloaded
- [ ] `git status` shows only the in-scope files
- [ ] `plans/ios-improve-2026-12/README.md` status row updated

## STOP conditions

Stop and report (do not improvise) if:

- `feat/ios-read-like` is not on master yet (see Depends on), or an excerpt differs from live code beyond the read-like additions.
- The AX3 screenshots show the system text size was not applied (normal-size text). The launch argument `-UIPreferredContentSizeCategoryName` is the only mechanism planned; do not add an app-side hook without asking.
- The "Open" button, after step 5b, renders taller than about 60 pt or breaks the agenda row in the screenshot (the glass style adds its own padding). Report the screenshot; do not tune further.
- A step's verification fails twice, or a fix needs a file outside the in-scope list (for example `BriefPager.swift`).
- Sibling lanes (`feat/ios-clerk`, `feat/ios-appstore*`) do not touch these files; if `git log origin/master --oneline -- <file>` shows unexpected new commits to an in-scope file, re-read it before editing.

## Maintenance notes

- New screens should read `@Environment(\.dynamicTypeSize)` and switch at `isAccessibilitySize`, the DESIGN.md line 305 rule; prefer `@ScaledMetric` to fixed point heights.
- Reviewer: scrutinize the chip row height at normal size (step 4 grows the frame by 4 pt each side but not the pill) and the AX3 Calendar screenshot; the 7-column month grid is still tight at AX5, and `stripHeight` (line 190) and `.mono(9)` are deferred.
- Deferred: Calendar chevron targets (DESIGN.md line 307 names them; not in the vetted findings), and a Feed page that scrolls internally at AX5, which needs a paging-gesture design decision.

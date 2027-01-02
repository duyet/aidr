# Plan 001: Local notifications keep their schedule, follow the device clock, stay quiet in the foreground, and always open their story

Status (2027-01-02, a69ba221): DONE on branch feat/ios-notify. A, B, C and E were still real and are fixed with a unit test each. Most of D was already gone: since 658dd31b a tap closes Settings or the open sheet, and the story is pushed on Today. What was left is fixed here: with two sheets stacked, only the top one closed. Differences from the steps below: a replacement that has started ignores cancellation, so old and new days never mix; the foreground rule is `NotifyScheduler.foregroundOptions`; the two-minute rule is `RefreshThrottle` in AIDRKit, and a refresh in flight stops counting after two minutes; no new UI test.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md`.
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- apps/ios/AIDRKit/Sources/AIDRKit/NotifyScheduler.swift apps/ios/AIDRKit/Sources/AIDRKit/NotifyContent.swift apps/ios/AIDR/Notifications apps/ios/AIDRKitTests/NotifyTests.swift apps/ios/AIDRUITests/NotifyJourneyTests.swift apps/ios/AIDR/Settings/SettingsSupport.swift`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW
- **Depends on**: none. Plans `plans/ios-improve-2026-12/005-apns-ios-registration.md` and `012-push-edition-weekly.md` build on it.
- **Category**: bug
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Why this matters

The app's notifications are local: `NotifyScheduler` keeps four pending daily
requests and posts immediate banners after each refresh. Five defects make them
less reliable than they look. A background task that expires mid-reschedule
leaves fewer than four daily nudges. The shared scheduler freezes the time zone
at launch, so a traveller gets "07:00" at the old zone's 07:00. The app rings a
banner for the edition the reader is already looking at, against the design
spec. A tap on a notification is dropped when any other sheet or full-screen
cover is open. And a failed foreground refresh blocks the next one for two
minutes. Push notifications (plans 004/005) reuse every one of these paths, so
they must be right first.

## Current state

Files:

- `apps/ios/AIDRKit/Sources/AIDRKit/NotifyScheduler.swift` — schedules the four daily requests (`dailyIDs`) and the immediate banners.
- `apps/ios/AIDR/Notifications/NotifyDelegate.swift` — `UNUserNotificationCenterDelegate`: foreground presentation and tap handling.
- `apps/ios/AIDR/Notifications/RootHost.swift` — presents the tapped story as a root sheet.
- `apps/ios/AIDR/Notifications/BackgroundRefresh.swift` — foreground refresh throttle and BG task scheduling.
- `apps/ios/AIDRKitTests/NotifyTests.swift` — Swift Testing suite with a `FakeCenter` that models "adding an id replaces it".

**Defect A — remove before add.** `NotifyScheduler.swift:249-266`:

```swift
    // Nothing below may be replaced by a later caller before it is checked:
    // an image download is the long part, and it is over.
    guard token == generation, !Task.isCancelled, !requireEnabled || (NotifyPrefs.enabled(defaults) && NotifyPrefs.daily(defaults))
    else { return [] }
    center.removePending(Self.dailyIDs)
    var added: [UNNotificationRequest] = []
    for request in requests {
      guard token == generation, !Task.isCancelled else { break }
      do {
        try await center.add(request)
```

`UNUserNotificationCenter.add` replaces a pending request with the same
identifier, and the identifiers are fixed (`dailyIDs`, line 81). The up-front
`removePending` means a cancellation between adds (the `break`) leaves 0–3
requests instead of 4.

> Changed since this plan was written (`feat/ios-r1-perf`, R1-PERF-5): `perform`
> now builds the four contents first and, on the `rescheduleIfEnabled` path,
> returns with no download and no replace when they match
> `NotifyScheduler.dailySignatureKey` in `defaults` (fire times, text, pictures,
> time zone). The signature is cleared before `removePending`, written only
> after all four adds succeed with the token still current, and cleared by
> `cancelDaily`. Keep those three rules when you drop the up-front
> `removePending`. Defect B's fix changes the time zone in the signature, so
> the next refresh reschedules on its own. Compare against HEAD, not the
> excerpt above.

**Defect B — frozen time zone.** `NotifyScheduler.swift:98-110` takes
`calendar: Calendar = .current` once for `NotifyScheduler.shared`.
`Calendar.current` is a snapshot. Lines 241-244 then pin each trigger to it:

```swift
      var parts = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: fire)
      parts.calendar = calendar
      parts.timeZone = calendar.timeZone
      let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
```

**Defect C — banner in the foreground.** `NotifyDelegate.swift:7-12` shows every
notification as a banner with sound while the app is open:

```swift
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping @Sendable (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .list, .sound])
  }
```

The foreground refresh (`RefreshJob.run`, called from `RootHost` on launch and
on return) posts edition, trending and weekly banners immediately
(`NotifyScheduler.noteEditionReady/noteTrending/noteWeekly`). The design spec,
`apps/ios/DESIGN.md:275` (section "Notifications"), says: "Foreground delivery is
silent (the app already shows it) [H6]." The Debug-only "Send a test now" button
(`NotifyScheduler.testID = "aidr.test"`) must still show a banner, or the
tester sees nothing.

**Defect D — tap dropped under another presentation.** `RootHost.swift:19-30`:

```swift
      .sheet(item: storyTarget) { target in
        StorySheet(id: target.id, lang: lang)
        ...
      }
      // A tap while Settings is open: Settings goes first, the story follows
      // (two sheets cannot be presented at once and the second would be dropped).
      .onChange(of: inbox.storyID, initial: true) { _, id in
        if id != nil { app.showSettings = false }
      }
```

Only Settings is closed. These also present over the window and are not closed:
`StoryScreen.swift:276-286` (Safari `fullScreenCover`, share composer sheet,
sources sheet, gallery `fullScreenCover`), `StorySourcesSheet.swift:52`,
`StoryActions.swift:57` and `ContributeSheet.swift:111,192`. The code's own
comment says a second sheet is dropped; `inbox.storyID` then stays set and
nothing retries.

**Defect E — stamp before success.** `BackgroundRefresh.swift:20-28`:

```swift
  static func foreground() async {
    let defaults = UserDefaults.standard
    let now = Date().timeIntervalSince1970
    guard now - defaults.double(forKey: SettingsKey.lastRefresh) > foregroundInterval else { return }
    defaults.set(now, forKey: SettingsKey.lastRefresh)
    await RefreshJob.run()
  }
```

`RefreshJob.run` returns `false` on failure (`RefreshJob.swift:57-86`). The early
stamp also dedupes the two launch callers in `RootHost.swift:31-35` (`.task`
and `onChange(of: scenePhase)` both fire at launch), so the fix must keep a
dedupe.

Conventions: Swift 6 strict concurrency, `@MainActor` on UI-facing types;
tests use Swift Testing (`import Testing`, `@Test`, `#expect`, `#require`),
see `NotifyTests.swift:1-110` for `FakeCenter`, `Gate`, `NotifyTests.calendar`
(Asia/Ho_Chi_Minh) and `scheduler(_:now:defaults:fetch:)`. Comments are full
sentences that say why. UI tests are XCTest and launch through
`-aidr.ui.*` arguments (`AIDRUITests/AppDriver.swift:9-25`).

## Commands you will need

There is no Mac or Swift toolchain on the dev machine. CI builds and tests.

| Purpose     | Command                                                                         | Expected on success                                   |
| ----------- | ------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Push for CI | `git push -u origin feat/ios-notify-reliability`                                | branch pushed                                         |
| Wait for CI | `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`            | exit 0; unit + UI steps green                         |
| CI status   | `gh run list --workflow ios.yml --branch feat/ios-notify-reliability --limit 1` | `completed success`                                   |
| Text check  | `rg -n "removePending\(Self.dailyIDs\)" apps/ios/AIDRKit/Sources`               | only inside `cancelDaily` and the post-cancel cleanup |

## Scope

**In scope**:

- `apps/ios/AIDRKit/Sources/AIDRKit/NotifyScheduler.swift`
- `apps/ios/AIDRKit/Sources/AIDRKit/NotifyContent.swift` (one new pure function)
- `apps/ios/AIDR/Notifications/NotifyDelegate.swift`
- `apps/ios/AIDR/Notifications/RootHost.swift`
- `apps/ios/AIDR/Notifications/BackgroundRefresh.swift`
- `apps/ios/AIDR/Settings/SettingsSupport.swift` (one `#if DEBUG` hook)
- `apps/ios/AIDRKitTests/NotifyTests.swift`
- `apps/ios/AIDRUITests/NotifyJourneyTests.swift` (create)

**Out of scope**:

- `RefreshJob.swift` cancellation of in-flight fetches during a BG expiry (a
  separate, riskier change: the fetch is shared by other callers).
- Notification copy, kinds, Settings UI, `NotifyMemory`. Plan 005 changes
  Settings for push; do not pre-empt it.
- `AIDRApp.swift` (feat/ios-clerk edits it).

## Git workflow

- Branch `feat/ios-notify-reliability` from master (the `feat/ios-*` prefix runs iOS CI).
- One commit per step, e.g. `fix(ios): keep the daily notifications when a reschedule is cut short`. End each message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push the branch. Do not open a PR or merge: the operator lands it with `pnpm ship feat/ios-notify-reliability`.

## Steps

### Step 1: Replace in place instead of remove-then-add (Defect A)

In `NotifyScheduler.perform`, delete the line `center.removePending(Self.dailyIDs)`
before the add loop. Same-id adds replace. After the loop, remove only ids the
new run did not produce (fireDates can, in theory, return fewer than four):

```swift
    let produced = Set(requests.map(\.identifier))
    let leftovers = Self.dailyIDs.filter { !produced.contains($0) }
    if !leftovers.isEmpty { center.removePending(leftovers) }
```

Keep the existing `if token <= cancelledGeneration { center.removePending(Self.dailyIDs) }`
line and `cancelDaily()` unchanged. Update the doc comment above `scheduleDaily`
to say requests are replaced by identifier.

Add a test in `NotifyTests.swift`: a center whose `add` waits on a `Gate` for the
second request; start `scheduleDaily` in a `Task` after a first full run has
filled four requests; cancel the task while it waits; open the gate. Expect
`center.pending.count == 4` (the old requests for ids not yet replaced are still
there). Implement the waiting center as a small subclass-free fake in the test
file (copy `FakeCenter` and add an optional `beforeAdd: (@MainActor (String) async -> Void)?`
hook) rather than changing `FakeCenter`'s existing behaviour.

**Verify**: `rg -n "removePending\(Self.dailyIDs\)" apps/ios/AIDRKit/Sources/AIDRKit/NotifyScheduler.swift` → two hits: `cancelDaily` and the `cancelledGeneration` line. Then push and CI unit step green with the new test.

### Step 2: Follow the device's current time zone (Defect B)

Change the default `calendar: Calendar = .current` to `calendar: Calendar = .autoupdatingCurrent`
in `NotifyScheduler.init`. In `perform`, stop pinning the trigger's zone: remove
`parts.timeZone = calendar.timeZone` and `parts.calendar = calendar`, so the
trigger is a floating local time ("07:00 wherever the phone is").

Before editing, run `rg -n "timeZone|dateComponents" apps/ios/AIDRKitTests/NotifyTests.swift`.
`NotifyTests.swift:112-114` returns `trigger.dateComponents` for assertions. If any
test asserts `.timeZone` or `.calendar` on those components, update it to assert
`year/month/day/hour/minute` only and add one new test that
`components.timeZone == nil`.

**Verify**: `rg -n "parts.timeZone" apps/ios/AIDRKit/Sources` → no match. CI unit step green.

### Step 3: Quiet foreground presentation (Defect C)

Add a pure function to `NotifyContent` (AIDRKit, so it is unit-testable):

```swift
  /// How a notification shows while the app is open. The app already shows
  /// what its own banners say, so they go to Notification Center silently
  /// (DESIGN.md, Notifications: "Foreground delivery is silent"). The Debug
  /// test request still banners, or the tester would see nothing.
  public static func foregroundOptions(identifier: String) -> UNNotificationPresentationOptions {
    identifier == NotifyScheduler.testID ? [.banner, .list, .sound] : [.list]
  }
```

(`NotifyContent.swift` must `import UserNotifications` for the type.) In
`NotifyDelegate.willPresent`, call
`completionHandler(NotifyContent.foregroundOptions(identifier: notification.request.identifier))`.
Tests: `foregroundOptions(identifier: "aidr.test")` contains `.banner`;
`"aidr.daily"`, `"aidr.notify.trending.x"`, `"aidr.notify.edition.2026-11-28"` give `[.list]`.

**Verify**: CI unit step green with the new tests.

### Step 4: Close whatever is presented before opening the tapped story (Defect D)

In `RootHost`, stop deriving the sheet straight from `inbox.storyID`. Add
`@State private var shownStory: String?` and drive `.sheet(item:)` from it. On
`onChange(of: inbox.storyID, initial: true)`: when the id is non-nil, set
`app.showSettings = false`, dismiss every presented UIKit controller over the key
window's root, then set `shownStory`; clearing `shownStory` (sheet closed) also
sets `inbox.storyID = nil`. A helper in `RootHost.swift`:

```swift
  /// Sheets and full-screen covers opened deeper in the tree (Safari, sources,
  /// gallery, share, Contribute) would make the story sheet fail to present.
  @MainActor
  private static func dismissPresented() async {
    let root = UIApplication.shared.connectedScenes
      .compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first
    guard let root, root.presentedViewController != nil else { return }
    await withCheckedContinuation { continuation in
      root.dismiss(animated: false) { continuation.resume() }
    }
  }
```

Add a Debug-only launch hook so a UI test can simulate a tap. In
`SettingsSupport.swift` (`enum SettingsHooks`), inside `#if DEBUG`:
`static var notifyStoryAfterLaunch: (id: String, delay: Double)?` read from
`-aidr.ui.notifyStory <id>` and `-aidr.ui.notifyDelay <seconds>` (UserDefaults
argument domain, like `aidr.ui.settings` at line 15). In `RootHost`'s `.task`,
`#if DEBUG`, if set, sleep for the delay and call `NotifyInbox.shared.open(id)`.

Create `apps/ios/AIDRUITests/NotifyJourneyTests.swift` (XCTest, model it on
`InteractionTests.swift` and `Driver` in `AppDriver.swift`): launch with
`Driver.app()` plus `-aidr.ui.notifyStory <id of the first Today row>` is not
known in advance, so instead pass any id from the bundled fixture
(`apps/ios/AIDR/Resources/Fixtures/appstore.json`, launched with `-AIDR_FIXTURE appstore`)
and a delay of 12 s. Before the delay ends, open Settings
(`-aidr.ui.settings YES` opens it at launch) and, in a second test, open a story
and its Sources sheet. Expect a "Close" button of the story sheet
(`StorySheet` toolbar) to appear within 20 s in both tests.

**Verify**: CI UI step green including `NotifyJourneyTests` (2 tests).

### Step 5: Stamp the foreground refresh only when it succeeded (Defect E)

In `BackgroundRefresh`:

```swift
  /// Set while a foreground refresh runs, so the launch `.task` and the
  /// first `.active` phase do not both run one.
  @MainActor private static var inFlight = false

  @MainActor
  static func foreground() async {
    let defaults = UserDefaults.standard
    guard !inFlight, Date().timeIntervalSince1970 - defaults.double(forKey: SettingsKey.lastRefresh) > foregroundInterval
    else { return }
    inFlight = true
    defer { inFlight = false }
    if await RefreshJob.run() { defaults.set(Date().timeIntervalSince1970, forKey: SettingsKey.lastRefresh) }
  }
```

**Verify**: `rg -n "inFlight" apps/ios/AIDR/Notifications/BackgroundRefresh.swift` → 4+ hits; CI green.

## Test plan

- `NotifyTests.swift`: (1) a cancelled reschedule keeps four pending requests; (2) daily trigger components carry no time zone; (3) `foregroundOptions` for the test id and three app ids.
- `NotifyJourneyTests.swift` (new UI test): a simulated tap opens the story over Settings, and over the Sources sheet.
- All existing `NotifyTests` / `NotifyKindsTests` stay green (they pin the HCM calendar explicitly, so step 2 must not change their expectations beyond the time-zone field).

## Done criteria

- [ ] CI run for `feat/ios-notify-reliability` is `completed success` (unit and UI steps).
- [ ] `rg -n "parts.timeZone" apps/ios/AIDRKit/Sources` returns nothing.
- [ ] `rg -n "completionHandler\(\[.banner" apps/ios/AIDR` returns nothing.
- [ ] `git diff --name-only master...HEAD` lists only in-scope files.
- [ ] README status row updated.

## STOP conditions

- The excerpts above do not match HEAD (another lane changed the notification code).
- Step 4's UI test cannot open the story over the Sources sheet after the
  dismiss helper is in place (SwiftUI does not reset its binding on a UIKit
  dismiss on this iOS version). Report with the CI screenshot; do not try
  further workarounds.
- `-AIDR_FIXTURE appstore` does not serve `/api/story/<id>` for the fixture id
  (check `AppStoreFixture.swift`); then use the live app and the first row's id
  read from the screen, and say so in the report.
- Any change seems to need `AIDRApp.swift` or `RefreshJob.swift`.

## Maintenance notes

- Plan 005 adds remote pushes. Their foreground presentation goes through the
  same `foregroundOptions`; a push identifier is never `aidr.test`, so pushes
  are silent in the foreground too. Keep it that way.
- If Time Sensitive or a badge is ever proposed, DESIGN.md §1.5 ("Calm by
  default") and §Notifications ("never Time Sensitive") say no.
- Deferred: honour BG task expiry inside `ContentClient`'s shared flight
  (`ContentClient.swift` `Flights`), so a 30 s background budget is never
  exceeded on a bad network. Cancelling a shared flight for one caller must not
  cancel it for the others.

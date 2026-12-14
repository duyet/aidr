# Plan 002: Release builds carry no test hooks and are smoke-tested on CI

Status (2026-12-14, ecb98a80): DONE. `release-smoke` job at `ios.yml:522`; Release binary checks at `ios.yml:360-380`; `DebugHooks.swift`.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report, do not improvise. When done, update the status row for this plan in
> `plans/ios-improve-2026-12/README.md` (if that file does not exist yet, skip it and say so in
> your report), unless a reviewer dispatched you and told you they maintain the index.
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- apps/ios/AIDR apps/ios/AIDRKit apps/ios/AIDRUITests apps/ios/project.yml .github/workflows/ios.yml`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition. (HEAD may be ahead of d22d4cdd: iOS
> lanes merge into master. Only a change in the quoted lines matters.)

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW
- **Depends on**: none
- **Category**: dx
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Why this matters

The App Store Release binary runs screenshot-fixture and UI-test launch hooks
that only the Debug test jobs need (Apple guideline 2.5.19, no hidden features;
checklist row 3.10 is open because of this). CI also never launches the app in
the Release configuration: unit tests, the UI journey and the screenshot job all
build Debug, and the Release step only archives and checks that the binary file
exists. A wrong or missing `#if DEBUG` would ship unseen. After this plan the hooks
are compiled out of Release, and a new CI job builds Release for the simulator,
launches it, and proves the hooks are gone.

## Current state

iOS app in `apps/ios`: SwiftUI, iOS 18 minimum, Swift 6 strict concurrency, XcodeGen
(`apps/ios/project.yml`, no committed .xcodeproj; new files under a source folder are
globbed in). Local package `apps/ios/AIDRKit` (logic; unit tests in
`apps/ios/AIDRKitTests`, Swift Testing: `import Testing` in AppStoreFixtureTests.swift).
UI tests in `apps/ios/AIDRUITests` use **XCTest** (`import XCTest`, `final class … : XCTestCase`);
model the new test on `AIDRUITests/SettingsJourneyTests.swift`. There is no Mac or Swift
toolchain on this machine: every Swift change is verified on CI (see Commands).

### Every hook found (grep for aidr.ui, AIDR_, SettingsHooks, AppStoreFixture over AIDR/ and AIDRKit/Sources)

All are used only by UI tests or the screenshot job. `ios.yml` test steps and
`ios-screenshots.yml` run `xcodebuild build-for-testing` / `test-without-building` with no
`-configuration`, so they use the scheme's test config, which is Debug
(project.yml line 94 `config: Debug`). **The screenshot run keeps every hook when the
hooks are guarded by `#if DEBUG`.** Decision for every hook below: Debug only.

| Hook                                                                                          | Where                                                                                                        | Used by                                                                       |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `-AIDR_FIXTURE appstore` (AppStoreFixture type, URLProtocol, isRequested/base/cacheDirectory) | AIDRKit/Sources/AIDRKit/AppStoreFixture.swift, AIDRApp.swift:14, RefreshJob.swift:24, ContentClient.swift:41 | AppStoreScreenshotTests, AppStoreFixtureTests                                 |
| `AIDR_API_BASE` env                                                                           | RefreshJob.swift:25, ContentClient.swift:42                                                                  | TodayJourneyTests, StoryJourneyTests, BriefJourneyTests, Driver.app(offline:) |
| `-aidr.ui.prefs`, `-aidr.ui.shareReset`, `-aidr.ui.settings`                                  | AIDR/Settings/SettingsSupport.swift (SettingsHooks), AIDRApp.swift:17-18, RootView.swift:70                  | Settings, Story, Screenshot tests                                             |
| `-aidr.ui.tab`                                                                                | AIDR/App/RootView.swift:26-30                                                                                | most UI tests                                                                 |
| `AIDR_BRIEF_NO_IMAGES`, `AIDR_BRIEF_VIDEO_DATE` env                                           | AIDR/Brief/BriefStore.swift:48, 71                                                                           | BriefJourneyTests                                                             |
| `AIDR_SHARE_CARD_DUMP` env                                                                    | AIDR/Share/ShareComposer.swift:300                                                                           | StoryJourneyTests                                                             |

Not hooks, leave alone: `-aidr.prefs` and `-aidr.notify.enabled` are real UserDefaults keys
(`SettingsKey.notifyEnabled`, AIDRKit/Sources/AIDRKit/SettingsKeys.swift:6). "Send a test now"
is already `#if DEBUG` (SettingsScreen.swift:144-157, id `settings-test-button`).

### Excerpts at d22d4cdd

`apps/ios/AIDR/App/AIDRApp.swift`:

```swift
13:    // `-AIDR_FIXTURE appstore`: the App Store screenshots read the bundled fixture, never the network.
14:    AppStoreFixture.installIfRequested()
15:    // Set before launch finishes so a tap that cold-starts the app is delivered.
16:    UNUserNotificationCenter.current().delegate = notifyDelegate
17:    SettingsHooks.applyPrefs()
18:    SettingsHooks.resetShareMemory()
```
`apps/ios/AIDRKit/Sources/AIDRKit/RefreshJob.swift`:

```swift
21:  /// AIDR_API_BASE points the app at another origin, as TodayStore does. The
22:  /// App Store fixture answers on an origin that never resolves.
23:  public static func defaultClient() -> APIClient {
24:    if AppStoreFixture.isRequested { return APIClient(base: AppStoreFixture.base) }
25:    if let raw = ProcessInfo.processInfo.environment["AIDR_API_BASE"], let base = URL(string: raw) {
26:      return APIClient(base: base)
27:    }
28:    return APIClient()
29:  }
```
`apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift`:

```swift
39:  public static let live = ContentClient(
40:    api: RefreshJob.defaultClient(),
41:    cache: AppStoreFixture.isRequested ? ContentCache(directory: AppStoreFixture.cacheDirectory) : ContentCache(),
42:    alwaysRevalidate: ProcessInfo.processInfo.environment["AIDR_API_BASE"] != nil)
```
`apps/ios/AIDR/Settings/SettingsSupport.swift` (enum SettingsHooks, lines 9-29):

```swift
9:  enum SettingsHooks {
11:    static func resetShareMemory() {
12:      if UserDefaults.standard.bool(forKey: "aidr.ui.shareReset") { ShareCardMemory.live.reset() }
15:    static var showSettings: Bool { UserDefaults.standard.bool(forKey: "aidr.ui.settings") }
18:    static func applyPrefs() {   // reads "-aidr.ui.prefs" from ProcessInfo.arguments, sets ReaderPrefsStore.shared.prefs
```
(The file also holds `extension Lang { func pick }`, `SettingsHeader`, `SettingsFootnote`: keep them outside any `#if`.)

`apps/ios/AIDR/App/RootView.swift` lines 28-30:
`static var atLaunch: AppTab { UserDefaults.standard.string(forKey: "aidr.ui.tab").flatMap(AppTab.init(rawValue:)) ?? .feed }` (split over lines), and line 70:
`.onAppear { if SettingsHooks.showSettings { app.showSettings = true } }`.

`apps/ios/AIDR/Brief/BriefStore.swift`: line 48 `environment["AIDR_BRIEF_NO_IMAGES"] != "1"` (inside
`nonisolated static func imagesEnabled(_ environment: [String: String] = ProcessInfo.processInfo.environment) -> Bool`),
line 71 `guard let date = environment["AIDR_BRIEF_VIDEO_DATE"] ?? feed?.tldr?.date else { return }`.

`apps/ios/AIDR/Share/ShareComposer.swift:299-302`:

```swift
  private func dumpForUITests(_ png: Data) {
    guard let path = ProcessInfo.processInfo.environment["AIDR_SHARE_CARD_DUMP"] else { return }
    try? png.write(to: URL(fileURLWithPath: path), options: .atomic)
  }
```
`apps/ios/project.yml:88-97` (the only scheme):

```yaml
schemes:
  AIDR:
    build:
      targets:
        AIDR: all
    test:
      config: Debug
      targets:
        - AIDRKitTests
        - AIDRUITests
```
`.github/workflows/ios.yml`: job `build` (runs-on macos-26, `DEVELOPER_DIR: /Applications/Xcode_26.6.app/Contents/Developer`,
working-directory apps/ios, an `if:` of `inputs.upload_only != 'true'`) has "Select Xcode", "Pick and boot simulator"
(lines 68-73: `udid=$(xcrun simctl list devices available -j | python3 scripts/pick-simulator.py)`,
`echo "udid=$udid" >> "$GITHUB_OUTPUT"`, `xcrun simctl boot "$udid" || true`), "Install XcodeGen"
(`command -v xcodegen >/dev/null || brew install xcodegen`, env HOMEBREW_NO_AUTO_UPDATE and HOMEBREW_NO_INSTALL_CLEANUP = "1"),
"Generate project" (`xcodegen generate`). The Debug UI step (lines 146-157) uses
`-only-testing:AIDRUITests -skip-testing:AIDRUITests/PerformanceTests` and `-skip-testing:AIDRUITests/AppStoreScreenshotTests`.
The only Release use is `xcodebuild archive … -configuration Release` (lines 204-211), which just unzips and lists the IPA.
The `testflight` job (from line 297) archives Release signed on Xcode 27: do not touch it.

Settings rows the smoke test uses (identifiers exist today): TodayView.swift:68 `settings-button` (the "Aa" toolbar
button, Today tab only), `settings-preset-ios`, `settings-notify-weekly` (SettingsScreen.swift:142), then the
Debug-only `settings-test-button` (156), then `settings-edition-age` (163). Notification rows render only when the defaults
key `aidr.notify.enabled` is true (SettingsScreen.swift:112); tests seed it with `-aidr.notify.enabled YES`. Tab buttons are
found by label: `app.tabBars.buttons["Feed"]` (BriefJourneyTests.swift:248), "Today" for Today.

Convention: UI strings are inline vi/en pairs; this plan adds none. `apps/ios/DESIGN.md` is not involved (no visual change).

## Commands you will need

| Purpose           | Command                                                                           | Expected on success                                    |
| ----------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Local text checks | `rg -n "<pattern>" apps/ios/AIDR apps/ios/AIDRKit/Sources`                        | as stated per step                                     |
| Push for CI       | `git push -u origin feat/ios-release-build-safety`                                | pushed (the `feat/ios-*` prefix triggers ios.yml)      |
| Run status        | `gh run list --workflow ios.yml --branch feat/ios-release-build-safety --limit 1` | latest run listed                                      |
| Full verification | `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`              | waits for the run, downloads artifacts, exit 0 = green |
| Failure log       | `gh run view <run-id> --log-failed`                                               | shows the failing step                                 |

Never run swift or xcodebuild locally (none exists). Do not deploy, write remote D1 or sync secrets.

## Scope

**In scope** (the only files you may modify):

- `apps/ios/AIDRKit/Sources/AIDRKit/AppStoreFixture.swift`
- `apps/ios/AIDRKit/Sources/AIDRKit/DebugHooks.swift` (create)
- `apps/ios/AIDRKit/Sources/AIDRKit/RefreshJob.swift`, `ContentClient.swift`
- `apps/ios/AIDR/App/AIDRApp.swift`, `apps/ios/AIDR/App/RootView.swift`
- `apps/ios/AIDR/Settings/SettingsSupport.swift`
- `apps/ios/AIDR/Brief/BriefStore.swift`, `apps/ios/AIDR/Share/ShareComposer.swift`
- `apps/ios/AIDRUITests/ReleaseSmokeTests.swift` (create)
- `apps/ios/project.yml` (new scheme only)
- `.github/workflows/ios.yml` (new job, plus one `-skip-testing` line)
- `plans/ios-improve-2026-12/README.md` (status row only)

**Out of scope** (do not touch):

- `apps/ios/AppStore/**` (docs, checklist, fixtures): lane `feat/ios-appstore` owns them. Do NOT tick checklist row 3.10 there;
  write "3.10 can be ticked" in the README status row instead.
- `.github/workflows/ios-screenshots.yml` (builds Debug, needs no change), the `testflight` job in ios.yml.
- `AIDR/Resources/Fixtures/appstore.json` (inert data, stays in the bundle; see Maintenance).
- Existing tests, including everything in `AIDRKitTests/` (they run in Debug and keep working).
- Other unmerged lanes: `feat/ios-clerk` also edits AIDRApp.swift and project.yml; `feat/ios-read-like` edits Brief* files.
  Before pushing run `git log origin/master --oneline -3 -- apps/ios/AIDR/App/AIDRApp.swift apps/ios/project.yml apps/ios/AIDR/Brief/BriefStore.swift`
  and rebase onto `origin/master` if it moved. A conflict you cannot resolve quickly is a STOP.

## Git workflow

- Branch `feat/ios-release-build-safety` from master (`git switch -c feat/ios-release-build-safety`).
- Commit per step, conventional commits, e.g. `fix(ios): compile the App Store fixture and UI-test hooks out of Release`,
  `test(ios): smoke the Release build on CI`. End each message with the line
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push the branch for CI. Do NOT open a PR or merge: the operator lands it with `pnpm ship feat/ios-release-build-safety`.

## Steps

### Step 1: Add DebugHooks and guard the package hooks

Create `AIDRKit/Sources/AIDRKit/DebugHooks.swift` (internal, no `public`), the one place that reads the launch
overrides and returns nothing in Release:

```swift
import Foundation

/// Launch overrides for the UI tests and the App Store screenshot run. Debug
/// builds only: a Release build ignores them, so none of them reaches a reader.
enum DebugHooks {
  /// The origin to ask instead of production: the screenshot fixture's, else AIDR_API_BASE.
  static var apiBase: URL? {
    #if DEBUG
    if AppStoreFixture.isRequested { return AppStoreFixture.base }
    return ProcessInfo.processInfo.environment["AIDR_API_BASE"].flatMap(URL.init(string:))
    #else
    return nil
    #endif
  }

  /// The screenshot fixture's own cache folder, so a saved live feed never paints.
  static var fixtureCacheDirectory: URL? {
    #if DEBUG
    return AppStoreFixture.isRequested ? AppStoreFixture.cacheDirectory : nil
    #else
    return nil
    #endif
  }

  /// AIDR_API_BASE set: every read asks the origin (see ContentClient.live).
  static var revalidatesAlways: Bool {
    #if DEBUG
    return ProcessInfo.processInfo.environment["AIDR_API_BASE"] != nil
    #else
    return false
    #endif
  }
}
```
Edit `RefreshJob.defaultClient()` (lines 21-29) to `if let base = DebugHooks.apiBase { return APIClient(base: base) }`
then `return APIClient()`; fix its doc comment to say the override is Debug only. Edit `ContentClient.live` (lines 39-42) to
`cache: DebugHooks.fixtureCacheDirectory.map { ContentCache(directory: $0) } ?? ContentCache()` and
`alwaysRevalidate: DebugHooks.revalidatesAlways`. Debug behavior stays identical (fixture origin wins over AIDR_API_BASE, as today).
Wrap the whole of `AppStoreFixture.swift` (imports included) in `#if DEBUG` … `#endif` so the file is empty in Release.

**Verify**: `rg -n "AppStoreFixture|AIDR_API_BASE" apps/ios/AIDRKit/Sources` lists only AppStoreFixture.swift,
DebugHooks.swift and comments. The compile check comes in Step 6.

### Step 2: Guard the app hooks

- `AIDRApp.swift`: wrap lines 13-14 (comment plus `AppStoreFixture.installIfRequested()`) in `#if DEBUG … #endif` (the type no
  longer exists in Release). Lines 17-18 stay as calls: SettingsHooks stays compiled but inert.
- `SettingsSupport.swift`: keep `enum SettingsHooks` and its three members so call sites do not change, but give each a
  `#if DEBUG` body: `resetShareMemory()` and `applyPrefs()` do nothing in Release, `showSettings` returns `false`.
  Update the doc comment to "Debug builds only". The three key strings must appear only inside `#if DEBUG`.
- `RootView.swift`: in `AppTab.atLaunch` read `aidr.ui.tab` only under `#if DEBUG`; Release returns `.feed`.
- `BriefStore.swift`: in Release `imagesEnabled` returns `true` and `refreshVideo` uses `feed?.tldr?.date` only; the env names sit inside `#if DEBUG`.
- `ShareComposer.dumpForUITests`: body inside `#if DEBUG` (empty in Release).

**Verify**: run `rg -n -B8 "AIDR_FIXTURE|aidr\.ui\.|AIDR_API_BASE|AIDR_BRIEF_|AIDR_SHARE_CARD_DUMP" apps/ios/AIDR apps/ios/AIDRKit/Sources`
and confirm every code hit (not a `//` or `///` comment) sits after an `#if DEBUG` and before its `#endif`. An unguarded code hit: fix it before moving on.

### Step 3: Add the Release scheme

In `project.yml` under `schemes:` add a second scheme beside `AIDR` (leave the existing one unchanged). The unit test target
cannot build in Release (`@testable import` needs testability), so this scheme leaves it out:

```yaml
AIDRRelease:
  build:
    targets:
      AIDR: all
      AIDRUITests: [test]
  test:
    config: Release
    targets:
      - AIDRUITests
```
**Verify**: `rg -n "AIDRRelease|config: Release" apps/ios/project.yml` shows the scheme once, indented 2 spaces like `AIDR:`.

### Step 4: Write the Release smoke test

Create `apps/ios/AIDRUITests/ReleaseSmokeTests.swift` (XCTest, `@MainActor` test method, `continueAfterFailure = false` in `setUp`).
One test, `testReleaseIgnoresHooksAndHasNoTestButton`. Order:

1. `#if DEBUG`: `XCTFail("ReleaseSmokeTests runs only under the AIDRRelease scheme (Release configuration)")` and return; the rest is the
   `#else` branch. A Debug run must fail loudly, never pass vacuously.
2. Launch with arguments `-AppleLanguages (en) -AppleLocale en_US -aidr.notify.enabled YES -aidr.ui.tab today -aidr.ui.settings YES`
   (as separate array items, as in SettingsJourneyTests.launch). The last two are the removed hooks: Release must ignore them.
3. `app.tabBars.buttons["Feed"]` must exist within 30 s.
4. Hooks ignored: `settings-done` (via `app.descendants(matching: .any)[...]`) must not exist after a 5 s wait, and `settings-button` must
   not exist (it lives on Today; the app should be on Feed).
5. Tap the "Today" tab button, wait up to 45 s for `settings-button`, tap it, wait up to 45 s for `settings-preset-ios`.
6. Swipe up on `app.sheets.firstMatch` (else `app`), at most 15 times, until `settings-edition-age` exists and is hittable; on every pass
   set `sawWeekly = true` if `settings-notify-weekly` exists. `XCTAssertTrue(sawWeekly)` is the positive control: the notification
   section rendered, so a test button would have appeared between those rows.
7. `XCTAssertFalse(settings-test-button.exists, "Release shows the Debug-only test notification button")`.
8. Attach a screenshot named `release-smoke-settings` (pattern: `capture` in SettingsJourneyTests.swift:313-318); on a failed wait use
   `failWithScreen` (AppDriver.swift:175).

**Verify**: `rg -c "settings-test-button" apps/ios/AIDRUITests/ReleaseSmokeTests.swift` prints 1 or more, and
`rg -n "#if DEBUG" apps/ios/AIDRUITests/ReleaseSmokeTests.swift` shows the guard. Compile and run happen on CI in Step 6.

### Step 5: CI job and Debug-journey exclusion

In `.github/workflows/ios.yml`:
a) In the Debug step "UI tests (screenshot journey)" add one line `-skip-testing:AIDRUITests/ReleaseSmokeTests \` beside the
AppStoreScreenshotTests skip (that test fails by design in Debug).
b) Add a job `release-smoke` between `build` and `testflight`, parallel to `build` (no `needs`), same `if:` as `build`,
`runs-on: macos-26`, `timeout-minutes: 40`, same `DEVELOPER_DIR` env and working-directory as `build`. Steps:

1. `actions/checkout@v7` with the same `ref` input as `build` (copy it).
2. "Select Xcode", "Pick and boot simulator" (id `sim`; reuses `scripts/pick-simulator.py`), "Install XcodeGen", "Generate project": copy
   verbatim from the `build` job.
3. `id: smoke`, name "Release UI smoke", `timeout-minutes: 25` (GH expression written as UDID below):
```bash
set -o pipefail
mkdir -p build
xcrun simctl bootstatus "UDID" -b
xcodebuild test -project AIDR.xcodeproj -scheme AIDRRelease -configuration Release \
  -destination "id=UDID" \
  -derivedDataPath build/dd-release \
  -only-testing:AIDRUITests/ReleaseSmokeTests \
  -resultBundlePath build/release-smoke.xcresult \
  CODE_SIGNING_ALLOWED=NO -quiet 2>&1 | tee build/release-smoke.log
```
      Replace UDID with the same expression the build job uses: `steps.sim.outputs.udid` in a GitHub expression (see its "Build for testing" step).
4. Name "Release binary has no hooks", with `if:` set to not cancelled and `steps.smoke.outcome == 'success'`:
```bash
app=build/dd-release/Build/Products/Release-iphonesimulator/AIDR.app
test -d "$app"   # the smoke ran a Release product, not Debug
for s in AIDR_FIXTURE aidr.ui. AIDR_API_BASE AIDR_BRIEF_ AIDR_SHARE_CARD_DUMP; do
  if grep -aq -- "$s" "$app/AIDR"; then echo "Release binary still contains $s"; exit 1; fi
done
```

5. `actions/upload-artifact@v7`, name `release-smoke`, paths `apps/ios/build/release-smoke.xcresult` and
   `apps/ios/build/release-smoke.log`, `if: always()`, `if-no-files-found: warn`.
   Add a comment above the job: "The only launch of the Release configuration: it proves the Debug-only hooks are compiled out."

**Verify**: `python3 -c "import yaml; print(list(yaml.safe_load(open('.github/workflows/ios.yml'))['jobs']))"` prints
`['build', 'release-smoke', 'testflight']` (without PyYAML: `rg -n "^  [a-z-]+:$" .github/workflows/ios.yml` shows those three job keys).

### Step 6: Prove it on CI

Commit, then `git push -u origin feat/ios-release-build-safety`, then
`.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`.

**Verify**: exit 0, meaning jobs `build` and `release-smoke` are both green (`gh run view <id>`). In `build` the Debug UI journey, the unit
tests (including AppStoreFixtureTests) and the Release archive must all pass. Then dispatch the screenshot workflow and require it green:
`gh workflow run ios-screenshots.yml --ref feat/ios-release-build-safety`, then
`gh run list --workflow ios-screenshots.yml --branch feat/ios-release-build-safety --limit 1` until it shows completed success
(`gh run watch <id> --exit-status`). That proves the screenshot run still sees its hooks.

## Test plan

- New: `ReleaseSmokeTests.testReleaseIgnoresHooksAndHasNoTestButton` (Step 4). It can only pass in Release.
- Negative control (once, do not keep): on a throwaway local commit remove the `#if DEBUG` / `#endif` lines around the `settings-test-button`
  Button in SettingsScreen.swift and push; the `release-smoke` job must go red on the final assertion. Then `git reset --hard HEAD~1` (your
  own throwaway commit only) and `git push --force-with-lease` the branch back to the clean state. If the job stays green, the test is vacuous: STOP.
- Existing suites unchanged: AIDRKitTests (Swift Testing, Debug), the AIDRUITests journey, AppStoreScreenshotTests.

## Done criteria

All must hold:

- [ ] Code hits of `rg -n "AIDR_FIXTURE|aidr\.ui\.|AIDR_BRIEF_|AIDR_SHARE_CARD_DUMP|AIDR_API_BASE" apps/ios/AIDR apps/ios/AIDRKit/Sources` are all inside `#if DEBUG`
- [ ] `AppStoreFixture.swift` is wholly inside `#if DEBUG`
- [ ] ios.yml on the branch: jobs `build` and `release-smoke` green (`verify-aidr-ios drive --no-push` exit 0)
- [ ] ios-screenshots.yml dispatched on the branch: green
- [ ] The negative control went red, and the clean state is what is pushed
- [ ] `git status` shows only in-scope files changed; nothing under `apps/ios/AppStore/` touched
- [ ] README status row updated to "DONE; 3.10 can be ticked" (the operator ticks the checklist when the lane merges)

## STOP conditions

Stop and report (do not improvise) if:

- A "Current state" excerpt does not match the live code (drift check).
- AppStoreFixtureTests or the screenshot workflow fail after Steps 1-2 because `DEBUG` is not defined for the AIDRKit package in Debug
  (symptom: "cannot find 'AppStoreFixture' in scope" in the package, or the fixture is not served). Do not paper over it with a runtime flag; report it.
- `xcodebuild test -configuration Release` cannot build AIDRUITests (signing, testability or scheme error) after two fix attempts.
- The Release smoke is flaky on its first CI run (for example `settings-button` never appears offline): report the xcresult instead of raising timeouts past 90 s.
- The fix needs a file on the out-of-scope list (AppStore/**, ios-screenshots.yml, existing tests).
- A rebase onto origin/master conflicts in AIDRApp.swift or project.yml (feat/ios-clerk landed) and the resolution is not obvious.

## Maintenance notes

- A new launch hook must sit behind `#if DEBUG` (or `DebugHooks` in the package). Add its key to the string list in the
  "Release binary has no hooks" step.
- `appstore.json` (AIDR/Resources/Fixtures) still ships in the Release bundle: inert fictional data that nothing reads. Leaving it out of Release
  needs a per-configuration resource rule in XcodeGen; deferred.
- `-aidr.prefs` and `-aidr.notify.enabled` stay: normal UserDefaults keys, not hooks.
- Reviewer: check that Debug behavior is unchanged (fixture origin beats AIDR_API_BASE in `DebugHooks.apiBase`), and that the smoke job really
  runs Release (the `test -d …/Release-iphonesimulator/AIDR.app` line proves it).
- The smoke needs only the tab bar and the Settings sheet, not content, so a slow aidr.today must not fail it.

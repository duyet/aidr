# Plan 010: UI journeys run against the bundled fixture, and a retried test is visible

Status (2026-12-14, ecb98a80): OPEN. blocked: overlaps unmerged feat/ios-phase0 (keep/discard is an owner call, see branch-triage). `ios.yml:439` still runs `test-retries.py ... || true`; no fixture-or-live switch in `AppDriver.swift`.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan in
> `plans/ios-improve-2026-12/README.md` unless a reviewer dispatched you and told
> you they maintain the index.
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- .github/workflows/ios.yml apps/ios/AIDRKit/Sources/AIDRKit/ContentCache.swift apps/ios/AIDRKit/Sources/AIDRKit/AppStoreFixture.swift apps/ios/AIDRKitTests/ContentCacheTests.swift apps/ios/AIDRKitTests/AppStoreFixtureTests.swift apps/ios/AIDRUITests apps/ios/scripts/test-retries.py apps/ios/README.md`
> Expected: no output. If any in-scope file changed, compare the "Current state"
> excerpts with the live code before going on; on a mismatch that is a STOP
> condition. (The excerpts were read at HEAD `e9296911`, which after the planned-at
> commit only changed `appstore.json`, `apps/ios/AppStore/**` and two asc-listing scripts; none is in scope.)

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED
- **Depends on**: none
- **Category**: tests
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Why this matters

Almost every UI journey reads live aidr.today. A slow or changed response fails
CI on commits that passed a run earlier, so the workflow retries every failing
test and the serial UI step takes about 41 minutes. A retry then hides the
flake: `scripts/test-retries.py` runs with `|| true` and only writes a warning.
This plan points the default journeys at the bundled App Store fixture (no
network, same data every run), keeps the tests that really need the live site in
a separate non-blocking step, makes a retry on the deterministic tier fail
master, and adds a unit test for `ContentCache.removeLegacyFiles`, which deletes
files at every launch and has none.

## Current state

Files and roles:

- `.github/workflows/ios.yml` - CI. UI step at lines 139-157, summary loop at 182-196.
- `apps/ios/AIDRUITests/AppDriver.swift` - `Driver` helpers; `Driver.app(offline:uiPrefs:)` at line 15.
- `apps/ios/AIDRUITests/*JourneyTests.swift`, `InteractionTests.swift`, `PerformanceTests.swift` - each builds its own `XCUIApplication()`.
- `apps/ios/AIDRUITests/AppStoreScreenshotTests.swift` - already launches with the fixture (lines 88-97). Leave it.
- `apps/ios/AIDRKit/Sources/AIDRKit/AppStoreFixture.swift` - the fixture server (`reply(to:now:)`, line 75).
- `apps/ios/AIDRKit/Sources/AIDRKit/ContentCache.swift` - `removeLegacyFiles()` at line 213.
- `apps/ios/scripts/test-retries.py` - fail-then-pass reporter.

CI today (`ios.yml`):

```
142      # The journey reads live aidr.today, and a slow response failed the
143      # archive tests on commits that passed a run earlier (213 against 212).
144      # A failed test runs once more; failing twice fails the step, and a pass
145      # on the second try is flagged in the summary.
146      - name: UI tests (screenshot journey)
147        if: ${{ !cancelled() && steps.build.outcome == 'success' && steps.scope.outputs.ui == 'true' }}
148        timeout-minutes: 60
...
154            -retry-tests-on-failure -test-iterations 2 \
155            -only-testing:AIDRUITests -skip-testing:AIDRUITests/PerformanceTests \
156            -skip-testing:AIDRUITests/AppStoreScreenshotTests \
157            -resultBundlePath build/ui.xcresult -quiet 2>&1 | tee build/ui.log
186          for r in unit ui perf; do
192            python3 scripts/test-retries.py "build/summary/$r-tests.json" "$r" || true
```
The Perf step (line 161) runs `PerformanceTests` and feeds a master-only history, so
its data must stay live: do not move it to the fixture.

Fixture (`AppStoreFixture.swift`): `-AIDR_FIXTURE appstore` installs a URLProtocol that
answers every http(s) request; `RefreshJob.defaultClient` and `ContentClient.live` switch to
origin `https://fixture.invalid` and a private cache dir. It has 12 stories; dates are today's. Routes:

```
75   public func reply(to url: URL, now: Date = Date()) -> Reply {
76     let parts = url.path().split(separator: "/").map(String.init)
78     switch parts.count {
79     case 2 where parts == ["api", "feed"]: ...
81     case 3 where parts[0] == "api" && parts[1] == "story": ...
83     case 2 where parts == ["api", "calendar"]: ...
85     case 3 where parts[0] == "api" && parts[1] == "week": ...
87     case 3 where parts[0] == "api" && parts[1] == "thumb": ...
89     case 2 where parts[0] == "tiles" && parts[1].hasSuffix(".png"): ...
91     default: return .notFound
```
**It has no `date/YYYY-MM-DD.md` route.** `ContentClient.swift:103` asks for
`date/<date>.md?lang=` and `AppStoreFixtureTests.whatTheFixtureLacksIsNotFound` asserts that
404. Screens needing the day page: the Archive day screen (`ArchiveJourneyTests` lines 115-125,
`day-screen`) and every older day in the Brief (`assertOlderDay`, used by four or more Brief
tests). So the fixture must grow a day route (step 2).

The day parser (`ArchiveDay.parse` in `ArchiveDay.swift`) reads these Markdown lines:

- `## AI;DR` opens the digest; any other `## ` heading opens the ranked list.
- digest bullet: `- text ([story](https://aidr.today/<id8>?lang=en))` (Vietnamese: `[tin]` and `lang=vi`).
- ranked line: `1. [Title](https://aidr.today/<id8>?lang=en) — Category · host` (em dash U+2014), then optional summary lines indented 3 spaces.
- more line: `N more stories on the HTML page.` or `Còn N tin khác trên trang HTML.`
- A Vietnamese digest needs at least 2 bullets that pass `Digest.looksVietnamese`; an item whose link says `lang=en` is dropped for a Vietnamese reader.
  Sample: `apps/ios/AIDRKitTests/ArchiveDayTests.swift` lines 6-45. The `month(...)` route
  (AppStoreFixture.swift 157-172) already picks each day's lead as `stories[epochDay % stories.count]`
  with count `9 + (day * 37) % 29`; the day page must agree, or calendar and day contradict.
  Fixture story ids are hex (`f1a00001c0ff...`), so `shortId` matches the parser's link pattern.

`removeLegacyFiles` (ContentCache.swift:211-222) reads fixed system folders, so it cannot be tested yet:

```
public static func removeLegacyFiles() {
  let manager = FileManager.default
  let support = URL.applicationSupportDirectory.appending(path: "AIDR", directoryHint: .isDirectory)
  for url in [
    support.appending(path: "feed.json"), support.appending(path: "archive", directoryHint: .isDirectory),
    URL.cachesDirectory.appending(path: "AIDR/stories", directoryHint: .isDirectory),
  ] { try? manager.removeItem(at: url) }
}
```
The current layout lives in `Application Support/AIDR/content/v1` (ContentCache.swift:150).
Test pattern: `ContentCacheTests` is a **Swift Testing** struct (`import Testing`, `@Test func`,
`#expect`, `#require`) with a `let dir = FileManager.default.temporaryDirectory.appending(path: "content-" + UUID().uuidString)`.
AIDRKit tests are hosted in the app target; XcodeGen globs new files in.

Offline tests launch once online (seeding the on-disk cache) and again with
`AIDR_API_BASE=http://127.0.0.1:9`. The fixture install wipes its cache dir at each launch
and `RefreshJob.defaultClient` prefers the fixture over `AIDR_API_BASE`, so they cannot run on the
fixture without more app code (out of scope; see Maintenance notes).
Plan 002 (`plans/ios-improve-2026-12/002-release-build-safety.md`) may wrap the fixture install in `#if DEBUG`:
compatible, since UI tests build Debug. Do not touch `AIDRApp.swift` here.

## Commands you will need

No Mac or Swift toolchain here: every Swift check runs on CI.

| Purpose         | Command                                                                             | Expected              |
| --------------- | ----------------------------------------------------------------------------------- | --------------------- |
| Push for CI     | `git push -u origin feat/ios-deterministic-ui-tests`                                | branch on origin      |
| Run CI and wait | `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`                | exit 0 = green        |
| Run status      | `gh run list --workflow ios.yml --branch feat/ios-deterministic-ui-tests --limit 1` | status and conclusion |
| Workflow syntax | `python3 -c "import yaml;yaml.safe_load(open('.github/workflows/ios.yml'))"`        | exit 0                |
| Retry script    | `python3 apps/ios/scripts/test-retries.py <tests.json> ui --fail`                   | exit 1 on a flake     |

## Scope

**In scope**:

- `apps/ios/AIDRKit/Sources/AIDRKit/ContentCache.swift`, `apps/ios/AIDRKitTests/ContentCacheTests.swift`
- `apps/ios/AIDRKit/Sources/AIDRKit/AppStoreFixture.swift`, `apps/ios/AIDRKitTests/AppStoreFixtureTests.swift`
- `apps/ios/AIDRUITests/*.swift` except `AppStoreScreenshotTests.swift`
- `.github/workflows/ios.yml`, `apps/ios/scripts/test-retries.py`, `apps/ios/README.md` (line 36 and the paragraph at 188-192 only)

**Out of scope**: `appstore.json` (the `feat/ios-appstore` lane edits it; this plan does not grow it),
`AIDRApp.swift`, `project.yml`, any other `apps/ios/AIDR/**` app code, `apps/ios/AppStore/**`,
making the offline tests run on the fixture (follow-up), moving the Performance step to the fixture.

## Git workflow

- Branch `feat/ios-deterministic-ui-tests` from master (the `feat/ios-*` prefix triggers iOS CI).
- Commit per step, conventional style: `test(ios): cover removeLegacyFiles`, `feat(ios): serve day pages from the App Store fixture`,
  `test(ios): run the UI journeys on the fixture`, `ci(ios): split the live UI tests and fail master on a retry`.
  Each message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push the branch for CI. Do not open a PR and do not merge; the operator lands it with `pnpm ship <branch>`.

## Steps

### Step 1: Make removeLegacyFiles testable, and test it

Make the two roots parameters with the current defaults (the call in `AIDRApp.swift` stays valid):

```swift
public static func removeLegacyFiles(
  applicationSupport: URL = .applicationSupportDirectory, caches: URL = .cachesDirectory
) {
  let support = applicationSupport.appending(path: "AIDR", directoryHint: .isDirectory)
  // ...same list; the last entry uses caches.appending(path: "AIDR/stories", directoryHint: .isDirectory)
}
```
Add to `ContentCacheTests` (temp root = `dir`; `defer` removes it):
`@Test func legacyFilesGoAndTheCurrentLayoutStays()`. Create (legacy) `dir/support/AIDR/feed.json`,
`dir/support/AIDR/archive/2026-11-20.json`, `dir/caches/AIDR/stories/abc.json`; (current/other) one real entry
written with `ContentCache(directory: dir/support/AIDR/content/v1).write(...)` for `.feed` with
`ContentMeta(fetchedAt: Date())` as the existing tests do, plus `dir/caches/AIDR/keep.txt`. Call
`removeLegacyFiles(applicationSupport:caches:)`. Expect the three legacy paths gone, the entry still
readable, `keep.txt` present. Add `@Test func removingWhenNothingIsThereDoesNothing()` on empty roots (no throw, nothing created).

**Verify** (locally, text only; the tests run in step 6): `rg -n "removeLegacyFiles" apps/ios` shows the definition, the AIDRApp call and both new tests.

### Step 2: Serve day pages from the fixture

In `AppStoreFixture.reply` add, before `default`:
`case 2 where parts[0] == "date" && parts[1].hasSuffix(".md"):` returning `day(String(parts[1].dropLast(3)), lang: query lang or "en", now: now)`
with content type `text/markdown`. `day` returns `.notFound` unless `ArchiveCalendar.epochDay(date)` is non-nil and
`ArchiveCalendar.isArchiveDate(date, today: ArchiveCalendar.today(now))`. Markdown:

- `count = 9 + (day * 37) % 29` (same as `month`), `listed = min(count, stories.count)`, ranked = stories rotated so
  rank 1 is `stories[day % stories.count]`, `more = count - listed`.
- a `# ` title, `## AI;DR` with one bullet per `content.digest` entry in the language, each ending
  `([story|tin](https://aidr.today/<shortId>?lang=<lang>))`, then `## Ranked stories` (Vietnamese `## Tin xếp hạng`).
- ranked line `<rank>. [<title>](https://aidr.today/<shortId>?lang=<lang>) — <category> · <host>` with the title in that
  language and host from `URL(string: story.url)?.host()`; ranks 1-3 get the summary indented 3 spaces.
- last line only when `more > 0`: `<more> more stories on the HTML page.` / `Còn <more> tin khác trên trang HTML.`
  No `## Video` section (the day-video test stays live). Escape `[`, `]` and `\` in titles with a backslash.
  In `AppStoreFixtureTests`: remove `date/2026-12-01.md?lang=en` from `whatTheFixtureLacksIsNotFound`'s list; add
  `@Test func everyArchiveDayParsesAndAgreesWithTheCalendar()`: for the dates `2026-12-01` and the last day of the previous
  month, both languages, `ArchiveDay.parse(markdown:date:lang:)` must give `total` equal to the calendar count (from the
  `api/calendar?month=` reply via `ArchiveMonth`), `lead?.storyId` equal to the calendar `lead_id` prefix, `digest.count >= 5`
  for `.en` and `>= 2` for `.vi`; a date before `ArchiveCalendar.firstDate` ("2026-08-15") or after today gives status 404.
  Add one day page to the bodies in `namesNoRealCompanyProductOrPerson`.

**Verify**: step 6 CI, "Unit tests" step green.

### Step 3: Let the UI tests choose fixture or live

In `AppDriver.swift` add to `Driver`:

```swift
/// Serves the bundled App Store fixture: no network, the same stories every run.
/// A launch that needs the real site passes live: true.
static let fixtureArguments = ["-AIDR_FIXTURE", "appstore"]
```
and a `live: Bool = false` parameter on `Driver.app(offline:uiPrefs:live:)` that appends `fixtureArguments` when
`!live && !offline` (offline already means a launch against a dead origin). Then:

- `TodayJourneyTests.launch` (~line 218), `StoryJourneyTests.launch` (~324), `BriefJourneyTests.launch` (~236): add
  `live: Bool = false` and `if !live { app.launchArguments += Driver.fixtureArguments }` before `app.launch()`.
- `ArchiveJourneyTests.launch` (~157), `SettingsJourneyTests.launch` (~239), `InteractionTests.resetPrefs` (~271): always append `Driver.fixtureArguments`.
- Live-tier tests pass `live: true`: `TodayJourneyTests.testOfflineRelaunchPaintsFromCache` (its online launch),
  `StoryJourneyTests.testStoryOpensOffline`, `BriefJourneyTests.testOlderDaysOpenOffline` (both launches),
  `BriefJourneyTests.testVideoPageAutoplaysOrFallsBack`, `GalleryJourneyTests.testStripJumpsBetweenPictures`
  (`Driver.app(live: true)`; fixture stories have one picture each, so it would only `XCTSkip`).
- `PerformanceTests`: `Driver.app()` at lines 21, 36, 50, 61 becomes `Driver.app(live: true)`; line 68 keeps `offline: true`.
- Where a comment in `InteractionTests.swift` or `ArchiveJourneyTests.swift` says the content is live, say it comes from the fixture.
  Other lanes: `feat/ios-read-like` edits `AppDriver.swift` and `BriefJourneyTests.swift` and adds `ReadLikeJourneyTests.swift`;
  `feat/ios-clerk` adds `AccountJourneyTests.swift`. Run `git log origin/master --oneline -- apps/ios/AIDRUITests`: if either landed,
  give its launches `Driver.fixtureArguments` as well (the step 4 guard fails otherwise).

**Verify**: `rg -l "XCUIApplication\(\)" apps/ios/AIDRUITests` lists only files that also contain `fixtureArguments` or `AIDR_FIXTURE`
(check with `rg -L "fixtureArguments|AIDR_FIXTURE" <those files>` -> no output);
`rg -c "live: true" apps/ios/AIDRUITests` -> Today 1, Story 1, Brief 3 or more, Gallery 1, Performance 4.

### Step 4: Split the CI UI step and fail master on a retry

In `ios.yml`:

1. Replace the comment lines 142-145 with: the default tier runs on the bundled fixture, so a retry means a real flake and fails master.
2. UI step (146-157): keep `-retry-tests-on-failure -test-iterations 2`, rename it "UI tests (fixture journeys)" and add
   `-skip-testing:AIDRUITests/TodayJourneyTests/testOfflineRelaunchPaintsFromCache`, `.../StoryJourneyTests/testStoryOpensOffline`,
   `.../BriefJourneyTests/testOlderDaysOpenOffline`, `.../BriefJourneyTests/testVideoPageAutoplaysOrFallsBack`,
   `.../GalleryJourneyTests/testStripJumpsBetweenPictures` (full `-skip-testing:AIDRUITests/Class/method` form each).
3. After it add "UI tests (live site, not blocking)": `continue-on-error: true`, `timeout-minutes: 20`, the same `if:`,
   `-only-testing:` for the same five, retry flags, `-resultBundlePath build/live.xcresult`, `tee build/live.log`.
4. A guard step before "Build for testing" (text only):
```bash
bad=$(grep -l 'XCUIApplication()' AIDRUITests/*.swift | xargs grep -L 'fixtureArguments\|AIDR_FIXTURE' || true)
[ -z "$bad" ] || { echo "UI test files that launch without the fixture: $bad"; exit 1; }
```

5. Summary loop (186-195): `for r in unit ui live perf`. Replace the retries line with
```bash
fail=""; if [ "$r" = ui ] && [ "$GITHUB_REF" = refs/heads/master ]; then fail="--fail"; fi
python3 scripts/test-retries.py "build/summary/$r-tests.json" "$r" $fail || retried=1
```
and after `done` add `[ -z "${retried:-}" ]` so the other labels and the log copy still run first. The step is `if: always()`;
later steps use `!cancelled()` without `success()` (IPA publish, line 268), so a red summary on master does not block the IPA.
Confirm by reading those `if:` lines. The live tier never gets `--fail`.

**Verify**: the YAML parses (command table); `rg -n "fixture journeys|live site, not blocking|--fail" .github/workflows/ios.yml` shows all three.

### Step 5: Add --fail to test-retries.py

In `apps/ios/scripts/test-retries.py` read `--fail` from `sys.argv` (strip it before `path, label = sys.argv[1:3]`). After
the summary is written, `sys.exit(1)` when the flag is set and `flaky` is non-empty; emit `::error` instead of `::warning` in that case.
Update the docstring usage to `test-retries.py <tests.json> <label> [--fail]`. Without the flag nothing changes.
Build a throwaway JSON in the scratchpad (not in the repo) with one `Test Case` node whose children are `Repetition` nodes
with `result` "Failed" and "Passed", and a second file with only "Passed".

**Verify**: flaky file without flag -> exit 0 and a warning line; with `--fail` -> exit 1; passing file -> exit 0 both ways
(`echo $?` after each).

### Step 6: Docs and CI run

Update `apps/ios/README.md` line 36 (journeys run on the fixture) and the paragraph at 188-192 (default tier on the fixture;
live tier non-blocking; a retry fails master and warns on branches). Push, then run
`.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`.

**Verify**: exit 0. In the run summary the `ui` row passed with no "passed on retry" table, and the UI step is shorter
than the 41 minutes quoted above (put both numbers in your report). If a fixture journey fails, read its `failure-tree-*`
attachment and fix the test or the fixture; do not add it to the live list without saying why in the report.

## Test plan

- New: `legacyFilesGoAndTheCurrentLayoutStays`, `removingWhenNothingIsThereDoesNothing` (Swift Testing, ContentCacheTests):
  the first fails if the function deletes `content/v1` or skips a legacy path.
  `everyArchiveDayParsesAndAgreesWithTheCalendar` (AppStoreFixtureTests): fails if the day page and calendar disagree.
- Changed: `whatTheFixtureLacksIsNotFound` (the day route no longer 404s).
- The existing UI journeys are the regression suite for step 3 and run on the fixture on CI.

## Done criteria

- [ ] `verify-aidr-ios drive --no-push` exits 0 for the branch
- [ ] every UI test file that calls `XCUIApplication()` mentions `fixtureArguments` or `AIDR_FIXTURE` (step 3 check)
- [ ] `test-retries.py --fail` exits 1 on a retried test and 0 otherwise (step 5 check)
- [ ] the five live tests run only in the non-blocking live step
- [ ] `git status` shows only in-scope files changed
- [ ] `plans/ios-improve-2026-12/README.md` status row updated

## STOP conditions

- Drift-check mismatch in `ios.yml`, `AppStoreFixture.swift`, `ContentCache.swift` or `AppDriver.swift`.
- `git log origin/master --oneline -- apps/ios/AIDR/Resources/Fixtures/appstore.json` shows a change after `e9296911` that
  alters the story fields (this plan assumes the JSON stays as it is and needs no edit).
- A fixture journey fails twice on CI for a reason other than a missing endpoint (for example a test needs a live-only
  identifier): stop and list it; do not widen the live list past these five on your own.
- The fix needs `apps/ios/AIDR/**` app code (for example to make the offline tests fixture-capable).
- `ArchiveDay.parse` rejects the generated Markdown and the cause is not in the generator.

## Maintenance notes

- Deviation from "one live smoke journey": five tests stay live because they cannot run on the fixture today (three
  need an online seed then an offline relaunch, one needs a real day video, one needs a multi-picture story). Follow-up:
  a fixture offline mode (cache kept across launches, `alwaysRevalidate` on, requests failing) moves the three offline
  tests, and a multi-picture story in the JSON (after `feat/ios-appstore` lands) moves the gallery test. Then keep
  one of them as the single live smoke.
- New UI test files (read-like, clerk lanes) must use `Driver.fixtureArguments`; the step 4 guard enforces it.
- Reviewers: the `retried` handling in the summary loop, and that Perf stays live so the ios-metrics history is comparable.

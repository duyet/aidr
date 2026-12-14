# Plan 013: The calendar spinner clears when the reader changes month mid-load

Status (2026-12-14, chore/plans-sweep): DONE. 90f484c4 clears the spinner when the month changes mid-load (pending ios.yml run 49238260671).

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md` — unless a reviewer dispatched you
> and told you they maintain the index. (At planning time that file did not
> exist; if it is still missing, skip this and say so in your report.)
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- apps/ios/AIDR/Archive/ArchiveModels.swift apps/ios/AIDR/Archive/CalendarTab.swift apps/ios/AIDRKitTests/ArchiveModelsTests.swift`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Why this matters

The Calendar tab shows a small spinner in the month header and grey "waiting"
cells while a month loads. `ArchiveMonthModel.load` sets a single counter
`pending = 1` before a network fetch but only clears it when the loaded month
is still the one on screen. If the reader steps to another month while the
fetch is in flight, the counter is never cleared: the spinner and the grey
cells stay on until some later load happens to finish for the shown month.
After this plan the spinner reflects only whether the month on screen is
loading, and every load clears its own mark however it ends.

## Current state

Files:

- `apps/ios/AIDR/Archive/ArchiveModels.swift` — `ArchiveMonthModel` (app target, `@MainActor @Observable`). The bug lives here.
- `apps/ios/AIDR/Archive/CalendarTab.swift` — reads `model.isLoading` at lines 155 (header spinner), 462 (`waiting` cells), 555 (empty-agenda spinner). No change needed.
- `apps/ios/AIDRKitTests/ArchiveModelsTests.swift` — Swift Testing (`import Testing`, `@Test`, `#expect`), `@testable import AIDR`, `@MainActor struct ArchiveModelsTests`. The test target `AIDRKitTests` (project.yml) depends on the `AIDR` app target, so app-target types are reachable.

Excerpts at HEAD (`ArchiveModels.swift`):

```swift
93:  /// Requests still on their way.
94:  private(set) var pending = 0
...
113:  var isLoading: Bool { pending > 0 }
...
151:  func load(lang: Lang, force: Bool = false) async {
152:    if lang != self.lang {
153:      self.lang = lang
154:      rebuild()
155:    }
156:    today = ArchiveCalendar.today()
157:    let target = month
158:    if months[target] == nil, let cached = await client.cachedMonth(target) {
159:      guard target == month else { return }
160:      apply(cached)
161:    }
162:    updatedAt = metas[target]?.validatedAt
163:    failedCount = 0
164:    allFailed = false
165:    lastError = nil
166:    if !force, let meta = metas[target], ContentKey.month(target).freshness(meta, now: Date()) != .stale { return }
167:    pending = 1
168:    do {
169:      let fresh = try await client.fetchMonth(target)
170:      if target == month {
171:        apply(fresh)
172:        updatedAt = fresh.meta.validatedAt
173:      }
174:    } catch {
175:      if target == month {
176:        failedCount = 1
177:        allFailed = true
178:        lastError = error.localizedDescription
179:      }
180:    }
181:    if target == month { pending = 0 }
182:  }
```

`CalendarTab.swift:68` runs `.task(id: ArchiveLoadKey(page: model.month, lang: lang)) { await model.load(lang: lang) }`, so every month step starts a new `load` and cancels the previous one (a cancelled fetch throws and lands in the `catch`). `pending` is not read anywhere else (`grep -rn "pending" apps/ios/AIDR/Archive` shows only these uses in the model).

Failing sequence: open the current month (no fresh copy, so `pending = 1`, fetch in flight) -> step back one month whose cached copy is final, so the new `load` returns at line 166 without touching `pending` -> the first fetch ends with `target != month` -> line 181 skips -> `pending` stays 1 and `isLoading` is true for the past month, which has nothing in flight.

Conventions: models are `@MainActor @Observable`; tests build the model with a `StubServer`-backed `ArchiveClient` (see `ArchiveModelsTests.client(_:)`, lines 13-15) and a per-test `ContentCache(directory: dir)`. `StubServer` (`AIDRKitTests/StubServer.swift`) takes a synchronous handler that runs on a URLProtocol thread, so a handler can block on a `DispatchSemaphore` to hold a request open. A cache entry is written with `try cache.write(Data(body.utf8), meta: ContentMeta(fetchedAt: Date()), for: .month("2026-11"))` (same call shape as line 59 for days). No UI strings change.

## Commands you will need

There is no Mac or Swift toolchain on this machine. Swift runs only on CI.

| Purpose      | Command                                                                       | Expected on success            |
| ------------ | ----------------------------------------------------------------------------- | ------------------------------ |
| Push for CI  | `git push -u origin feat/ios-calendar-spinner`                                | branch on origin               |
| Run CI check | `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`          | exit 0 (green)                 |
| CI status    | `gh run list --workflow ios.yml --branch feat/ios-calendar-spinner --limit 1` | latest run `completed success` |
| Text check   | `rg -n "pending" apps/ios/AIDR/Archive/ArchiveModels.swift`                   | see Done criteria              |

## Scope

**In scope** (the only files you should modify):

- `apps/ios/AIDR/Archive/ArchiveModels.swift` — only `ArchiveMonthModel`
- `apps/ios/AIDRKitTests/ArchiveModelsTests.swift` — add tests
- `plans/ios-improve-2026-12/README.md` — status row, if it exists

**Out of scope** (do NOT touch):

- `apps/ios/AIDR/Archive/CalendarTab.swift` — its `isLoading` reads stay as they are.
- `prefetch(month:)` in the same model — it never set `pending` by design ("The shown month's status does not change").
- The `target == month` guards that skip applying data or errors for a month no longer shown — keep them.
- Other lanes' files (`BriefPager.swift`, `StoryScreen.swift`, `AIDRApp.swift`, `project.yml`, `apps/ios/AppStore/**`).

## Git workflow

- Branch: `feat/ios-calendar-spinner` (the `feat/ios-*` prefix triggers iOS CI).
- Conventional commits, e.g. `fix(ios): clear the calendar spinner when the month changes mid-load` and `test(ios): cover the spinner after a mid-load month change`. Each message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push the branch for CI. Do NOT open a PR or merge; the operator lands it with `pnpm ship <branch>`.

## Steps

### Step 1: Write the failing tests

In `ArchiveModelsTests.swift`, add (inside the struct, before the `private func dayRequests` helper) two `@Test` functions, written in the file's style:

1. `aSlowLoadDoesNotLeaveTheSpinnerOnAnotherMonth`:
   - `let current = ArchiveCalendar.month(of: ArchiveCalendar.today())`, `let past = ArchiveCalendar.shiftMonth(current, -1)!`.
   - Month body helper: `#"{"month":"\(m)","days":[]}"#` (an empty `days` decodes; the shape is the one in `ArchiveMonthTests.json`). Use `days: []` to avoid date coupling.
   - Cache: `let cache = ContentCache(directory: dir)`; write the past month with `meta: ContentMeta(fetchedAt: Date())` for `.month(past)`, so it is final (the month is already over) and its load makes no request. Leave the current month uncached.
   - Server: `let gate = DispatchSemaphore(value: 0)`; handler does `gate.wait()` then returns `Reply(body:)` with the current-month body. Create the client as `ArchiveClient(api: server.client(), cache: cache)`. (`import Dispatch` is covered by `import Foundation`.)
   - `let model = ArchiveMonthModel(lang: .en, client: ...)`; `let slow = Task { await model.load(lang: .en) }`.
   - Wait until the fetch is in flight: loop up to 200 times `if model.isLoading { break }; try await Task.sleep(for: .milliseconds(10))`, then `#expect(model.isLoading, "the shown month is loading")`.
   - `model.step(-1)`; `await model.load(lang: .en)` (returns early, past month is final); `#expect(!model.isLoading, "nothing is loading for the month on screen")`.
   - `gate.signal()`; `await slow.value`; `model.goToday()`; `#expect(!model.isLoading, "the finished load cleared its own mark")`.
2. `stepBackToAMonthStillLoadingShowsTheSpinner`: same setup, but after `step(-1)` and the early-return load, call `model.goToday()` BEFORE `gate.signal()` and `#expect(model.isLoading)`; then signal, await, `#expect(!model.isLoading)`.

Do not expect `model.summaries` in these tests.

**Verify**: `rg -n "aSlowLoadDoesNotLeaveTheSpinnerOnAnotherMonth|stepBackToAMonthStillLoadingShowsTheSpinner" apps/ios/AIDRKitTests/ArchiveModelsTests.swift` → 2 matches. (CI would fail the first test at this point; you may skip pushing until Step 2.)

### Step 2: Track the months in flight

In `ArchiveModels.swift`, `ArchiveMonthModel` only:

- Replace line 93-94 with:

  ```swift
  /// Loads still on their way, counted per month, so a month the reader left
  /// never keeps the spinner on for the month on screen.
  private var pending: [String: Int] = [:]
  ```
- Replace line 113 with `var isLoading: Bool { (pending[month] ?? 0) > 0 }`.
- In `load`, replace `pending = 1` (line 167) with:

  ```swift
  pending[target, default: 0] += 1
  defer {
    if let count = pending[target], count > 1 { pending[target] = count - 1 } else { pending[target] = nil }
  }
  ```
- Delete line 181 (`if target == month { pending = 0 }`).

`defer` runs on every exit from `load` after that point, including cancellation. Leave `prefetch` untouched. `pending` is no longer `private(set)` readable; nothing outside the class reads it (checked in Current state). If `rg -n "\.pending" apps/ios --glob '*.swift'` shows a reader of `model.pending`, STOP.

**Verify**: `rg -n "pending" apps/ios/AIDR/Archive/ArchiveModels.swift` → only the declaration, the `isLoading` line, and the increment/defer lines in `load`; no `pending = 1` and no `pending = 0`.

### Step 3: Run CI

Commit (tests and fix may be one or two commits), push, and drive CI.

**Verify**: `git push -u origin feat/ios-calendar-spinner` then `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push` → exit 0, and the two new tests appear as passed in the downloaded test output. If CI is red on these tests, fix and re-push (see STOP conditions for the limit).

## Test plan

- New: the two tests above in `apps/ios/AIDRKitTests/ArchiveModelsTests.swift`, modeled on `monthHeadlinesFollowALanguageChangeWithoutRefetching` (same file) for construction. Test 1 is the regression: before the fix its first `!model.isLoading` assertion fails (`pending` stays 1). Test 2 guards against an over-correction that would hide the spinner for a month that really is loading.
- Existing `monthHeadlinesFollowALanguageChangeWithoutRefetching` must keep passing.
- Verification: CI run for `ios.yml` on the branch is green.

## Done criteria

ALL must hold:

- [ ] `rg -n "pending = 1|pending = 0" apps/ios/AIDR/Archive/ArchiveModels.swift` returns no matches
- [ ] `rg -n "var isLoading" apps/ios/AIDR/Archive/ArchiveModels.swift` shows `(pending[month] ?? 0) > 0`
- [ ] Both new tests exist and pass in the green CI run on `feat/ios-calendar-spinner`
- [ ] `git diff --stat master..HEAD` lists only the two in-scope Swift files (plus the README row if present)
- [ ] `plans/ios-improve-2026-12/README.md` row updated, or its absence reported

## STOP conditions

Stop and report back (do not improvise) if:

- The excerpts in "Current state" do not match the live code (drift).
- `git log origin/master --oneline -- apps/ios/AIDR/Archive/ArchiveModels.swift apps/ios/AIDR/Archive/CalendarTab.swift` shows a commit after `d22d4cdd` (another lane changed these files; re-read before editing). No known unmerged lane edits them.
- Something outside the model reads `pending`, or the fix seems to need `CalendarTab.swift`.
- A test needs a hook the code lacks (for example you cannot hold the fetch open with the semaphore) and the only way forward is changing `ArchiveClient` or `StubServer`.
- CI is still red on these tests after two fix attempts.
- A step would need a Mac, Xcode, or a local Swift build; none exists here, so use CI only.

## Maintenance notes

- A future second loader (for example a background refresh of the shown month) should also go through the `pending[target]` counter so the spinner stays correct.
- Reviewer: check that the `defer` is placed after the early `return` at line 166, so loads that make no request never count as loading.
- Deferred: the `target == month` guards still drop a finished fetch for a month the reader left; the next visit re-reads the cache or refetches. Caching the result instead is a separate change.

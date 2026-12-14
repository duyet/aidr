# Plan 003: Re-creating a screen's store reads the decoded feed and stories from memory, not from disk

Status (2026-12-14, ecb98a80): DONE. `DecodedMemoTests.swift`; `ContentClient.swift:151` uses `DecodedMemo.shared`.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md`.
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- apps/ios/AIDRKit/Sources/AIDRKit/ContentCache.swift apps/ios/AIDRKit/Sources/AIDRKit/ContentClient+Typed.swift apps/ios/AIDR/Today/TodayStore.swift apps/ios/AIDR/Today/TodayView.swift apps/ios/AIDRKitTests/ContentCacheTests.swift`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW
- **Depends on**: none
- **Category**: perf
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Why this matters

SwiftUI evaluates a `@State` initial value every time the view struct is
created, and throws the new object away when the state already exists. Three
stores do disk reads and JSON decodes in their `init` on the main actor, and
their views are re-created often: the story pager re-creates its three nearby
pages on every scroll-position change, and `RootView` is re-created whenever
`RootHost`'s body runs (preferences, scene phase, a notification tap). Each
re-creation re-reads and re-decodes a story or the ~343 KB feed and rebuilds a
search index whose result is discarded. That is the likeliest cause of hitches
when swiping stories. Paging must still paint the story in the first frame
(the stores do the work in `init` on purpose), so the fix is to make that work
cheap, not to defer it.

## Current state

- `apps/ios/AIDR/Story/StoryScreen.swift:147-155` — each pager page builds its store in `init`:

  ```swift
  private struct StoryPage: View {
    ...
    @State private var store: StoryStore
    ...
    init(id: String, lang: Lang, isCurrent: Bool, chrome: StoryChrome) {
      ...
      _store = State(initialValue: StoryStore(id: id))
    }
  ```

  The pager body (`StoryScreen.swift:54-70`) re-creates `StoryPage` for every id in `nearIDs` on each `shownID` change.
- `apps/ios/AIDR/Story/StoryStore.swift:22-37` — the store paints in `init`, on purpose:

  ```swift
  init(id: String, content: ContentClient = .live) {
    self.id = id
    self.content = content
    // The first frame has to be the story. Waiting for `.task` is why the next
    // page was blank for a moment after a swipe.
    paintFromCache()
  }

  private func paintFromCache() {
    if let cached = content.cachedStory(id) {
      ...
    } else if let partial = content.cachedFeed()?.value.itemsById[id] {
      item = partial
    }
  }
  ```
- `apps/ios/AIDR/App/RootView.swift:15` — `@State private var today = TodayStore()`.
- `apps/ios/AIDR/Today/TodayStore.swift:27-37` — `init` calls `content.cachedFeed()` and `adopt`, which builds `SearchIndex(feed:)` (`SearchIndex.swift:19-28` folds the title, tags and summary of every story).
- `apps/ios/AIDR/Brief/BriefStore.swift` `init` — `feed = content.cachedFeed()?.value`; built in `BriefTab.swift:25-33` with `State(initialValue:)`.
- `apps/ios/AIDRKit/Sources/AIDRKit/ContentClient+Typed.swift:31-34` — every cached read goes to disk and decodes:

  ```swift
  private func cachedValue<Value: Decodable & Sendable>(_ key: ContentKey) -> Loaded<Value>? {
    guard let entry = cache.read(key), let value = try? APIClient.decode(Value.self, from: entry.data) else { return nil }
    return Loaded(value: value, meta: entry.meta)
  }
  ```
- `apps/ios/AIDRKit/Sources/AIDRKit/ContentCache.swift` — `public struct ContentCache: Sendable` (a value type over the file system; many instances may share one directory). `fileURL(_:)` (~line 147) names the file; `read` (~151-168) also rewrites the file's modification date for stories and days (LRU); `write` (~170-175), `touch` (~178-182, calls `write`), `remove` (~184-187) and `clear` (~195-197) are the only mutations. The story file name is the id's first 8 characters (`ContentKey.fileName`, ~line 44).
- Lock pattern to copy: `ContentClient.swift` `private final class Flights: @unchecked Sendable` with `OSAllocatedUnfairLock` (~line 139).
- Tests: Swift Testing. `apps/ios/AIDRKitTests/ContentCacheTests.swift:1-10` makes a temp directory per test (`let dir = FileManager.default.temporaryDirectory.appending(path: "content-" + UUID().uuidString)`).

## Commands you will need

No Swift toolchain on the dev machine; CI builds and tests.

| Purpose      | Command                                                                             | Expected on success |
| ------------ | ----------------------------------------------------------------------------------- | ------------------- |
| Push for CI  | `git push -u origin feat/ios-decoded-memo`                                          | branch pushed       |
| Wait for CI  | `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`                | exit 0              |
| CI status    | `gh run list --workflow ios.yml --branch feat/ios-decoded-memo --limit 1`           | `completed success` |
| Perf numbers | the `perf` step summary of the run (`apps/ios/perf/README.md` explains the metrics) | recorded, not gated |

## Scope

**In scope**:

- `apps/ios/AIDRKit/Sources/AIDRKit/DecodedMemo.swift` (create)
- `apps/ios/AIDRKit/Sources/AIDRKit/ContentCache.swift` (invalidate on mutation only)
- `apps/ios/AIDRKit/Sources/AIDRKit/ContentClient+Typed.swift`
- `apps/ios/AIDR/Today/TodayStore.swift`, `apps/ios/AIDR/Today/TodayView.swift` (search call site only)
- `apps/ios/AIDRKitTests/DecodedMemoTests.swift` (create)

**Out of scope**:

- `StoryScreen.swift`, `StoryStore.swift`, `BriefStore.swift`, `BriefTab.swift`, `RootView.swift`: they get faster through the memo with no edit. feat/ios-read-like edits `StoryScreen.swift` and `BriefTab.swift`.
- Changing view identity or moving store creation to `.task` (regresses the first-frame paint the `StoryStore` comment protects).
- `ContentClient.swift` network code, the image pipeline, LRU policy.

## Git workflow

- Branch `feat/ios-decoded-memo`; commits like `perf(ios): keep decoded cache values in memory`, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push for CI. No PR, no merge (operator runs `pnpm ship feat/ios-decoded-memo`).

## Steps

### Step 1: Add `DecodedMemo`

Create `apps/ios/AIDRKit/Sources/AIDRKit/DecodedMemo.swift`: a process-wide,
lock-protected map from a cache file URL to the last decoded `Loaded<Value>`,
with a per-URL generation so a slow reader cannot store a value that a write
already replaced.

```swift
import Foundation
import os

/// Decoded cache values by file, so a screen that is built again (SwiftUI
/// re-creates views often) does not read and decode the same bytes again.
/// `ContentCache` forgets a file on every write, touch, remove and clear.
final class DecodedMemo: @unchecked Sendable {
  static let shared = DecodedMemo()
  /// The feed plus a pager's worth of stories, weeks and months.
  static let capacity = 48

  private struct State {
    var values: [URL: any Sendable] = [:]
    var order: [URL] = []          // oldest first
    var generations: [URL: Int] = [:]
  }
  private let state = OSAllocatedUnfairLock(initialState: State())

  /// The generation to hand back to `store`: read it before reading the file.
  func generation(_ url: URL) -> Int { state.withLock { $0.generations[url, default: 0] } }

  func value<Value: Sendable>(_ url: URL, as: Value.Type) -> Value? {
    state.withLock { $0.values[url] as? Value }
  }

  /// Kept only when nothing changed the file since `generation` was read.
  func store<Value: Sendable>(_ value: Value, _ url: URL, generation: Int) { ... insert, move to end, evict oldest past capacity ... }

  func forget(_ url: URL) { ... bump generation, drop value and order entry ... }
  func forgetAll(under directory: URL) { ... for every stored URL whose path has the directory path as prefix ... }
}
```

Keep it `internal` (same module as `ContentCache`); expose a
`static func resetForTests()` only if a test needs it.

**Verify**: `rg -n "final class DecodedMemo" apps/ios/AIDRKit/Sources` → 1 hit.

### Step 2: Forget on every mutation in `ContentCache`

In `ContentCache`: after a successful write in `write(_:meta:for:)`, call
`DecodedMemo.shared.forget(url)`; in `remove(_:)`, forget the URL; in `clear()`,
`DecodedMemo.shared.forgetAll(under: directory)`; in `read`, when it removes an
unreadable or old-schema file, forget the URL. `touch` goes through `write`, so
it is covered. Also forget inside `evict()` for each removed file. Do not change
anything else in this file.

**Verify**: `rg -n "DecodedMemo.shared" apps/ios/AIDRKit/Sources/AIDRKit/ContentCache.swift` → 5+ hits.

### Step 3: Read through the memo in `ContentClient+Typed`

Replace `cachedValue` with:

```swift
  private func cachedValue<Value: Decodable & Sendable>(_ key: ContentKey) -> Loaded<Value>? {
    guard let url = cache.fileURL(key) else { return nil }
    if let hit = DecodedMemo.shared.value(url, as: Loaded<Value>.self) { return hit }
    let generation = DecodedMemo.shared.generation(url)
    guard let entry = cache.read(key), let value = try? APIClient.decode(Value.self, from: entry.data) else { return nil }
    let loaded = Loaded(value: value, meta: entry.meta)
    DecodedMemo.shared.store(loaded, url, generation: generation)
    return loaded
  }
```

In `value(_:force:)`, after decoding a fetched body, store the result the same
way (read the generation after the fetch returned; the fetch's own write has
already bumped it). Keep the doc comments: update the one on `cachedFeed` to say
"from memory when this process already decoded it".

**Verify**: CI unit step green (existing `ContentClientTests`, `ContentCacheTests` unchanged and passing).

### Step 4: Build Today's search index on first search

In `TodayStore`: replace `private(set) var index = SearchIndex()` with an
`@ObservationIgnored private var builtIndex: SearchIndex?` that `adopt` sets to
`nil`, and add:

```swift
  /// Built on the first search, not on every store creation: the store is
  /// created again each time RootView is, and folding every story is not free.
  func search(_ query: String) -> [Item] {
    let index = builtIndex ?? feed.map(SearchIndex.init(feed:)) ?? SearchIndex()
    builtIndex = index
    return index.search(query)
  }
```

Change the one call site, `TodayView.swift:81` (`store.index.search(store.query)`), to
`store.search(store.query)`. Run `rg -n "\.index\b" apps/ios/AIDR/Today` first;
STOP if `index` has other readers.

**Verify**: `rg -n "store.index" apps/ios/AIDR` → no match; CI green, including `TodayJourneyTests` search tests.

## Test plan

Create `apps/ios/AIDRKitTests/DecodedMemoTests.swift` (Swift Testing, temp
directory per test like `ContentCacheTests`, a `ContentClient(cache: ContentCache(directory: dir))`):

1. A second `cachedStory` returns the memo: write a story through the cache,
   read it once, then overwrite the file directly with `Data.write(to:)`
   (bypassing `ContentCache`) with a different title; the second read still
   returns the first title (proves no disk read).
2. `ContentCache.write` through the API invalidates: the next read returns the new title.
3. `remove` and `clear` invalidate: the next read returns nil.
4. A store with a stale generation is dropped: read generation, call
   `cache.write`, then `store` with the old generation; `value` is nil.
5. Capacity: store 49 values; the first one is gone.

Use valid `Item` JSON built like `NotifyTests.story(...)` builds rows, or the fixture
in `AIDRKitTests/Fixtures`.

## Done criteria

- [ ] CI run on `feat/ios-decoded-memo` is `completed success`; `DecodedMemoTests` (5 tests) pass.
- [ ] `rg -n "store.index" apps/ios/AIDR` returns nothing.
- [ ] `git diff --name-only master...HEAD` lists only in-scope files.
- [ ] The perf step summary of the run is pasted into the README status row (scroll and launch numbers), for comparison with master's last run.
- [ ] README status row updated.

## STOP conditions

- Excerpts above don't match HEAD.
- `Loaded<Value>` cannot be cast back from `any Sendable` for a generic `Value` (compile error). Then key the memo by `ObjectIdentifier(Value.self)` plus URL and report the change.
- Any existing test fails because it relied on a second `cachedFeed()` reading new bytes written outside `ContentCache` (search `AIDRKitTests` for direct `.write(to:` on cache files). Report which test.
- The change appears to need `StoryStore`, `BriefStore` or view-identity changes.

## Maintenance notes

- Any new code that writes cache files must go through `ContentCache` (or call
  `DecodedMemo.shared.forget`), or readers will see the old value until relaunch.
- A memo hit skips `read`, so it no longer bumps the story's LRU date. That is
  fine: the first read in each process bumps it, and eviction is by 40 MB.
- Follow-ups not in this plan: `Feed.itemsById` rebuilds a dictionary on every
  call (`Models.swift`); `ContentCache.touch` rewrites the whole body on a 304
  and `evict()` lists the folder on every story write.

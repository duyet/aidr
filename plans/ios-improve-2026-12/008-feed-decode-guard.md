# Plan 008: A bad feed response never replaces a good saved edition

Status (2026-12-14, chore/plans-sweep): DONE. c6a9b8ec never replaces a saved feed with one that lost its stories (pending ios.yml run 49238260671).

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md` (if that file does not exist, do not create it; say so in your report) — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat d22d4cdd..HEAD -- apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift apps/ios/AIDRKit/Sources/AIDRKit/Models.swift apps/ios/AIDRKitTests/ContentClientTests.swift apps/ios/AIDRKitTests/ModelTests.swift`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `d22d4cdd`, 2026-12-03 (HEAD at planning was e9296911; no AIDRKit changes between the two)

## Why this matters

`ContentClient` promises "A body is kept only when it decodes, so a bad deploy never replaces a good copy", but for the feed that is only half true. `Feed.init(from:)` decodes `days` and every item lossily, so if the server changes the type of one field every item needs (for example `id` becomes a number), every item is dropped and the body still "decodes" as a feed with zero stories. `download()` then writes that empty feed and its ETag over the good saved edition, so Today and Feed go blank, including offline. The other direction is also bad: the top-level scalars (`tldr`, `totalStories`, `updatedAt`) are strict, so one type change there throws for the whole feed and a fresh install can never load. After this plan a bad `tldr`/`totalStories`/`updatedAt` degrades to nil, and a response that has no stories is refused when the saved copy has some.

## Current state

All paths are under `apps/ios/`. Read at d22d4cdd.

- `AIDRKit/Sources/AIDRKit/ContentClient.swift` — network half of the cache; `download(_:)` reads the cached entry as `existing` and calls the static `validate`.
- `AIDRKit/Sources/AIDRKit/Models.swift` — `Feed`, `Tldr`, `Day`, `Item`.
- `AIDRKit/Sources/AIDRKit/LossyDecoding.swift` — `decodeLossy`: drops an element that fails to decode (and logs it); missing or null gives `[]`; a value that is not an array still throws.
- `AIDRKit/Sources/AIDRKit/ContentClient+Typed.swift` — `cachedFeed()` decodes the cached bytes with `try?`, so a cached feed that fails to decode reads as no cache.
- `AIDRKitTests/ContentClientTests.swift`, `ModelTests.swift`, `StubServer.swift`, `Fixtures.swift`, `Fixtures/feed.json` — tests use **Swift Testing** (`import Testing`, `@Test`, `#expect`, `#require`), not XCTest. Match that.

Excerpt, `Models.swift:31-41`:

```swift
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    tldr = try c.decodeIfPresent(Tldr.self, forKey: .tldr)
    days = try c.decodeLossy(Day.self, forKey: .days)
    categories = try c.decodeLossy(CategoryCount.self, forKey: .categories)
    ...
    totalStories = try c.decodeIfPresent(Int.self, forKey: .totalStories)
    updatedAt = try c.decodeIfPresent(Int64.self, forKey: .updatedAt)
  }
```
`Tldr.init` (Models.swift:69-74) can still throw: `date` is `decodeIfPresent(String.self)` and the two bullet lists use `decodeLossy`, which throws when the value is an object instead of an array. `Item.id` is `try c.decode(String.self, forKey: .id)` (Models.swift:~159); `Day.items` is `decodeLossy(Item.self…)` (Models.swift:113). Precedent for tolerant optionals in the same file: `categoryCounts = try? c.decodeIfPresent([String: Int].self, forKey: .categoryCounts)` (Models.swift:114).

Excerpt, `ContentClient.swift:66-92` (abridged):

```swift
  private func download(_ key: ContentKey) async throws -> ContentFetch? {
    let existing = cache.read(key)
    ...
    case 200..<300:
      let provisional = try Self.validate(key, body)
      let meta = ContentMeta(
        fetchedAt: now, etag: http?.value(forHTTPHeaderField: "ETag"), provisional: provisional)
      try? cache.write(body, meta: meta, for: key)
      return ContentFetch(data: body, meta: meta, changed: existing?.data != body)
```
Excerpt, `ContentClient.swift:113-124`:

```swift
  /// Throws when the body is not what the key promises. True for a provisional week.
  static func validate(_ key: ContentKey, _ body: Data) throws -> Bool {
    switch key {
    case .feed: _ = try APIClient.decode(Feed.self, from: body)
    case .story: _ = try APIClient.decode(Item.self, from: body)
    ...
```
`validate` has one caller (line 84; confirm with the grep in step 2). `ContentEntry` is `{ data: Data, meta: ContentMeta }` (ContentCache.swift:85). `APIClient.decode` uses `convertFromSnakeCase` (APIClient.swift:69-76), so the fixture's `bullets_en` reaches `bulletsEn`. `APIError` has only `.http(status:)`; do not add cases to it.

Fixture `Fixtures/feed.json` (production JSON, 2026-11-28): top-level keys `tldr` (object), `days` (list of 4, with 31/51/60/10 items), `categories`, `trending`, `learnedKeywords`, `totalStories` (152), `updatedAt` (int ms), `lastFetchedAt`, `hasMore`, `lang`, `available_langs`. Existing test to copy structure from: `aBodyThatDoesNotDecodeNeverReplacesAGoodCopy` (ContentClientTests.swift:50-59) uses `StubServer { _ in Reply(body:) }`, `client(server)`, then asserts `content.cached(.feed)?.data == good`.

Design constraint, `apps/ios/DESIGN.md` line 14: "**Say how old it is.** Every screen that shows edition content says how long ago it was confirmed current ... Never present a saved edition as live." Keeping the old copy (and its old `fetchedAt`) is what keeps that honest: the age keeps growing instead of resetting on a broken body.

## Commands you will need

No Mac or Swift toolchain exists on the dev machine. Swift is verified only on CI.

| Purpose           | Command                                                                        | Expected on success                                                          |
| ----------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Local text checks | `rg -n "<pattern>" apps/ios/AIDRKit apps/ios/AIDRKitTests`                     | the matches the step names                                                   |
| Push for CI       | `git push -u origin feat/ios-feed-decode-guard`                                | branch pushed (the `feat/ios-*` prefix triggers `.github/workflows/ios.yml`) |
| Run status        | `gh run list --workflow ios.yml --branch feat/ios-feed-decode-guard --limit 1` | latest run `completed success`                                               |
| Wait + artifacts  | `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`           | exit 0 (green)                                                               |

## Scope

**In scope** (the only files you may modify):

- `apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift`
- `apps/ios/AIDRKit/Sources/AIDRKit/Models.swift` (only `Feed.init(from:)`)
- `apps/ios/AIDRKitTests/ContentClientTests.swift`
- `apps/ios/AIDRKitTests/ModelTests.swift`
- `plans/ios-improve-2026-12/README.md` (status row only)

**Out of scope** (do NOT touch):

- `LossyDecoding.swift`, `Item`, `Day`, `Tldr`, `Bullet` decoding. Per-item leniency is deliberate and tested by `aNullSourceUrlKeepsTheFeed`.
- `ContentCache.swift`, the other keys' validation (story, day, week, month), `APIError`, any app/UI file. Empty-state UI for a feed that never loads is not part of this plan.
- `apps/web` (the server shape is not changed here).
- Unmerged lane `origin/feat/ios-notify` also edits `Models.swift` (not `ContentClient.swift`). Before starting run `git log origin/master --oneline -3 -- apps/ios/AIDRKit/Sources/AIDRKit/Models.swift`; if the top commit is newer than d22d4cdd, re-read `Feed.init` against the excerpt above (the edit is only two lines, so a merge conflict, if any, is trivial).

## Git workflow

- Branch: `feat/ios-feed-decode-guard` from master (create it: `git switch -c feat/ios-feed-decode-guard`).
- Conventional commits, one per step group, e.g. `fix(ios): keep the feed when tldr or a count has the wrong type`, `fix(ios): refuse a feed with no stories over a saved one that has some`, `test(ios): ...`. Each message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push the branch (needed for CI). Do NOT open a PR or merge; the operator lands branches with `pnpm ship <branch>`.

## Steps

### Step 1: Make the optional top-level scalars tolerant

In `Models.swift`, `Feed.init(from:)`, change exactly these three lines (the `try?` flattens to a plain optional):

```swift
    tldr = try? c.decodeIfPresent(Tldr.self, forKey: .tldr)
    ...
    totalStories = try? c.decodeIfPresent(Int.self, forKey: .totalStories)
    updatedAt = try? c.decodeIfPresent(Int64.self, forKey: .updatedAt)
```
Leave `days`, `categories`, `trending`, `trendingPosts`, `learnedKeywords` as they are. Add one doc line above `init`: `/// A bad tldr, count or timestamp becomes nil; it never takes the stories down with it.`

**Verify**: `rg -n "try\? c.decodeIfPresent" apps/ios/AIDRKit/Sources/AIDRKit/Models.swift` → 4 matches (the three new lines plus the existing `categoryCounts` one at line 114).

### Step 2: Refuse a feed with no stories when the saved copy has some

In `ContentClient.swift`:

1. Change the call at line 84 to `let provisional = try Self.validate(key, body, replacing: existing)`. `existing` is the `ContentEntry?` already read at the top of `download`.
2. Change the signature to `static func validate(_ key: ContentKey, _ body: Data, replacing existing: ContentEntry?) throws -> Bool` and the feed case to:
```swift
    case .feed:
      let feed = try APIClient.decode(Feed.self, from: body)
      // Per-story leniency means a changed field type can empty every day without
      // failing the decode. That must not replace a saved edition that has stories.
      // With nothing saved, an empty feed is accepted: there is nothing to protect.
      if feed.storyCount == 0, let existing,
        let saved = try? APIClient.decode(Feed.self, from: existing.data), saved.storyCount > 0
      {
        throw ContentError.feedLostItsStories
      }
```

3. Add, next to `ContentKey` extension at the bottom of the file or just above `validate`: `enum ContentError: Error, Equatable { case feedLostItsStories }` (internal, not public; tests reach it with `@testable` only if needed, otherwise they assert `(any Error).self`).
4. Add the helper to `Feed` in `Models.swift` next to `itemsById` (this is the only other edit in that file): `/// Stories across every day, duplicates included.` / `var storyCount: Int { days.reduce(0) { $0 + $1.items.count } }` (internal is enough; `validate` is in the same module).
5. Update the header comment line 17 only if it is now misleading; it is not: it states the intent this plan finally makes true. Leave it.

**Verify**: `rg -n "validate\(" apps/ios` → only the definition and the single call in `ContentClient.swift` (if a test or other file calls `validate`, add `replacing: nil` there and note it in your report). `rg -n "feedLostItsStories" apps/ios` → 2 matches (declaration, throw) plus any test use.

### Step 3: Tests

Add to `ContentClientTests.swift` (inside the struct, after `aBodyThatDoesNotDecodeNeverReplacesAGoodCopy`), with a private helper that mutates the real fixture:

```swift
  /// The production feed with `edit` applied to its top-level JSON object.
  private func feedBody(_ edit: (inout [String: Any]) -> Void) throws -> Data {
    var json = try #require(try JSONSerialization.jsonObject(with: Fixtures.data("feed")) as? [String: Any])
    edit(&json)
    return try JSONSerialization.data(withJSONObject: json)
  }
```
Tests (each uses a `StubServer` whose body flips from the good fixture to a bad one after the first fetch, like the existing test with `OSAllocatedUnfairLock`):

1. `aFeedWhoseEveryStoryFailsToDecodeNeverReplacesAGoodCopy`: bad body = fixture with every item's `id` set to `7` (an Int; mutate `json["days"]` as `[[String: Any]]` and each day's `items` as `[[String: Any]]`). Fetch good, then bad: `await #expect(throws: (any Error).self)`; `content.cached(.feed)?.data == good` and the cached ETag/`fetchedAt` equal the first fetch's meta (give the good reply an ETag header like `origin()` does).
2. `aFeedWithNoDaysNeverReplacesAGoodCopy`: bad body = fixture with `days` set to `[]`. Same assertions. (Guards the "server returned an empty edition" case.)
3. `anEmptyFeedIsKeptWhenNothingIsSaved`: fresh `dir`, server returns the `days: []` body; `fetch(.feed)` succeeds and `cached(.feed)` is non-nil. (A legitimate empty edition, or a first launch, must not fail forever.)
4. `aBadTldrOrCountStillStoresTheFeed`: body = fixture with `tldr` replaced by `{"date": 5, "bullets_en": {}}`, `totalStories` by `"152"`, `updatedAt` by `"soon"`. `fetch(.feed)` succeeds on an empty cache; `content.cachedFeed()` (non-throwing, returns `Loaded<Feed>?`) is non-nil and its `value.days.count == 4`.

Add to `ModelTests.swift` one test, `aBadTldrOrCountIsNilNotAFailure`, using the inline-JSON style of `aNullSourceUrlKeepsTheFeed` (line 44): `{"tldr":{"date":5,"bullets_en":{}},"days":[{"date":"2026-11-28","items":[{"id":"a"}]}],"totalStories":"x","updatedAt":"y"}` decodes with `tldr == nil`, `totalStories == nil`, `updatedAt == nil`, `days[0].items.map(\.id) == ["a"]`.

Why these can fail: before this plan, test 1 and 2 would store the bad body (no throw), and tests 4 and the ModelTests case would throw from `Feed.init`.

**Verify (local, text only)**: `rg -c "@Test" apps/ios/AIDRKitTests/ContentClientTests.swift` → previous count + 4. Then CI (below).

### Step 4: Prove it on CI

```
git push -u origin feat/ios-feed-decode-guard
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push
```
**Verify**: exit 0, and `gh run list --workflow ios.yml --branch feat/ios-feed-decode-guard --limit 1` shows `completed`/`success`. If it fails, read the failing test names from the run log (`gh run view <id> --log-failed`), fix, push, repeat (max twice).

## Test plan

Covered in Step 3: 4 client tests (all-items-lost, no-days, empty-with-no-cache accepted, bad tldr/counts stored) and 1 model test. Structural pattern: `aBodyThatDoesNotDecodeNeverReplacesAGoodCopy` and `aNullSourceUrlKeepsTheFeed`. Existing tests (`aNullSourceUrlKeepsTheFeed`, `theFeedIsStoredWithItsEtag`, `anUnchangedFeedCostsA304AndKeepsTheBytes`) must keep passing unchanged.

## Done criteria

- [ ] CI run for `feat/ios-feed-decode-guard` is green (`verify-aidr-ios drive --no-push` exits 0)
- [ ] The 5 new tests exist and pass in that run
- [ ] `rg -n "validate\(" apps/ios` shows every call passing `replacing:`
- [ ] `git status` / `git diff --stat origin/master...HEAD` lists only the in-scope files
- [ ] `plans/ios-improve-2026-12/README.md` status row updated (or reported missing)

## STOP conditions

Stop and report (do not improvise) if:

- The drift check shows changes and the excerpts no longer match.
- `validate` has callers outside `ContentClient.swift` that cannot take a `replacing:` argument.
- CI fails twice on the same test after a fix attempt, or fails in a file unrelated to this plan.
- You are tempted to change `Item`/`Day`/`decodeLossy` behaviour, or to add a public error case to `APIError`.
- A test fixture would need a secret-shaped literal (build such values from string parts; `no-secret-literals.test.ts` rejects tracked literals). None should be needed here.

## Maintenance notes

- Tradeoff: a real empty edition is refused while an older copy with stories exists. The feed asks for 3 days, so zero stories across all of them is not a real state; if that ever changes (a quiet-day empty state), relax the rule to compare against the cached `days` dates instead of dropping the guard.
- The same hole exists for `.story` (lossy sub-fields) but a story body is one item, and a failed `Item` decode already throws; not changed here.
- Reviewer should check: only the three scalars became `try?`; the guard compares story counts only when a saved feed decodes; the saved ETag and `fetchedAt` are untouched after a refusal (test 1 asserts it).
- Known follow-up, deferred: `decodeLossy` logs dropped elements, but nothing surfaces a refused feed to the user; Settings could show a "last refresh failed" line later.

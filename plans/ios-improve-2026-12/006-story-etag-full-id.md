# Plan 006: Story and week responses carry ETags, and the app asks for a story by its full id

Status (2026-12-14, chore/plans-sweep): DONE. Step 1 1498b4fd (`withEtag`); step 3 dc033c4b asks for a story by its full id and bypasses URLCache (pending ios.yml run 49238260671).

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md` (if that file does not exist,
> say so in your report and skip; do not create it), unless a reviewer
> dispatched you and told you they maintain the index.
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- apps/web/src/routes/api/story.\$id.ts apps/web/src/routes/api/week.\$week.ts apps/web/src/lib/etag.ts apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift apps/ios/AIDRKit/Sources/AIDRKit/APIClient.swift apps/ios/AIDRKitTests/ContentClientTests.swift`
> (quote the `$` in your shell). If any in-scope file changed since this plan
> was written, compare the "Current state" excerpts against the live code
> before proceeding; on a mismatch, treat it as a STOP condition. (Verified
> empty at plan time: master was `e9296911`, 3 commits after `d22d4cdd`.)

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none. Coordinate with `feat/ios-read-like` (commit 32edcb16, not merged), which keys local read/like state by the 8-character id prefix. This plan keeps the cache key and file name at 8 characters, so it does not conflict. It touches none of that lane's files.
- **Category**: bug
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Why this matters

Three small defects share one code path. (1) `/api/story/:id` and `/api/week/:week` send no `ETag`, so the iOS `ContentClient` can never send a useful `If-None-Match`: every stale revalidation of a story or a week downloads the whole body. Only `/api/feed` and `/api/public` use `withEtag`. (2) With no stored ETag, the request uses the default cache policy, so `URLCache` can answer from its `max-age` copy (story 300 s, week 60 s, calendar 60 s) and `ContentClient` stamps `validatedAt = now` although the server never confirmed it; a pull-to-refresh can then show a stale story as "just checked". (3) `ContentClient.request` always sends the 8-character prefix, but the server answers 404 when two published rows share the prefix (it refuses to guess). The app often holds the full 64-character id, so it should ask with that. After this lands, revalidations cost a 304, refresh really reaches the server, and a prefix collision no longer hides a story.

## Current state

Files:

- `apps/web/src/routes/api/story.$id.ts` — story JSON API; no ETag.
- `apps/web/src/routes/api/week.$week.ts` — weekly edition JSON API; no ETag.
- `apps/web/src/lib/etag.ts` — `withEtag(request, response)`: weak SHA-256 tag, 304 on match, only tags 200 GET. Tested in `apps/web/src/lib/etag.test.ts`.
- `apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift` — conditional fetch per key.
- `apps/ios/AIDRKit/Sources/AIDRKit/APIClient.swift` — `urlRequest`/`send`.
- `apps/ios/AIDRKit/Sources/AIDRKit/ContentCache.swift` — `ContentKey`, file naming (read only here; do NOT edit).

Web story handler (`story.$id.ts:53-84`): the id is cut at 64 characters and passed to `getStory`, so BOTH an 8-char prefix and a full 64-char id work (the lookup is a prefix range match, `idPrefixBinds`):

```ts
53        try {
54          const idPrefix = params.id.slice(0, 64);
55          const item = await getStory(readSession(db), idPrefix);
...
68          const policy = localeCacheControl(url.search, STORY_CACHE_CONTROL);
69          return Response.json(
70            {
71              ...item,
...
75              permalink: absoluteSiteUrl(storyPath(item), lang),
76            },
77            {
78              headers: {
79                "Cache-Control": policy.cacheControl,
...
83            }
84          );
```
`getStory` (`apps/web/src/lib/story-queries.ts:273-279`) returns null when two published rows share the prefix; that is the 404:

```ts
  const stories = await queryStories(db, idPrefix, 2, true);
  // Two published rows share the prefix: refuse rather than guess. ...
  if (stories.length > 1) return null;
```
Week handler (`week.$week.ts`): the handler signature drops `request` although `HandlerArgs` (line 9) already has it:

```ts
34      GET: async ({ params }: HandlerArgs) => {
...
51          const { edition } = load;
52          return json(
53            weekApiBody(edition, (item) => storyPath(item)),
54            200,
55            edition.provisional
56              ? OPEN_WEEK_CACHE
57              : weekCacheControl(edition.week, nowMs)
58          );
```
The exemplar (`feed.ts:60-72`): `return withEtag(request, Response.json({...}, { headers: {...} }));` with `import { withEtag } from "../../lib/etag";` (feed.ts:3). The `etag.ts` doc comment (lines 1-9) reads "Conditional GET for JSON APIs that only change once per 30-minute edition (/api/feed, /api/public)."

iOS client (`ContentClient.swift`):

```swift
66  private func download(_ key: ContentKey) async throws -> ContentFetch? {
67    let existing = cache.read(key)
68    var request = Self.request(api, key)
69    if let etag = existing?.meta.etag { request.setValue(etag, forHTTPHeaderField: "If-None-Match") }
70    let (body, response) = try await api.send(request)
...
75    case 304:
76      guard let existing else { throw APIError.http(status: status) }
77      cache.touch(key, validatedAt: now)
...
100    case .story(let id):
101      request = api.urlRequest("api/story/\(id.prefix(8))", query: [APIClient.neutralLang])
```
`APIClient.urlRequest` (APIClient.swift:85-94) builds a plain `URLRequest(url:)` (default cache policy, `timeoutInterval = 20`); `send` calls `session.data(for:)` on `URLSession.shared` (default `URLCache`). `fetch(_:)` is the "ask the server" entry point: `load` only calls it when the copy is stale or missing, and `ContentClient+Typed.swift:37` calls `fetch` for `force: true`. So every `download` is meant to reach the origin.

Cache naming (`ContentCache.swift:12-14, 44`) — the cache entry for a story is the 8-char file, shared by 8- and 64-char ids. Keep it:

```swift
  /// /api/story/:id. Keyed by the first 8 characters, so the 64-character id
  /// from the feed and the 8-character id from an archive page share one entry.
  case story(String)
...
    case .story(let id): return Self.safe(String(id.prefix(8)))
```
Tests: `apps/ios/AIDRKitTests/ContentClientTests.swift` uses **Swift Testing** (`import Testing`, `struct ContentClientTests`, `@Test func ...`, `#expect`, `#require`). Helper `client(_ server: StubServer) -> ContentClient` builds a client over a per-test cache dir; `StubServer { request in Reply(status:headers:body:) }` records `server.requests` and uses an ephemeral session with `urlCache = nil`. Fixtures: `try Fixtures.data("story")` (an `Item` whose id is 64 chars starting `138a03cd`), `Fixtures.data("week")`. Web route tests: `apps/web/src/routes/-story-errors.test.ts` and `-week-errors.test.ts` (call `ApiRoute.options.server.handlers.GET` directly; mock `cloudflare:workers`).

Rule: English and Vietnamese never fall back to each other. This plan adds no UI strings and does not change language handling; the story ETag is computed over the exact bytes of one `?lang=` response, so an EN and a VI response get different tags.

## Commands you will need

| Purpose         | Command                                                                                                       | Expected on success |
| --------------- | ------------------------------------------------------------------------------------------------------------- | ------------------- |
| Web lint        | `pnpm exec biome lint apps/web/src/routes/api apps/web/src/lib/etag.ts apps/web/src/routes/-api-etag.test.ts` | exit 0              |
| Web tests       | `pnpm --filter @aidr/web test -- api-etag story-errors week-errors etag api-contract`                         | all pass            |
| Web types       | `pnpm --filter @aidr/web check-types`                                                                         | exit 0              |
| Push for iOS CI | `git push -u origin feat/ios-story-etag-full-id`                                                              | pushed              |
| iOS verify      | `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`                                          | exit 0 (green)      |
| CI status       | `gh run list --workflow ios.yml --branch feat/ios-story-etag-full-id --limit 1`                               | completed / success |

There is no Mac or Swift toolchain here: Swift changes are verified only by CI. Do not deploy, write remote D1 or sync secrets.

## Scope

**In scope** (the only files you should modify or create):

- `apps/web/src/routes/api/story.$id.ts`
- `apps/web/src/routes/api/week.$week.ts`
- `apps/web/src/lib/etag.ts` (doc comment only)
- `apps/web/src/routes/-api-etag.test.ts` (create)
- `apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift`
- `apps/ios/AIDRKitTests/ContentClientTests.swift`
- `plans/ios-improve-2026-12/README.md` (status row only, if it exists)

**Out of scope** (do NOT touch):

- `ContentCache.swift` file naming / `ContentKey.story`: the 8-char cache key must stay (existing caches and `feat/ios-read-like`'s 8-char ReadState keys depend on it).
- `APIClient.swift` and `URLCache`/thumbnail loading (`ImagePipeline`): the fix is per request in `ContentClient`, so thumbnails keep their cache.
- `getStory` / `story-queries.ts` (the collision refusal is correct server behaviour; a separate plan, `plans/007-ambiguous-story-prefix.md`, may cover the web side).
- Cache-Control values on the routes, response bodies, or the feed/public routes.
- Any `feat/ios-read-like` file (`BriefPager.swift`, `BriefStoryPage.swift`, `BriefTab.swift`, `StoryActions.swift`, `StoryScreen.swift`, `StoryRow.swift`) and the `feat/ios-clerk` / `feat/ios-appstore*` files.

## Git workflow

- Branch `feat/ios-story-etag-full-id` from master (the `feat/ios-*` prefix triggers iOS CI).
- One commit per step group, conventional style like `fix(ios): ...`, `test(ios): ...`, `feat(web): ...`. Each message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push the branch for CI. Do NOT open a PR or merge; the operator lands it with `pnpm ship <branch>`.
- Before editing Swift, check no other lane landed the same file: `git log origin/master --oneline -- apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift` (top commit should be `0516f2ab` or older).

## Steps

### Step 1: Add ETags to the story and week routes

1. `story.$id.ts`: add `import { withEtag } from "../../lib/etag";` next to the other `../../lib` imports. Wrap the success `Response.json(...)` (line 69) as `return withEtag(request, Response.json(...));` (same shape as feed.ts:60). Do not wrap the 404/500/400 paths (`withEtag` ignores non-200 anyway). `request` is already destructured.
2. `week.$week.ts`: add the same import; change line 34 to `GET: async ({ request, params }: HandlerArgs) => {`; wrap the success `json(...)` call: `return withEtag(request, json(weekApiBody(...), 200, ...));`. Leave the 404/503/500 `json(...)` returns unwrapped.
3. `etag.ts`: change the doc comment's route list to "(/api/feed, /api/public, /api/story/:id, /api/week/:week)". Doc only.

**Verify**: `pnpm --filter @aidr/web check-types` → exit 0.

### Step 2: Web tests for the new ETags

Create `apps/web/src/routes/-api-etag.test.ts`, modelled on `-week-errors.test.ts` and `-story-errors.test.ts` (same `ApiRoute.options as unknown as { server: { handlers: { GET: Get } } }` cast; `Get` for story takes `{ request, params: { id }, context: {} }`). Mock so no DB is needed:

- `vi.mock("cloudflare:workers", () => ({ env: { DB: {} } }))`
- story: `vi.mock("../lib/story-queries", () => ({ getStory: vi.fn() }))` returning `{ id: "138a03cd".padEnd(64, "0"), title: "t" }` (cast as needed; `storyPath` only reads `id`). If `readSession(db)` or `loadStoryRanking` breaks with the stub, `vi.mock("../lib/db", ...)` with `readSession: (db) => db`.
- week: `vi.mock("../lib/week-open", () => ({ loadWeekEdition: vi.fn() }))` returning `{ edition: { provisional: false, week: "2026-W41" } }` and `vi.mock("../lib/week-queries", () => ({ weekApiBody: () => ({ week: "2026-W41", stories: [] }) }))`. Check `weekCacheControl` (lib/week) works with that stub; otherwise also mock it.

Cases, for each of story and week:

1. A GET returns 200 with an `ETag` starting `W/"` and still has its original `Cache-Control`.
2. A second GET with `If-None-Match` set to that tag returns 304 with an empty body and the same `ETag`.
3. A different body (change the mock) gives a different `ETag` and a 200 for the old tag.
   Also: story with a 64-char id param and with an 8-char id param both call `getStory` with that exact string (`expect(getStory).toHaveBeenCalledWith(expect.anything(), id)`), pinning that the route accepts the full id.

**Verify**: `pnpm --filter @aidr/web test -- api-etag story-errors week-errors etag api-contract` → all pass, including the new file; then `pnpm exec biome lint apps/web/src/routes/api apps/web/src/lib/etag.ts apps/web/src/routes/-api-etag.test.ts` → exit 0. Commit: `feat(web): tag /api/story and /api/week responses with an ETag`.

### Step 3: Make every ContentClient fetch reach the origin, and ask by the full id

In `ContentClient.swift`:

1. In `download` (line 68), after `var request = Self.request(api, key)`, add `request.cachePolicy = .reloadIgnoringLocalCacheData` with a one-line comment: "fetch means ask the server: a max-age copy in URLCache must not stand in for it". This is per request, so thumbnails (ImagePipeline) keep `URLCache`.
2. In `request(_:_:)` (line 101) replace `id.prefix(8)` with a value that is the full id when longer than 8, else the id:

   ```swift
   case .story(let id):
     // The full id when we hold it: an 8-character prefix is ambiguous when two stories share it.
     request = api.urlRequest("api/story/\(id.prefix(64))", query: [APIClient.neutralLang])
   ```

   (`prefix(64)` returns an 8-char id unchanged and matches the server's own 64 cut.) Do NOT change `ContentKey.fileName`; the cache stays keyed by 8 characters, so a story fetched by full id lands in the same file an 8-char id reads.
   An id with characters outside letters, digits, "-", "_" never reaches the network path today because `ContentKey.fileName` rejects it for cache writes only; keep `prefix(64)` and do not add extra validation.

**Verify**: `rg -n "prefix\(8\)" apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift` → no matches; `rg -n "reloadIgnoringLocalCacheData" apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift` → exactly 1 match.

### Step 4: Swift tests

Append to `ContentClientTests` (Swift Testing, same helpers; no new files):

1. `@Test func aStoryIsAskedForByItsFullId()`: `let id = try APIClient.decode(Item.self, from: Fixtures.data("story")).id` (64 chars); server returns `Reply(headers: ["ETag": "W/\"s1\""], body: story)`; `_ = try await client(server).fetch(.story(id))`; `#expect(server.requests[0].url?.path == "/api/story/\(id)")`. Then fetch `.story(String(id.prefix(8)))` on a fresh server and expect path `/api/story/\(id.prefix(8))` (8-char ids stay 8 chars).
2. `@Test func theFullIdAndThePrefixShareOneCacheEntry()`: fetch `.story(id)`, then `#expect(content.cached(.story(String(id.prefix(8))))?.data == fetched.data)` (pins the stable cache name; fails if someone changes the key to the full id).
3. `@Test func aStoryRevalidatesWithItsEtagAndCostsA304()`: server answers 304 for `If-None-Match == W/"s1"`; fetch twice; second request carries the header, `!second.changed`, data equal. (Mirrors `anUnchangedFeedCostsA304AndKeepsTheBytes`.)
4. `@Test func aFetchBypassesTheLocalUrlCache()`: fetch `.week("2026-W48")` (body as in `aProvisionalWeekIsRememberedAsProvisional`) and `#expect(server.requests[0].cachePolicy == .reloadIgnoringLocalCacheData)`; also for `.story`.

**Verify**: `rg -c "@Test func" apps/ios/AIDRKitTests/ContentClientTests.swift` → previous 11 plus 4 = 15. Commit: `fix(ios): ask for a story by its full id and bypass URLCache on fetch`; `test(ios): cover story ETag, full id and cache policy`. Then `git push -u origin feat/ios-story-etag-full-id` and run `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push` → exit 0. If it fails, read the failing test name in the downloaded artifacts / `gh run view --log-failed`, fix, push, retry (max twice).

## Test plan

- Web (vitest): new `-api-etag.test.ts` — 200 tagged, matching `If-None-Match` gives empty 304, changed body changes the tag, route passes 8- and 64-char ids to `getStory`; existing `etag.test.ts`, `-story-errors.test.ts`, `-week-errors.test.ts`, `-api-contract.test.ts` still pass (they call the handlers directly with a `Request`, which the change keeps working).
- iOS (Swift Testing, `ContentClientTests`): the four tests in Step 4. The cache-name test is the guard for the `feat/ios-read-like` 8-char keys.
- Not covered by automation (note in the PR/report): the real 304 round trip against production after the web deploy. After deploy the operator can check: `curl -sI https://aidr.today/api/week/<recent-week> | rg -i etag`.

## Done criteria

- [ ] `pnpm --filter @aidr/web test -- api-etag story-errors week-errors etag api-contract` exits 0; `check-types` and biome lint exit 0
- [ ] `rg -n "withEtag" apps/web/src/routes/api/story.\$id.ts apps/web/src/routes/api/week.\$week.ts` shows an import and a call in each file
- [ ] `rg -n "prefix\(8\)" apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift` returns no matches; `ContentCache.swift` is unchanged (`git diff --stat master -- apps/ios/AIDRKit/Sources/AIDRKit/ContentCache.swift` empty)
- [ ] `verify-aidr-ios drive --no-push` exits 0 on the pushed branch
- [ ] Only in-scope files are modified (`git status`, `git diff --stat master`)
- [ ] Status row updated (or reported missing)

## STOP conditions

Stop and report (do not improvise) if:

- Any "Current state" excerpt does not match the live code, or the drift check shows in-scope changes.
- `git log origin/master --oneline -- apps/ios/AIDRKit/Sources/AIDRKit/ContentClient.swift` shows a newer commit than `0516f2ab` (another lane changed the file; re-read before editing).
- Mocking the story route in Step 2 needs more than `cloudflare:workers`, `story-queries`, and `db` mocks (the handler has changed shape).
- A web or CI check fails twice after a reasonable fix.
- The fix seems to need a change to `ContentKey.fileName`, `APIClient.swift`, or the `getStory` collision rule.
- A Swift test shows `URLProtocol` does not preserve `cachePolicy` (then assert the policy on the request built in `ContentClient.download` another way and report; do not delete the test silently).

## Maintenance notes

- Real-world caveat: Cloudflare may recompress or edge-cache a response; `withEtag` computes the tag over the body before that, and the tag is weak (`W/`), so compression does not break matching. Reviewers should confirm `Vary` and `Cache-Control` pass through `withEtag` unchanged (the helper copies headers).
- `withEtag` buffers the body and hashes it on every request, so it adds CPU per call; the story and week bodies are small. If those routes ever stream or grow large, revisit.
- If `ContentKey.story` is ever keyed by the full id, `feat/ios-read-like` ReadState keys and existing cache files must migrate together; this plan deliberately does not.
- Any new `ContentClient` key kind added later inherits `.reloadIgnoringLocalCacheData`; if a kind is ever meant to be served from `URLCache`, make the policy per key instead.
- Deferred: web-side handling of ambiguous 8-char prefixes (return the candidates or prefer the newest) is not part of this plan; the app now avoids the collision by sending the full id when it has it, but archive pages that only know the 8-char id still 404 on a collision.

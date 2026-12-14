# Plan 011: A signed-in reader's likes on the iPhone are votes on aidr.today, set idempotently through a REST route

Status (2026-12-14, chore/plans-sweep): PARTIAL. Part A shipped: 9936c580 adds an idempotent PUT and GET `/api/votes`. Part B (iOS `LikeSync`) is open; `StoryLikes.swift` is still local only.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md`.
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- apps/web/worker/votes.ts apps/web/src/lib/vote-fn.ts apps/web/src/lib/clerk-auth-fn.ts apps/web/wrangler.toml apps/web/worker/types.ts apps/ios/AIDRKit/Sources/AIDRKit`
> Then confirm both lanes this plan builds on have merged:
> `git log origin/master --oneline -- apps/ios/AIDRKit/Sources/AIDRKit/StoryLikes.swift apps/ios/AIDR/Account`
> Both paths must show commits. If either is empty, STOP: Part B cannot start.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED (writes votes that move `rank_score`)
- **Depends on**: Part A (web) none. Part B (iOS) needs `feat/ios-read-like` (local likes, `StoryLikes`) and `feat/ios-clerk` (sign-in) merged.
- **Category**: direction (owner request: "support like on each new item")
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Why this matters

The `feat/ios-read-like` lane (commit `32edcb16`, not merged at planning time)
adds a heart to Feed pages and the story screen, stored only on the phone.
Its own doc comment (`StoryLikes.swift` on that branch) says: "Votes on
aidr.today need a signed-in account and the app has none, so a like stays
local." Once `feat/ios-clerk` lands, a signed-in reader's like can count on the
site like a web upvote does, and show up on their other devices. Two things in
the web code stop a phone from doing that safely today: votes exist only as
TanStack server functions (an internal `/_serverFn/<id>` path, not an API
contract), and the vote call is a **toggle**, so a retried request (the iOS
client retries timeouts and 5xx, `APIClient.send`) un-likes the story.

## Current state

- `apps/web/src/lib/vote-fn.ts:22-45` — `castStoryVote`, a `createServerFn({ method: "POST" })`, input `{item_id, value: 1 | -1}`, calls `requireClerkUser()` then `applyVote`. `fetchMyVotes` (lines 48-62) takes at most 90 ids. No route under `src/routes/api` exposes either.
- `apps/web/worker/votes.ts:50-55`:

  ```ts
  export function nextVote(
    current: VoteValue | null,
    clicked: VoteValue
  ): VoteValue | null {
    return current === clicked ? null : clicked;
  }
  ```

  `applyVote` (lines 59-116) loads the rank row, reads the existing vote, applies `nextVote`, deletes or upserts `item_votes`, reloads the rank row, and writes `items.rank_score`. `WHERE items.id = ?` is an exact match, so an 8-character id finds nothing ("Story not found").
- `worker/votes.ts:10-12` `isStoryId` accepts 8 to 64 hex characters.
- `listReaderVotes` (`worker/votes.ts` ~124-160) returns `{votes, nets}` for up to 90 ids.
- `src/lib/clerk-auth-fn.ts:39-66` — `requireClerkUser` tries the cookie session, then `Authorization: Bearer <Clerk JWT>` via `verifyClerkToken` (`worker/admin/clerk.ts`).
- Ranking effect (`worker/ranking.ts:107-122`, `voteFactor`): ×1.2 per net vote, capped at 6 net (×2.2). A vote changes `rank_score` only, not the digest or email selection (ALGORITHM.md).
- Rate limits: the only binding is `READ_LIMITER` (`wrangler.toml:73-79`). Nothing limits votes.
- Story id forms on the phone: today's feed uses full 64-character ids; older days use 8-character ids; the read-like lane keys `ReadState` and `StoryLikes` by the 8-character prefix (`ReadState.key`).
- Route and test patterns: `src/routes/api/read.ts` and `src/routes/api/-read.test.ts`; vote tests in `worker/__tests__/votes.test.ts`. Prefix lookup helpers: `idPrefixPredicate`/`idPrefixBinds` used by `getStory` in `src/lib/story-queries.ts:270-295`.

## Commands you will need

| Purpose       | Command                                                                                                           | Expected on success |
| ------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------- |
| Web tests     | `pnpm --filter @aidr/web test -- votes`                                                                           | pass                |
| All web tests | `pnpm --filter @aidr/web test`                                                                                    | pass                |
| Types         | `pnpm --filter @aidr/web check-types`                                                                             | exit 0              |
| Lint          | `pnpm exec biome lint apps/web/worker/votes.ts apps/web/src/routes/api/votes.ts`                                  | exit 0              |
| iOS CI        | `git push -u origin feat/ios-like-sync` then `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push` | exit 0              |

## Scope

**In scope**: `apps/web/worker/votes.ts`, `apps/web/worker/__tests__/votes.test.ts`, `apps/web/src/routes/api/votes.ts` (create) and `-votes.test.ts` (create), `apps/web/wrangler.toml` (`VOTE_LIMITER`), `apps/web/worker/types.ts`; iOS: `apps/ios/AIDRKit/Sources/AIDRKit/LikeSync.swift` (create), `StoryLikes.swift` (only to call the sync hook), `apps/ios/AIDRKitTests/LikeSyncTests.swift` (create), and the one place the like button toggles (find it: `rg -n "toggle\(" apps/ios/AIDR`).

**Out of scope**: `vote-fn.ts` and the web vote UI (keep the toggle for the web); `ranking.ts` and the vote weight; ReadState (read state stays on the phone; see the README "Direction" note); anonymous likes (they stay local — votes need an account so they cannot be stuffed).

## Git workflow

- Part A branch `feat/web-votes-api`; Part B branch `feat/ios-like-sync`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push for CI; no PR, no merge (`pnpm ship` by the operator).

## Steps

### Step 0: Confirm the product rule (record, do not ask)

Rule this plan implements: **a like by a signed-in reader is a +1 vote; taking
the like back clears the vote; a reader's web downvote shows as "not liked" in
the app and the app never sends -1.** This matches the lane's `shownCount`
(it already shows the site's net votes). Write the rule as the first paragraph
of the route's doc comment. If `StoryLikes.swift` on master says likes are
private bookmarks instead, STOP.

### Part A — web

#### Step 1: `setVote`: idempotent desired state

In `worker/votes.ts`, extract the tail of `applyVote` (reload rank row, compute
`rankScoreForRow`, `UPDATE items SET rank_score`) into
`async function recomputeRank(db, itemId, nowMs)`. Add:

```ts
/** Sets one signed-in reader's vote to `desired` (0 clears it). Unlike
 * `applyVote`, sending the same value twice is a no-op, so a retried request
 * from a phone can never undo the reader's choice. */
export async function setVote(
  db: D1Database,
  input: { itemId: string; userId: string; desired: -1 | 0 | 1; nowMs?: number }
): Promise<VoteResult>;
```

`desired = 0` → `DELETE`; otherwise the same `INSERT … ON CONFLICT DO UPDATE`
`applyVote` uses. Same validation and "Story not found" for an unpublished
item. Make `applyVote` call `recomputeRank` too, with no behaviour change.

Tests in `votes.test.ts`: `setVote(1)` twice leaves +1 (the toggle would have
cleared it); `setVote(0)` clears; `setVote(-1)` then `setVote(1)` gives +1;
`applyVote` tests unchanged and green.

**Verify**: `pnpm --filter @aidr/web test -- votes` → pass.

#### Step 2: `/api/votes`

Create `src/routes/api/votes.ts`:

- `PUT` body `{item_id, value}` with `value` in `1 | 0 | -1`. Auth: `Authorization: Bearer` verified with `verifyClerkToken`; none or invalid → 401 `{error:"sign_in_required"}`. Limiter `env.VOTE_LIMITER` keyed on the user id (`limit = 30, period = 60`) → 429. Resolve the id: 64 characters → as is; 8 to 63 → the one published item whose id starts with it (reuse `idPrefixPredicate`/`idPrefixBinds`), 0 or 2+ matches → 404. Call `setVote`. Answer 200 `{item_id: <full id>, my_vote, vote_net}` with `Cache-Control: private, no-store`.
- `GET ?ids=a,b,…` (at most 90, 8-64 hex) → `listReaderVotes` for the full ids the prefixes resolve to; answer `{votes, nets}` keyed by the id **as sent**, `private, no-store`.
- `wrangler.toml`: `[[ratelimits]] name = "VOTE_LIMITER"` with an unused `namespace_id` (`rg -n namespace_id apps/web/wrangler.toml`), `limit = 30`, `period = 60`; `Env`: `VOTE_LIMITER?: RateLimit;`.

Tests in `-votes.test.ts` (pattern `-read.test.ts`; build the fake bearer string from parts at runtime): 401 without a token; 200 and +1 with a valid token (stub `verifyClerkToken`); same PUT twice → still +1; 8-character id resolves; ambiguous prefix → 404; 429 from the fake limiter; GET maps back to the sent ids.

**Verify**: `pnpm --filter @aidr/web test` and `pnpm --filter @aidr/web check-types` → exit 0.

### Part B — iOS (only after both lanes merged)

#### Step 3: `LikeSync`

`@MainActor public final class LikeSync` in AIDRKit with injected `api: APIClient`,
`defaults`, and `bearer: @Sendable () async -> String?` (the Clerk session token
from the account lane; nil when signed out).

- `liked(_ id: String, _ on: Bool)` — record `{id, value: on ? 1 : 0}` in a pending
  list (`aidr.likes.pending`, last write per id wins), then `flush()`.
- `flush()` — no bearer → keep pending. Else `PUT /api/votes` for each pending
  entry (oldest first, stop at the first 429 or network error); drop an entry on
  200 or 404.
- `pull(ids:)` — on sign-in and on foreground when signed in: `GET /api/votes?ids=`
  for the stories on screen (≤ 90); a `+1` the phone does not have becomes a local
  like (through the lane's `StoryLikesStore`); never remove a local like from a pull.
- On first sign-in, enqueue every local like (newest 90) once
  (`aidr.likes.syncedOnce`).

Hook `liked` into the one place the lane toggles a like; hook `pull` and `flush`
into the account lane's sign-in callback and the foreground refresh. Use the
JSON helper `APIClient.jsonRequest` if plan 005 added it; else add the same
helper (`method`, path, Encodable body, optional bearer).

Tests with `StubURLProtocol`: signed out → nothing sent, pending kept; signed in
→ PUT value 1; like then unlike before flush → one PUT value 0; 500 → kept for
later; 404 → dropped; pull adds a remote like, never removes a local one.

**Verify**: CI green on `feat/ios-like-sync`.

## Test plan

Web: `votes.test.ts` (setVote idempotence), `-votes.test.ts` (route). iOS: `LikeSyncTests`. Existing web vote tests and the lane's `StoryLikesTests` stay green.

## Done criteria

- [ ] `pnpm --filter @aidr/web test` and `check-types` exit 0.
- [ ] `git diff master...feat/web-votes-api -- apps/web/src/lib/vote-fn.ts apps/web/worker/ranking.ts` is empty.
- [ ] iOS CI green on `feat/ios-like-sync` (Part B only after the lanes merged).
- [ ] README status row updated (Part A and Part B separately).

## STOP conditions

- Step 0's rule contradicts the merged `StoryLikes` doc comment.
- `applyVote`'s shape differs from the excerpt (another lane changed votes).
- Part B: `feat/ios-read-like` or `feat/ios-clerk` not on master, or the account lane gives no way to read a session token.
- Any change to the vote weight seems needed. A change there needs an EN and VI entry in `apps/web/src/content/releases/algorithm.ts` (AGENTS.md) and is a separate plan.

## Maintenance notes

- New per-user vote rows already follow merges: `worker/ingest/write.ts` (~238-254) and the unmerge plan move `item_votes`; nothing new is needed because this plan adds no table.
- The web keeps the toggle on purpose (a click on an active arrow clears it). If the web ever moves to `/api/votes`, send the desired state there too.
- Votes from the phone are rate-limited per account; a mass of new accounts is not addressed anywhere in the vote path (signup is free). Watch `item_votes` growth after launch.

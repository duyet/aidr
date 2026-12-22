# Plan 004: The Worker sends an APNs push to opted-in iPhones when a Telegram channel posts a trending story

Status (2026-12-14, ecb98a80): OWNER-ONLY. Code merged (1270797a: `worker/push/`, migrations 0088 and 0091, `routes/api/push.devices.ts`); queue blocks on in `wrangler.toml` (the queue `aidr-push` must exist first), probe not run, `PUSH_ENABLED` unset. Operator steps in the README.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md`.
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- apps/web/worker/notify apps/web/worker/workflow.ts apps/web/worker/ingest/mode.ts apps/web/worker/types.ts apps/web/src/lib/trending-posts.ts apps/web/src/server.ts apps/web/wrangler.toml apps/web/migrations apps/web/ALGORITHM.md apps/web/src/routes/privacy.tsx`
> If an in-scope file changed, compare the "Current state" excerpts with the
> live code; on a mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (new table, new route, new queue, outbound calls to Apple; all behind a switch that defaults off)
- **Depends on**: none to build. The first live send needs plan `plans/ios-improve-2026-12/005-apns-ios-registration.md` (a device that registers) and an operator deploy.
- **Category**: direction (owner request: "support notification")
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Why this matters

The iPhone app's trending banner is local: the app learns about a trending
story only when it refreshes (opening the app, or a background refresh iOS
schedules when it likes, often hours apart, never in Low Power Mode). The
banner window is 12 hours (`NotifyMemory.trendingWindow`), so many trending
stories are never announced. The Settings footer already admits it: "These are
not instant push notifications … a banner can arrive late." A server push sent
when the Telegram channel posts the story makes the banner arrive within
minutes, with the same story the channel chose. `apps/ios/DESIGN.md:236` (backend
ask B6) planned this: "Needs a device-token table, a privacy-manifest line, and
no account."

## Current state

**Where a trending post is decided and recorded.** `apps/web/worker/notify/index.ts`
`dispatchStoryNotifications` (line ~1075) loops over `notifiers` (lines 95-100:
`telegramNotifier`, `telegramEnNotifier`, `facebookEnNotifier`, `webhookNotifier`).
For each trending candidate it claims, sends and records (lines ~1310-1349):

```ts
          if (!(await claimDelivery(env, notifier.id, target, story.id))) {
            ...
          }
          const result = await attemptSend(() =>
            notifier.sendStory(env, story)
          );
          ...
          await recordDelivery(env, notifier.id, target, story.id, result);
          await recordStoryPost(env, notifier.id, story.id, story.id, result);
          if (result.ok) sent[notifier.id]++;
```

The outcome lands in the `notifications` table (migration `0014`, keyed
`(channel, item_id)`, `status` `sent|failed|ambiguous|sending|skipped`,
`posted_at` in **milliseconds**).

**What the app already treats as "trending".** `apps/web/src/lib/trending-posts.ts:16-50`
builds `trending_posts` for `/api/feed` from exactly those rows:

```ts
const CHANNEL_LANG = { telegram: "vi", "telegram-en": "en" } as const;
...
        `SELECT n.channel, n.item_id, n.posted_at
         FROM notifications n JOIN items i ON i.id = n.item_id
         WHERE n.channel IN ('telegram', 'telegram-en')
           AND n.status = 'sent'
           AND n.item_id NOT LIKE 'digest:%'
           AND n.posted_at >= ?
         ORDER BY n.posted_at DESC
         LIMIT 200`
```

The iOS local banner (`apps/ios/AIDRKit/Sources/AIDRKit/NotifyContent.swift:40-52`)
reads: title `🔥 Trending` / `🔥 Đang nổi` (plus ` · + N more`), subtitle the
headline, body the plain-text summary, thread `aidr.trending`, and
`userInfo["storyId"] = item.id` (the full id). A push must look the same and use
the same `storyId` key so `NotifyDelegate` opens it unchanged.

**Trigger design (decided here).** Do **not** register an `apns-*` `Notifier`.
Each notifier runs its own gates (rank bar, daily cap, gap, `pickDiverse`) and
could pick a different story from Telegram. The owner asked for a push "when
Telegram posts trending", so a push job is derived from Telegram's `sent` rows,
the same source the app uses.

**Where notify runs.** `apps/web/worker/workflow.ts:390-394`:

```ts
if (!skipUnselectedStep(ctx, "notify")) {
  const notifyResult = await notifyChannels(ctx);
  notified = notifyResult.sent;
  notifyReason = notifyResult.reasons;
}
```

`notifyChannels` is in `worker/ingest/publish.ts:268-293` and returns early in a
dry run (`ctx.mode.dryRun`). Step names are listed in `worker/ingest/mode.ts`
(`"notify"` at line 33) and checked by `skipUnselectedStep` (line 158).

**Why fan-out cannot run inside that step.** `worker/notify/index.ts:80-90`: "Notify
runs last in the hourly Workflow, and the subrequest budget is per Workflow
instance, so fetch, LLM and D1 work earlier in the run can leave it empty."
One APNs request per device would exhaust it. There is no Queue binding today
(`wrangler.toml` has `[[workflows]]`, `[durable_objects]`, `[[ratelimits]]`,
`[[d1_databases]]`, no `[[queues]]`), and no cron triggers
(`wrangler.toml:36`; scheduling is the DO alarm).

**Existing pieces to copy.**

- Route shape: `apps/web/src/routes/api/read.ts` (`createFileRoute("/api/read")({ server: { handlers: { POST } } })`, `resolveEnv(context)`, `NO_STORE` headers, swallow-and-log). Its test is `src/routes/api/-read.test.ts`.
- Rate limit binding: `wrangler.toml:73-79` (`[[ratelimits]] name = "READ_LIMITER" namespace_id = "8220"`, `[ratelimits.simple] limit = 1 period = 60`); typed in `worker/types.ts` as `READ_LIMITER?: RateLimit;`.
- Optional Clerk identity: `worker/admin/clerk.ts` `verifyClerkToken(token, env)` (verifies RS256, `exp`, `nbf`, issuer; returns the payload with `sub` or null).
- D1 integration tests on real SQLite with real migrations: `worker/__tests__/notify-dedup.integration.test.ts:1-60` (`node:sqlite` `DatabaseSync`, a `SqliteD1` shim, migrations read from `apps/web/migrations`).
- Plain text from markdown/HTML: `apps/web/src/lib/plain-text.ts` (has tests).
- Migrations: highest is `0079_yt_state.sql`; `worker/migration-gate.ts` makes deploys require every migration from 0023 up.

**Privacy text that becomes false.** `apps/web/src/routes/privacy.tsx:227-228`:
"The daily reminder is a local notification scheduled on your iPhone. It uses no
push token and no server." (`apps/ios/AppStore/privacy.md` says the same; plan 005
updates that file.)

**Rules from the repo.** `CLAUDE.md`/`AGENTS.md`: read `apps/web/ALGORITHM.md` before
changing notify; English and Vietnamese never fall back to each other; do not
deploy, write remote D1, or sync secrets; build secret-shaped test fixtures from
string parts at runtime (`src/lib/no-secret-literals.test.ts` fails on literals);
add a migration with the next number.

## Commands you will need

| Purpose               | Command                                                                             | Expected on success |
| --------------------- | ----------------------------------------------------------------------------------- | ------------------- |
| Install               | `pnpm install`                                                                      | exit 0              |
| Lint touched files    | `pnpm exec biome lint apps/web/worker/push apps/web/src/routes/api/push.devices.ts` | exit 0              |
| Web tests             | `pnpm --filter @aidr/web test -- push`                                              | all pass            |
| All web tests         | `pnpm --filter @aidr/web test`                                                      | all pass            |
| Types                 | `pnpm --filter @aidr/web check-types`                                               | exit 0              |
| Next migration number | `ls apps/web/migrations                                                             | tail -1`            | `0079_yt_state.sql` (else see STOP) |

## Suggested executor toolkit

- Skills `cloudflare` / `workers-best-practices` for the Queue producer/consumer and `[[queues]]` config; read the current Queues docs (Context7 or developers.cloudflare.com/queues) rather than memory.
- Apple: "Sending notification requests to APNs" and "Establishing a token-based connection to APNs" (developer.apple.com/documentation/usernotifications).

## Scope

**In scope** (create unless noted):

- `apps/web/migrations/0080_push_devices.sql`
- `apps/web/worker/push/devices.ts` — validation, upsert, delete, disable
- `apps/web/worker/push/apns.ts` — ES256 JWT, payload, one-device send, response mapping
- `apps/web/worker/push/jobs.ts` — derive trending jobs from `notifications`, enqueue, the `push` step
- `apps/web/worker/push/consume.ts` — Queue consumer: page devices, send, record
- tests for the above, placed where sibling tests live (`apps/web/worker/__tests__/push-*.test.ts`)
- `apps/web/src/routes/api/push.devices.ts` and `apps/web/src/routes/api/-push.devices.test.ts`
- `apps/web/worker/types.ts` (edit: new optional bindings and secrets)
- `apps/web/worker/workflow.ts`, `apps/web/worker/ingest/mode.ts` (edit: a `push` step after `notify`)
- `apps/web/src/lib/trending-posts.ts` (edit: export the channel→lang map only)
- `apps/web/src/server.ts` (edit: add the `queue` handler to the default export)
- `apps/web/wrangler.toml` (edit: queue producer/consumer, `PUSH_LIMITER`, `PUSH_ENABLED` var default off)
- `apps/web/worker/admin/handlers.ts` (edit: the admin probe in step 9)
- `apps/web/ALGORITHM.md` (edit: §12 Notify, a "Push (APNs)" paragraph)
- `apps/web/src/routes/privacy.tsx` (edit: the iPhone paragraph, EN and VI)
- `docs/decisions/apns-transport.md` (create: the transport decision record, step 9)

**Out of scope**:

- Any Swift (plan 005). `apps/ios/AppStore/**` (plan 005 updates `privacy.md`).
- Edition-ready and weekly pushes (plan `plans/ios-improve-2026-12/012-push-edition-weekly.md`). Build the table and payload so they fit, but enqueue only `trending`.
- The `notifiers` array, trending gates, `claimDelivery` and the rest of `worker/notify/index.ts` — read only.
- Deploying, creating the queue on Cloudflare, applying the migration remotely, setting secrets. These are operator steps listed in step 10.

## Git workflow

- Branch `feat/web-apns-push`. Commits per step, e.g. `feat(web): store iPhone push registrations`, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push the branch. No PR, no merge; the operator lands it with `pnpm ship feat/web-apns-push`.

## Steps

### Step 1: Migration `0080_push_devices.sql`

```sql
-- iPhone push registrations and push jobs. A registration is anonymous: the app
-- makes a random install id, keeps it in the Keychain, and sends it with every
-- change. Only its SHA-256 is stored, so the table cannot be used to act as a
-- device. user_id is set only when the request carried a valid Clerk token.
-- Times are epoch milliseconds, like notifications.posted_at.
CREATE TABLE IF NOT EXISTS push_devices (
  install_hash TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  env TEXT NOT NULL CHECK (env IN ('production', 'sandbox')),
  lang TEXT NOT NULL CHECK (lang IN ('en', 'vi')),
  -- Comma list, subset of trending,edition,weekly. Empty means none: opt-in.
  kinds TEXT NOT NULL DEFAULT '',
  tz TEXT,
  user_id TEXT,
  app_version TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  disabled_at INTEGER,
  disabled_reason TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_push_devices_token ON push_devices(token);
CREATE INDEX IF NOT EXISTS idx_push_devices_active ON push_devices(lang, disabled_at);

-- One row per push the server decided to send, so a retried step or a
-- replayed workflow never sends twice. cursor is the last push_devices rowid
-- done, so a retried page resumes after it.
CREATE TABLE IF NOT EXISTS push_jobs (
  kind TEXT NOT NULL,
  lang TEXT NOT NULL,
  ref TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  cursor INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  finished_at INTEGER,
  PRIMARY KEY (kind, lang, ref)
);
```

**Verify**: `pnpm --filter @aidr/web test -- migration` → pass (the migration-gate and schema tests read the folder).

### Step 2: `worker/push/devices.ts` and its tests

Export:

- `parseRegistration(body: unknown): Registration | { error: string }` — `install_id`: UUID (`/^[0-9a-f-]{36}$/i`); `token`: lowercase hex, even length, 64 to 200 characters (do not hard-code 64: Apple says the length can change); `env`: `production|sandbox`; `lang`: `en|vi`; `kinds`: array, each in `trending|edition|weekly`, deduped; `tz`: optional, at most 64 chars, `/^[A-Za-z0-9_+\-/]+$/`; `app_version`: optional, at most 32 chars.
- `installHash(installId: string): Promise<string>` — SHA-256 hex via `crypto.subtle.digest`.
- `upsertDevice(db, reg, userId: string | null, nowMs)` — `INSERT … ON CONFLICT(install_hash) DO UPDATE` every field and clear `disabled_at`. Before it, `DELETE FROM push_devices WHERE token = ? AND install_hash != ?` (a reinstall gets a new install id with the same token; the unique index would refuse it).
- `deleteDevice(db, installId)`.
- `disableDevice(db, token, reason, nowMs)`.

Tests (vitest, the `SqliteD1` harness from `notify-dedup.integration.test.ts`): valid body accepted; each invalid field refused; upsert twice keeps one row; same token with a new install id replaces the old row; delete removes; disable sets `disabled_at`; `kinds` stored as `trending,weekly`.

**Verify**: `pnpm --filter @aidr/web test -- push` → new tests pass.

### Step 3: `PUT/DELETE /api/push/devices`

Create `src/routes/api/push.devices.ts` (path `/api/push/devices`; check the generated route tree maps a dotted file name the way `subscribe.confirm.ts` maps to `/api/subscribe/confirm`).

- `PUT`: rate-limit with `env.PUSH_LIMITER` keyed on `CF-Connecting-IP`; a missing limiter (tests) allows. Parse JSON with `parseRegistration`. If an `Authorization: Bearer …` header is present, `verifyClerkToken`; invalid → 401 `{error:"invalid_token"}`; valid → `user_id = payload.sub`. Upsert; answer 200 with `Cache-Control: no-store` and the body `{"sending": [...]}`: the kinds from this registration the server actually pushes right now (`["trending"] ∩ kinds` when `PUSH_ENABLED === "true"`, else `[]`). The app uses it to stop posting its own local banner for a kind only when the server really sends it (plan 005). 400 `{error}` on a bad body, 429 when limited, 503 when `env.DB` is missing.
- `DELETE`: body `{install_id}`; same limiter; 204 whether or not a row existed.
- Never echo the token back. Log errors without the token.

Add to `wrangler.toml` next to `READ_LIMITER` (pick an unused `namespace_id`: `rg -n namespace_id apps/web/wrangler.toml`):

```toml
[[ratelimits]]
name = "PUSH_LIMITER"
namespace_id = "8221"

  [ratelimits.simple]
  limit = 10
  period = 60
```

Add `PUSH_LIMITER?: RateLimit;` to `Env` with a doc comment like `READ_LIMITER`'s.

Tests in `src/routes/api/-push.devices.test.ts` modelled on `-read.test.ts`: 200 on a valid PUT with `sending: []` when `PUSH_ENABLED` is unset and `["trending"]` when it is `"true"` and the kinds include it; 400 on a bad token; 401 on a bad bearer (build the fake JWT string from parts at runtime); 429 when the fake limiter refuses; DELETE 204.

**Verify**: `pnpm --filter @aidr/web test -- push.devices` → pass; `pnpm --filter @aidr/web check-types` → exit 0.

### Step 4: `worker/push/apns.ts`: token, payload, send

- `apnsJwt(env, nowMs)`: ES256 JWT, header `{"alg":"ES256","kid": APNS_KEY_ID}`, claims `{"iss": APNS_TEAM_ID, "iat": seconds}`, signed with a key from `crypto.subtle.importKey("pkcs8", der, {name:"ECDSA", namedCurve:"P-256"}, false, ["sign"])` built from the PEM in `APNS_KEY_P8`; sign with `{name:"ECDSA", hash:"SHA-256"}` (WebCrypto returns the raw r||s signature JWS needs). Cache the token in module scope for 40 minutes (Apple refuses a token refreshed more often than every 20 minutes and one older than 60).
- `trendingPayload(item, lang)`: `aps.alert.title` `🔥 Trending` (`en`) / `🔥 Đang nổi` (`vi`), `subtitle` the headline in `lang`, `body` the summary in `lang` through `plain-text.ts` (headline as body and no subtitle when the summary is empty, like `NotifyContent.trending`), `thread-id: "aidr.trending"`, `sound: "default"`, `interruption-level: "active"` (DESIGN.md: never Time Sensitive); top-level `storyId` = full item id and `kind: "trending"`. Return null when the item has no title in `lang` (no fallback across languages).
- `sendToDevice(env, device, payload, transport = fetch)`: `POST https://api.push.apple.com/3/device/<token>` (`https://api.sandbox.push.apple.com` when `env = sandbox`) with headers `authorization: bearer <jwt>`, `apns-topic: <APNS_TOPIC>`, `apns-push-type: alert`, `apns-priority: 10`, `apns-expiration` = now + 6 h in seconds, `apns-collapse-id` = `trending-<first 8 of id>`. Map the answer: 200 → `sent`; 410, or 400 with reason `BadDeviceToken` / `DeviceTokenNotForTopic` → `disable`; 403 with `ExpiredProviderToken` / `InvalidProviderToken` → `auth_error` (also clear the cached JWT); 429 / 5xx / a thrown error → `retry`.
- `type PushTransport = (url: string, init: RequestInit) => Promise<Response>`, defaulting to `fetch`, so tests and a future relay can swap it.

Tests: make an EC P-256 key pair at runtime with `crypto.subtle.generateKey`, export pkcs8 and wrap it as PEM built from string parts; check the JWT has three parts, header and claims decode as above, and the signature verifies with the public key. Payload tests for EN, VI, empty summary, and a VI item with no `title_vi` → null. A response-mapping table test with a fake transport.

**Verify**: `pnpm --filter @aidr/web test -- apns` → pass; `pnpm --filter @aidr/web test -- no-secret-literals` → pass.

### Step 5: `worker/push/jobs.ts`: one job per new Telegram trending post

`enqueueTrendingPushes(env, nowMs)`:

1. Return `{skipped: "disabled"}` unless `env.PUSH_ENABLED === "true"` and `env.PUSH_QUEUE` exists.
2. `INSERT OR IGNORE INTO push_jobs (kind, lang, ref, created_at) SELECT 'trending', CASE n.channel WHEN 'telegram' THEN 'vi' ELSE 'en' END, n.item_id, ? FROM notifications n WHERE n.channel IN ('telegram','telegram-en') AND n.status = 'sent' AND n.item_id NOT LIKE 'digest:%' AND n.posted_at >= ?` with a 2-hour lookback. Export `CHANNEL_LANG` from `trending-posts.ts` and build the CASE from it, so the two never disagree.
3. First run: if `push_jobs` held no row before step 2, mark every inserted row `status='seeded'` and send nothing (the app's own rule: "the first refresh only remembers").
4. Backstop: mark a `queued` job `status='capped'` when its language already has 4 `trending` jobs (any status but `seeded`) created in the last 24 h. Telegram's own cap is `TRENDING_MAX_PER_DAY = 3` (`worker/notify/index.ts`) plus one digest highlight post; 4 is a backstop, not the policy.
5. For each `queued` row: `env.PUSH_QUEUE.send({kind, lang, ref, after: 0})`, then `status='enqueued'`.

`pushStep(ctx)` wraps it in `safeStep(step, "push", …)` like `notifyChannels`, returns early with a `skipped` record in a dry run (`ctx.mode.dryRun`), and records a one-line summary (`enqueued: 2`). A half-configured push (enabled but a key part missing) throws here, like `assertNotifyConfig` does for notifiers.

Wire it after notify in `worker/workflow.ts`:

```ts
if (!skipUnselectedStep(ctx, "push")) {
  await pushStep(ctx);
}
```

Add `"push"` to the step list in `worker/ingest/mode.ts` right after `"notify"`.

Tests (SQLite harness): two `sent` Telegram rows → two jobs, `vi` and `en`; a `digest:%` row and a `failed` row → none; running twice enqueues once; an empty `push_jobs` → seeded, nothing sent; the cap marks the 5th job `capped`; `PUSH_ENABLED` unset → nothing.

**Verify**: `pnpm --filter @aidr/web test -- push` → pass.

### Step 6: Queue consumer `worker/push/consume.ts`

`consumePushBatch(batch, env)`, for each message `{kind, lang, ref, after}`:

1. Load the job; if `status` is `done`, `auth_error`, `capped` or `seeded`, ack.
2. Load the story by full id (`title`, `title_vi`, `summary`, `summary_vi`, `status = 'published'`); build the payload; null → mark the job `done` with 0 sent, ack.
3. Page: `SELECT rowid, token, env FROM push_devices WHERE lang = ? AND disabled_at IS NULL AND instr(',' || kinds || ',', ',' || ? || ',') > 0 AND rowid > ? ORDER BY rowid LIMIT 200`.
4. Send with at most 6 requests in flight (the Workers simultaneous open connection limit). `disable` → `disableDevice`; `retry` → count `failed`; `auth_error` → mark the job `auth_error`, report through `reportDeliveryFailure` (exported from `worker/notify/index.ts`) with `{ channel: "apns", kind: "trending" }`, ack, stop.
5. Update `cursor`, `sent`, `failed`. A full page → `env.PUSH_QUEUE.send({…, after: lastRowid})`; else mark `done` with `finished_at`. Ack.

Export the handler from `src/server.ts`'s default export (it already spreads `worker` and wraps `fetch`):

```ts
  async queue(batch: MessageBatch<PushMessage>, env: Env) {
    await consumePushBatch(batch, env);
  },
```

`wrangler.toml` (confirm the syntax against the current Queues docs):

```toml
[[queues.producers]]
binding = "PUSH_QUEUE"
queue = "aidr-push"

[[queues.consumers]]
queue = "aidr-push"
max_batch_size = 1
max_retries = 3
```

`Env` gains `PUSH_QUEUE?: Queue<PushMessage>`, `PUSH_ENABLED?: string`, `APNS_KEY_P8?: string`, `APNS_KEY_ID?: string`, `APNS_TEAM_ID?: string`, `APNS_TOPIC?: string`, each with a doc comment. Add `PUSH_ENABLED = "false"` and `APNS_TOPIC = "oneni.aidr.app"` to `[vars]`.

Tests with a fake queue and a fake transport: 3 devices (one `vi` opted in, one `vi` opted out, one `en`) → one send for a `vi` job; a 410 disables that device; a full page enqueues the next page with `after`; `auth_error` stops; a retried message resumes after `cursor`.

**Verify**: `pnpm --filter @aidr/web test` → all pass; `pnpm --filter @aidr/web check-types` → exit 0; `pnpm exec biome lint apps/web/worker/push apps/web/src/server.ts` → exit 0.

### Step 7: Docs

- `ALGORITHM.md` §12 Notify: a "Push (APNs)" paragraph: the trigger (Telegram `sent` trending rows, 2 h lookback, seeding on the first run), opt-in kinds, the backstop of 4 per language per 24 h, queue fan-out, token pruning on 410 / BadDeviceToken, the `PUSH_ENABLED` switch, and that `push` is skipped in dry runs. Add `push` to the step list ALGORITHM.md gives for `--steps` (line ~152).
- `privacy.tsx`: replace "It uses no push token and no server." (and the VI twin) with: the alerts you turn on in the app send this iPhone's push token, its language and the kinds you chose to aidr.today; the token is deleted when you turn them off, and dropped when Apple reports it invalid; it is linked to your account only when you are signed in. Keep the local daily reminder sentence.

**Verify**: `rg -n "no push token" apps/web/src/routes/privacy.tsx` → no match.

### Step 8: Full gate

**Verify**: `pnpm --filter @aidr/web test && pnpm --filter @aidr/web check-types && pnpm exec biome lint apps/web` → all exit 0.

### Step 9: Transport decision record and admin probe

APNs accepts only HTTP/2. Cloudflare does not document which HTTP version a
deployed Worker's `fetch` uses to an external origin. Public reports conflict:
some Workers APNs clients report production sends working; one project reports
HTTP/1.1 and lists APNs as unsupported on Workers; local `wrangler dev` has no
HTTP/2, so a local test proves nothing. Create `docs/decisions/apns-transport.md`
with the question, the probe procedure below, an empty "Result" section, and two
fallbacks: (a) a small HTTP/2 relay the Worker calls through the same
`PushTransport` signature (for example a Cloudflare Container), (b) Firebase Cloud
Messaging HTTP v1, which needs the Firebase SDK in the app (a larger iOS change).

Add an admin-only probe, `POST /api/admin/push/probe` with body `{install_id}`,
behind the existing admin auth (find how `src/routes/api/admin.$.ts` routes to
`worker/admin/handlers.ts` and add a handler there). It sends one "AI;DR test"
push to that device and returns APNs's HTTP status, `apns-id` and reason, never
the token.

**Verify**: `pnpm --filter @aidr/web test -- admin` → pass.

### Step 10: Operator hand-off (do not do these yourself)

Write these into your report and the README status row, in order:

1. `npx wrangler queues create aidr-push` on the account in `apps/web/wrangler.toml`.
2. Apply migration 0080 to remote D1 the usual way (the deploy gate requires it).
3. Create an APNs auth key (Certificates, Identifiers & Profiles, Keys, "Apple Push Notifications service"); set Worker secrets `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID` with `pnpm sync-env` (`scripts/sync-env.ts` may need the three names added).
4. Deploy with `PUSH_ENABLED = "false"`; register a TestFlight phone (plan 005); call the probe; write the result into `docs/decisions/apns-transport.md`.
5. If the probe answered 200 and the phone showed the banner, set `PUSH_ENABLED = "true"` and deploy.

## Test plan

New tests: device validation and upsert (step 2), the route (step 3), JWT, payload and response mapping (step 4), job derivation, seeding and the cap (step 5), consumer paging, pruning, auth stop and resume (step 6), the admin probe (step 9). Patterns: `worker/__tests__/notify-dedup.integration.test.ts` (SQLite + migrations), `src/routes/api/-read.test.ts` (route). The full suite stays green.

## Done criteria

- [ ] `pnpm --filter @aidr/web test` exit 0, including the new push tests.
- [ ] `pnpm --filter @aidr/web check-types` exit 0; `pnpm exec biome lint apps/web` exit 0.
- [ ] `ls apps/web/migrations | tail -1` → `0080_push_devices.sql` (or the next free number, reported).
- [ ] `rg -n 'PUSH_ENABLED = "false"' apps/web/wrangler.toml` → 1 hit.
- [ ] `git diff master...HEAD -- apps/web/worker/notify/index.ts` is empty (the notifiers and gates are untouched).
- [ ] `docs/decisions/apns-transport.md` exists with an empty Result section.
- [ ] README status row updated with the operator steps.

## STOP conditions

- `ls apps/web/migrations | tail -1` is not `0079_yt_state.sql`: use the next free number and report it; STOP only if two files would share a number.
- `trending-posts.ts`'s filter or the `notifications` columns differ from the excerpts.
- The Queue handler cannot be added to `src/server.ts`'s default export without changing how TanStack Start builds the Worker. Report; do not restructure the entry.
- Any step seems to need a deploy, a Cloudflare resource, a remote D1 write or a secret.
- A test seems to need a real `.p8` key or a real device token.

## Maintenance notes

- Edition-ready and weekly pushes (plan 012) add `kind` `edition` / `weekly` rows with their own trigger; the table and consumer stay.
- If Telegram's trending gates change, pushes follow. If a Telegram channel is turned off, its language gets no trending push: intended (the push mirrors the channel).
- Review: the token never appears in logs or responses; `install_id` is hashed; `kinds` defaults to empty (opt-in); the first-run seeding guard.
- When the Clerk lane lands, the Clerk webhook (`src/routes/api/webhooks.clerk.ts`) should null `push_devices.user_id` for a deleted user.
- Scale: one queue message per 200 devices; at 10,000 devices a trending push is 50 messages and 10,000 subrequests spread across consumer invocations.

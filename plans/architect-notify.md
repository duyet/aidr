# Architect: notify delivery result (PLAN.md Boundary 2, unit C4)

Status (2026-12-14, ecb98a80): DONE. `worker/notify/types.ts:38-43` tagged `SendResult`; `telegram.ts:107,115` `FallbackReason`; `scripts/review/post.ts:420` formats the records.

Goal: a send outcome is one tagged value, and a Telegram fallback reason is a record, with every user-visible effect unchanged (HTTP answers, posts sent, `notifications` and `notify_posts` rows, alert text, the `telegram_story_fallback` log line).

## Current shape

`SendResult` (`worker/notify/types.ts`) is `{ ok, messageId?, error?, ambiguous?, quiet?, budgetExhausted?, withheld?, post? }`. The flags are exclusive in practice but nothing enforces it, and each reader re-derives the outcome:

- `recordDelivery` (`index.ts`): `budgetExhausted` first (attempts 0), then `ok ? sent : ambiguous ? ambiguous : failed`.
- Digest, highlight, trending and `forceSendDigest` branch on `withheld`, `budgetExhausted`, `ok`, `ambiguous`, `quiet` in different orders.
- `telegram.ts` `sendStory` labels the alert `ok` / `ambiguous` / else, returns early on `ambiguous || budgetExhausted`.
- Outside notify: `admin/handlers.ts` (`edit.ok`, `sent.ok`, `sent.ambiguous`), `scripts/caption-eval.ts` (`result.ok`).

Telegram fallback reasons are a `string[]` built by hand at about a dozen push sites, then read back with `startsWith("photo:")`, `startsWith("preview:")`, `startsWith("video:plan_failed")` and `includes("media guard:")`. `resolveStoryMedia().dropped` is the same kind of string (`reason@host`).

## Target types

```ts
// types.ts
export type SendResult =
  | { status: "sent"; messageId: string; post?: StoryPost; error?: string }
  | { status: "rejected"; error: string }
  | { status: "unknown"; error: string; quiet?: true }
  | { status: "deferred"; error: string }
  | { status: "withheld"; error: string };

// telegram.ts
export interface FallbackReason {
  code: string;
  host?: string;
  detail?: string;
}
export function fallbackReasonText(reason: FallbackReason): string;
```

- `error` keeps one name on every variant because it is what `recordDelivery` writes to `last_error`. On `sent` it is the note a send carries (`fallback ok: …`, `highlight after …`), so `{ ...result, error }` note appends stay one line.
- `messageId` is required on `sent`. Telegram can produce `""` (no `message_id` in the answer); that stays `""`, and `recordStoryPost` keeps its truthiness check.
- Row status is a table: `sent → sent`, `unknown → ambiguous`, `rejected → failed`, `withheld → failed`; `deferred` keeps its own insert (attempts 0, no bump on conflict).
- Facebook `ENGAGEMENT_BAIT` and `TERMINAL_CODES` are definite refusals that are `ambiguous` today (never retried, labelled "outcome unknown"). They map to `unknown` to keep the row status and the no-retry rule. The name is a wart, not changed here.
- `quiet` exists only on `unknown` and still drives the info level.
- `forceSendDigest` keeps its own catch: a thrown send is `rejected` even for a subrequest error (`attemptSend` makes that `deferred`).
- `TelegramResponse` (transport) keeps its flags. Only `sendFailure` maps it to a `SendResult`.
- `prepareStoryPost` keeps `{ withheld: string }`: admin and scripts read it, and it is not a send result.

Fallback text: `code[:detail][@host]`, except `sendVideo` and `sendMediaGroup(video)`, logged `code@host:detail` (#1143 put the host first so a cut alert keeps it). The video album joins its hosts with `,` in album order, the photo album with `+` deduped; `host` holds that joined text. The predicates become `code.startsWith("photo:")`, `code.startsWith("preview:")`, `code === "video:plan_failed"`, `detail?.includes("media guard:")`. The last is equivalent to the old whole-string `includes` because codes are fixed and hosts are hostnames.

## Migration steps

1. Characterization tests on the current code: `recordDelivery` row per outcome (status, attempts, message_id, last_error); a 429 after a photo rejection still alerts "not posted" and carries no note; the `telegram_story_fallback` line keeps key order `event, story, reasons, delivered` with a host-first reason; `video:host_rejected@host`.
2. `SendResult` union: types, every producer (telegram, facebook, webhook, threads), every reader (index, posted-events), the two out-of-scope readers (admin handlers, caption-eval) in the same commit so the tree type-checks, and test inputs. Expected strings and rows in tests do not change.
3. Fallback records: `FallbackReason` and `fallbackReasonText` in `telegram.ts`, `resolveStoryMedia().dropped` as records, `scripts/review/post.ts` formats them. A table test maps each push site's record to its old string.

## Left out

- `downloadPhoto` (`telegram-photo-upload.ts`) still returns `{ ok: false, reason, budgetExhausted? }`. One caller, one flag.
- C4's email question (whether a thrown `mail/send.ts` send may have been delivered) is outside `worker/notify`.
- The `forceSendDigest` throw path has no test: provoking a throw from inside a real notifier's `sendDigest` needs a fault the harness does not have.

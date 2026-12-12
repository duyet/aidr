# Email contributions (submit@aidr.today)

Status: implemented in code, not deployed. Owner steps at the end.

Signed-in readers can contribute by email: forward a news link, reply to a
digest or an acknowledgement with a fix, or write a comment. Mail is accepted
only from an address that belongs to an AI;DR account.

## Architecture (owner decision)

```
sender MTA ─▶ Cloudflare Email Routing (submit@aidr.today)
                 │ rule: Send to a Worker
                 ▼
     aidr-email Worker (apps/email, its own package + wrangler.toml)
       size cap → loop guard → From = envelope → Cloudflare auth result
       → account lookup → parse minimal fields → INSERT inbound_emails
       (shared `aidr` D1; no LLM, no review, no outgoing mail)
                 │
                 ▼  every ingest run (30 min)
     aidr Worker (apps/web), pipeline step `inbound-email`
       pending rows → submitStory / submitSuggestion / comment
       → mark processed → acknowledgement from notes@ (send binding)
       → review-suggestions / review-submissions judge them in the same run
```

- `apps/email` is a separate workspace package (`@aidr/email`) with one
  dependency, `postal-mime`. It shares only the D1 database with
  `apps/web`; migrations stay in `apps/web/migrations`.
- The email Worker cannot do more than write a row. Everything that touches
  the feed or sends mail happens in the existing pipeline, through the same
  functions as the web forms.
- The cost is latency: a contribution is acted on at the next ingest run
  (every 30 minutes), not in seconds.

## Sender validation (apps/email)

Every check fails closed, and the email Worker sends nothing back, so there is no backscatter. Only oversize mail (over 1 MiB) is rejected at SMTP time, so the sending server tells the sender. The checks run in order in `src/intake.ts` (`loop.ts`, `auth.ts`, `identity.ts`, `body.ts`) and are tested in `apps/email/test/intake.test.ts`. The reasons behind them:

- **From must equal the envelope sender.** Forwarding services that rewrite the envelope (SRS) are not supported in v1.
- **Authentication is read from `Authentication-Results`, not trusted from Email Routing.** Routing rejects mail that fails both SPF and DKIM, but `gmail.com` publishes `p=none`, so anyone can DKIM-sign with their own domain and put a Gmail address in `From:`. The check reads Cloudflare's authserv-id only above the first `Received:` line, because every relay prepends one and a header the sender wrote sits below it, and it requires a pass aligned with the From domain. No such header means ignore.
- **Identity is one live verified account.** The address must match exactly one live `clerk_users.email` with `email_verified = 1`, or an address in `clerk_verified_emails` for exactly one live account. Duplicates are ambiguous and ignored.
- **Ignored mail leaves almost nothing.** It becomes a row with the reason and a 16-character sender hash, and no address, subject or text, capped at 200 an hour so a flood cannot fill D1.

## Processing (apps/web, step `inbound-email`)

The step runs after `qa-translations` and before `review-suggestions`, so new rows are reviewed in the same run. A dry run only classifies the pending batch. Each run claims up to 25 rows with a conditional `pending` to `processing` UPDATE, so two runs never handle one row, and stale claims return to `pending` after an hour. The rules are fixed, with no LLM (`worker/email-intake/classify.ts`, tested in `email-intake.test.ts`): a story reference plus own text becomes a suggestion, a forward with exactly one link or a new message that is one link becomes a submission, and anything else stays a comment for the owner to read. A processed row drops the sender address immediately.

### Acknowledgement

The step sends it from `notes@aidr.today` to the stored, validated address, never to a `Reply-To` the sender chose. It sets `Reply-To: submit@aidr.today`, `In-Reply-To`/`References` to the user's `Message-ID`, and `Auto-Submitted: auto-replied`. A responder that ignores `Auto-Submitted` can loop at most 20 times a day (the per-user cap). Echoed text is HTML-escaped and cut to 300 characters. Verdicts are not mailed: they show on `/contribute`.

### Digest Reply-To

`SubscriberMail.replyTo` (`worker/mail/send.ts`). Subscriber mail
(digest, confirm, welcome, campaigns) sends `Reply-To: submit@aidr.today`
unless `EMAIL_REPLY_TO` overrides it. Acks use the same address.

## Extra addresses

`/contribute` lists the addresses Clerk has verified and adds more through Clerk's own email code flow, then re-reads the account so the email Worker accepts the address without waiting for the webhook. If Clerk cannot be reached, the webhook or `POST /api/admin/clerk-sync` rewrites the table later. There is no second confirmation mail, and the `contributor_emails` table from 0040 stays unused.

## Prompt injection

The email Worker makes no LLM call and only writes `pending` rows. The step
makes no LLM call and never sets a status beyond `pending` on what it
creates. Text reaches a model only through the existing review gates
(`buildSubmissionReviewPrompt` with `escapePromptPayload`; the suggestion
fidelity + safety gate, which can only lower ratings, and the output guard).
Commands in a body ("approve", "ignore previous instructions") are plain
text. Field and story selection are fixed rules, never a model.

## Privacy and retention

- Raw MIME is never stored or logged. The email Worker logs only
  `inbound-email pending|ignored <reason>`.
- Pending rows hold the fields above. Processed rows drop the address
  immediately and the text unless it is a comment.
- The step purges each run: ignored rows after 30 days, comment text after
  90 days, all rows after 365 days.
- Verified addresses are replaced from Clerk on each account upsert. A
  soft-deleted account no longer matches, because the lookup joins
  `clerk_users.deleted_at IS NULL`.

## Deploy

1. Apply the migration: `pnpm --filter @aidr/web d1:migrate`
   (`0040_email_contributions.sql`, then `0041_clerk_verified_emails.sql`)
   before the web deploy (the Clerk upsert writes `email_verified` and
   replaces `clerk_verified_emails`), then run `POST /api/admin/clerk-sync`
   once so existing accounts get their verified addresses.
2. Deploy `aidr` (CI on push to master). It must be live before mail arrives
   so the `inbound-email` step exists, though rows simply wait otherwise.
3. Deploy the email Worker: `pnpm --filter @aidr/email deploy`
   (`wrangler deploy`, config `apps/email/wrangler.toml`, Worker
   `aidr-email`, D1 binding `DB` to `aidr`). No secrets.
4. CI follow-up (not built): a job in `.github/workflows/` that runs on
   changes under `apps/email/**` → `pnpm install --frozen-lockfile`,
   `pnpm --filter @aidr/email test`, `pnpm --filter @aidr/email check-types`,
   then `pnpm --filter @aidr/email deploy` with the same
   `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` secrets the web deploy
   uses (token needs Workers Scripts:Edit; D1 is bound, not written, at
   deploy).

## Owner steps (manual, not applied)

1. Email Routing for aidr.today: Dashboard → aidr.today → Email → Email
   Routing → enable (adds MX `route1/2/3.mx.cloudflare.net` and an SPF TXT
   on the apex). Check first that no other inbound mail provider holds the
   apex MX. Email Sending (`send_email`) does not need these and coexists.
   CLI: `pnpm exec wrangler email routing enable aidr.today`.
2. Routing rule: Email Routing → Routing rules → Create: custom address
   `submit@aidr.today`, action "Send to a Worker", Worker `aidr-email`.
   For `submit+<id>@` story addresses also enable Settings → Subaddressing;
   without it the subject marker and story links still work.
3. Send one real message from Gmail and one from a custom domain, then
   `pnpm exec wrangler tail aidr-email`. Check the raw headers: Cloudflare
   must write a plain `Authentication-Results` header above its first
   `Received:` line, with an authserv-id matching `CLOUDFLARE_AUTHSERV` in
   `apps/email/src/auth.ts`. If it uses another id, writes it below
   `Received:`, or only writes `ARC-Authentication-Results`, every message is
   ignored as `unauthenticated` (fail closed) until `auth.ts` is adjusted.
   `SELECT status, reason, COUNT(*) FROM inbound_emails GROUP BY 1, 2`
   shows the outcomes.

## Owner decisions

1. Account emails count only when Clerk marks them verified (stored as
   `clerk_users.email_verified`).
2. SRS forwarders (envelope differs from header From) are ignored in v1.
3. Subscriber mail and acks use `Reply-To: submit@aidr.today`
   (`EMAIL_REPLY_TO` overrides the digest).
4. No admin UI for comments now. Verdicts are not mailed back; they show on
   `/contribute`.

## Follow-ups

- `src/components/system/RunWorkflowGraph.tsx` groups pipeline steps for the
  /data graph; `inbound-email` is not in a group yet.
- CI job for `apps/email` (see Deploy).

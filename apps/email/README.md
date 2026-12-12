# @aidr/email

Email Worker (`aidr-email`) for `submit@aidr.today`. Cloudflare Email Routing hands each message to `email()` in `src/index.ts`, which checks the sender, parses a few fields and inserts one row into `inbound_emails` in the shared `aidr` D1 database. It sends no mail and calls no LLM. The `inbound-email` step of the ingest workflow in `apps/web` turns stored rows into submissions and suggestions. Design and owner steps: [`docs/decisions/email-contributions.md`](../../docs/decisions/email-contributions.md).

- The routing rule (`submit@aidr.today` to this Worker) lives in the Cloudflare dashboard, not in `wrangler.toml`.
- Every check fails closed. Never log an address, subject or body.
- The `inbound_emails` table and its migrations belong to `apps/web/migrations`, not to this package.

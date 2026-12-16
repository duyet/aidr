---

name: aidr-ops
description: Validate, sync, and deploy aidr.today (AI;DR) secrets and Worker config. Use before any `pnpm sync-env`, `deploy`, or Clerk/admin-credential change, and when sign-in, the signup count, or the Clerk webhook misbehave. Catches mixed Clerk instances, expired Cloudflare tokens, and missing Worker secrets before they reach production.
---

# aidr-ops

**Run `preflight` before any write to production.** Every command is gated behind it, and it exits non-zero when something is wrong. It never prints a secret value — only `abcd…wxyz` masks.

```bash
.agents/skills/aidr-ops/bin/aidr-ops preflight   # read-only, no writes
.agents/skills/aidr-ops/bin/aidr-ops sync        # preflight, then push secrets to the Worker
.agents/skills/aidr-ops/bin/aidr-ops deploy      # preflight, then deploy
.agents/skills/aidr-ops/bin/aidr-ops verify      # read-only live probes
```

Preflight checks Cloudflare auth, the Clerk key pair, the required Worker secrets and three live probes (Clerk handshake, webhook, signup mirror). Its output names each failing check.

## Repo-specific facts this encodes

These look like mistakes but are **correct** here. Do not "fix" them:

- **A publishable key decoding to `clerk.aidr.today` is intentional.** That CNAME is broken by Cloudflare Error 1014, which is exactly why `worker/clerk-proxy.ts` proxies the Frontend API to `frontend-api.clerk.dev`. See Clerk's "proxy FAPI" guide.
- **`CLERK_PUBLISHABLE_KEY` may be absent.** `scripts/sync-env.ts` aliases it from `VITE_CLERK_PUBLISHABLE_KEY`; they are one key. Only flag it if both exist and _disagree_.
- **A `200` from `/__clerk/v1/environment` is correct**, not an error. That is the proxy liveness probe.

## Traps

- **`sync-env` never passes `.env.local` into the child environment.** `scripts/sync-env.ts` spawns `cf workers secrets bulk-edit` with `env: process.env`, so a token that lives only in `.env.local` is invisible to it. `aidr-ops sync` exports `CLOUDFLARE_API_TOKEN` for the child process to work around this.
- **Some API keys take a comma-separated chain.** `ANYROUTER_API_KEY`, `FIRECRAWL_API_KEY`, `AA_API_KEY`, `GITHUB_ALERT_TOKEN` and `CF_ANALYTICS_API_TOKEN` may hold `key1,key2` with no spaces needed; `sync-env` pushes the whole value as one secret. A call moves to the next key on 401, 402, 403 or 429 only. Never put two accounts' tokens in `TELEGRAM_BOT_TOKEN`, a Facebook, Threads or YouTube token, or `CLERK_SECRET_KEY`: those name one account and are not chains. Keys in a `GITHUB_ALERT_TOKEN` chain must all act as the same GitHub user. See "API key chains" in `apps/web/ALGORITHM.md`.
- **`AA_API_KEY` is optional.** It is the Artificial Analysis key for the model-benchmarks ingest step (`apps/web/worker/model-benchmarks`). `sync-env` pushes it only when `.env.local` holds a value, and an unset or empty key leaves the AA source off with no error. The Epoch AI source needs no key.
- **`cf migrate` is untested past a scratch copy.** There, cf 1.0.0 kept the Workflow and Durable Object bindings, but nothing was built or deployed with it (cf 1.0.0-beta.5 dropped them). Keep `wrangler.toml` and `wrangler deploy`. Use `cf` for D1 (`cf d1 query` / `cf d1 migrations`) and secrets.
- **The deploy gate is fail-closed.** A missing `CLERK_WEBHOOK_SECRET` fails `deploy-web.yml` at "Smoke — /api/webhooks/clerk configured", on purpose. Push the secret before merging anything that relies on it.
- **Merging to `master` deploys to production** (`deploy-web.yml`). Every web PR is a release.
- **Registering the Clerk webhook endpoint does not backfill history.** The endpoint (`https://aidr.today/api/webhooks/clerk`, events `user.created`/`user.updated`/`user.deleted`) only delivers _future_ signups. Existing accounts still need `POST /api/admin/clerk-sync`.

## Restoring a signup count

The mirror reads `unconfigured` (not a fabricated `0`) until a row lands. Two ways to populate:

```bash
# Option A — shared secret (needs the Worker's NEWS_ADMIN_TOKEN)
curl -X POST -H "Authorization: Bearer $NEWS_ADMIN_TOKEN" \
  https://aidr.today/api/admin/clerk-sync

# Option B — sign in to Clerk as an admin and use the sync button on /data
```

`checkAdminAuth` (`worker/admin/auth.ts`) accepts either the `NEWS_ADMIN_TOKEN` **or** a Clerk session JWT belonging to an admin user, so option B needs no token. The backfill caps at 20 pages × 100 = 2000 accounts and only upserts — it will not soft-delete accounts missing from Clerk.

## Escalation

If `preflight` fails on `cloudflare-auth`, a fresh token needs **Account → Workers Scripts → Edit**. Secrets already set in the dashboard can be re-set to rotate them, but values saved as encrypted secrets cannot be read back.

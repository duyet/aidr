# CLAUDE.md

aidr / AI;DR monorepo — Cloudflare **Workers** (not Pages) at https://aidr.today.

## Before changing the pipeline

Read [`apps/web/ALGORITHM.md`](apps/web/ALGORITHM.md) before changing ingest, ranking, prompts, admin/MCP, or notify surfaces. The scheduler starts a run every 30 minutes, with a 25-minute coalesce (`INGEST_MIN_INTERVAL_MS`). One run consumes sources, ranks items, writes `tldr_snapshots`, then publishes that edition to email, Telegram, and the English Facebook Page (`facebook-en`). Language columns do not fall back to each other (`worker/digest/edition.ts`).

Changes to ranking, scoring, clustering, prompts or a model chain (`*_MODEL` vars in `apps/web/wrangler.toml`, `worker/llm`, ALGORITHM.md) add an EN and VI entry to `apps/web/src/content/releases/algorithm.ts` in the same PR. It is the "How stories are picked" log on /release (/changelog redirects there). `algorithm.test.ts` fails when a chain model id is named in no entry.

Telegram Instant View contract and manual checklist: [`docs/decisions/telegram-instant-view.md`](docs/decisions/telegram-instant-view.md).

## Releases

After user-visible website changes ship, run the aidr-release flow: release page plus release film (Opus). Never merge website, extension, or email release-please PRs. The iOS exception is in [`AGENTS.md`](AGENTS.md): merge `chore(ios): release 0.1.x` when there is enough for testers. Skill `.agents/skills/aidr-release/`.

## Deploy

- Worker name: `aidr` (`apps/web/wrangler.toml`)
- Deploy: `pnpm --filter @aidr/web deploy` or `pnpm run cf:deploy:prod`. D1 and Worker secrets use the `cf` CLI. `wrangler deploy` still uploads the Worker: `cf migrate` drops Workflow and Durable Object bindings, which the 30-minute ingest needs. That was verified on cf 1.0.0-beta.5. `apps/web` now pins beta.14, so recheck before you rely on it or change it. Config stays `apps/web/wrangler.toml`.
- Secrets: `pnpm sync-env` (GitHub Actions + Worker) — see `scripts/sync-env.ts`
- Account / zone IDs: `apps/web/wrangler.toml` + Cloudflare dashboard (not in env docs)

## Local

```bash
pnpm install
cp .env.example .env.local
pnpm --filter @aidr/web dev
```

With no Clerk keys the dev server skips Clerk and pages render signed out. README "Local development" covers dev keys, the local D1 schema, and the mixed-instance trap when the root `.env.local` holds live keys.

## Verify

Narrowest first: `pnpm exec biome lint <path>`, then `pnpm --filter @aidr/web test` / `check-types`. Root: `pnpm run lint`, `pnpm run test`, `pnpm run check-types`.

Build secret-shaped test fixtures (API keys, JWTs, PEM headers, tokens) at runtime from string parts; `apps/web/src/lib/no-secret-literals.test.ts` fails `pnpm test` on any tracked literal.

Live public surfaces: `.agents/skills/verify-aidr/bin/verify-aidr doctor` then `drive <feature>` (skill `.agents/skills/verify-aidr/`).

Audit production or dry-run pipeline steps (no email/Telegram): `pnpm --filter @aidr/web agent audit` / `run --steps tldr --wait` — see `apps/web/scripts/aidr-agent.ts` and ALGORITHM.md "Dry runs".

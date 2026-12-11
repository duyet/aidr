# AGENTS.md

AI;DR (aidr.today) monorepo. A Cloudflare Worker ingests AI news every 30 minutes, ranks it, and publishes one edition in English and Vietnamese. This file routes you. The details live in the linked files.

## Read first

| If you change | Read |
|---|---|
| Ingest, ranking, prompts, admin or MCP, notify | [`apps/web/ALGORITHM.md`](apps/web/ALGORITHM.md) |
| Deploy, secrets, D1, `cf` versus `wrangler` | [`CLAUDE.md`](CLAUDE.md) and the `aidr-ops` skill |
| Telegram message format | [`docs/decisions/telegram-instant-view.md`](docs/decisions/telegram-instant-view.md) |
| Anything else, or an unknown area | [`README.md`](README.md) |

## Where things are

| Path | What it is | Notes |
|---|---|---|
| [`apps/web`](apps/web/README.md) | Site, API, ingest workflow (`@aidr/web`) | Worker entry `src/server.ts`, pipeline in `worker/` |
| [`apps/extension`](apps/extension/README.md) | Chrome new-tab extension | Plain JS, no bundler |
| [`apps/email`](apps/email/README.md) | Email Worker for `submit@aidr.today` | Writes one D1 row, sends nothing |
| [`packages/ui`](packages/ui/README.md), [`packages/libs`](packages/libs/README.md) | Shared UI and helpers | Imported as source |
| [`.agents/skills`](.agents/skills/README.md) | Repo skills, indexed by task | `.claude`, `.cursor`, and `.devin` link to it |
| [`plans`](plans/README.md) | Self-contained plans for other agents | |

## Commands

Run the narrowest check first.

```bash
pnpm install
pnpm exec biome lint <path>             # lint only what you touched
pnpm --filter @aidr/web test            # vitest over worker/ and src/
pnpm --filter @aidr/web check-types
pnpm run validate                       # everything, including a build
pnpm dev                                # http://localhost:3014
```

## Rules that bite

- Ship in batches, not one PR per change: lanes commit to a branch with no PR, then `pnpm ship <branch>...` merges them, checks the combined diff once and pushes master once. Master pushes deploy through CI (`deploy-web.yml`), so a local deploy is only for a hotfix.
- Do not deploy, write to remote D1, or sync secrets unless the task says so. The `aidr-ops` and `aidr-validate` skills give the safe order.
- Never merge release-please PRs for the website, the extension, or email (`chore(web):`, `chore(extension):`, `chore(email):`, `chore(main): release`). A human does.
- The iOS release is the exception. When master has a feature or a fix a tester would notice since the last `ios-v*` tag, and iOS CI for that work is green, merge `chore(ios): release 0.1.x`. That writes the changelog, tags `ios-v0.1.x`, and sends one TestFlight build. Skip a release that is only CI, chores, or docs. Do not cut one for every push.
- After user-visible website changes ship, run the aidr-release flow: release page plus release film (Opus). Do not merge the website release PR yourself.
- Build secret-shaped test fixtures from string parts at runtime. `no-secret-literals.test.ts` fails on any tracked literal.
- Add a migration to `apps/web/migrations` with the next number. The deploy gate requires every file from `0023` up.
- English and Vietnamese columns never fall back to each other. The one exception is `/changelog`, its feed and its OG image: English only for every reader (owner decision), so write no Vietnamese for it. `/release` and `algorithm.ts` stay bilingual.
- Changes to ranking, scoring, clustering, prompts or a model chain (`*_MODEL` vars in `apps/web/wrangler.toml`, `worker/llm`, `apps/web/ALGORITHM.md`) add an EN and VI entry to `apps/web/src/content/releases/algorithm.ts` in the same PR. It shows on /release and on the /changelog timeline. `algorithm.test.ts` fails when a chain model id is named in no entry.
- Prove a change on the real surface with `.agents/skills/verify-aidr/bin/verify-aidr`, not only with unit tests.

## ui-sdk

Before using ui-sdk, follow the ui-sdk skill if it is installed, and read `node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading, and read `rendering.md` next to it.

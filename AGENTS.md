# AGENTS.md

AI;DR (aidr.today): a Cloudflare Worker (not Pages) ingests AI news every 30 minutes, ranks it, and publishes one edition in English and Vietnamese. Layout and local setup: [`README.md`](README.md).

## Read first

| If you change                                  | Read                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| Ingest, ranking, prompts, admin or MCP, notify | [`apps/web/ALGORITHM.md`](apps/web/ALGORITHM.md)                                     |
| Deploy, secrets, D1, `cf` versus `wrangler`    | the `aidr-ops` skill                                                                 |
| Telegram message format                        | [`docs/decisions/telegram-instant-view.md`](docs/decisions/telegram-instant-view.md) |

## Where things are

- [`apps/web`](apps/web/README.md): site, API, ingest workflow (`@aidr/web`). Worker entry `src/server.ts`, pipeline in `worker/`.
- [`apps/ios`](apps/ios/README.md): iPhone app (SwiftUI, XcodeGen). Builds only on CI (`ios.yml`); prove it with the `verify-aidr-ios` skill.
- [`apps/extension`](apps/extension/README.md): Chrome new-tab extension, plain JS.
- [`apps/email`](apps/email/README.md): Email Worker for `submit@aidr.today`.
- [`packages/ui`](packages/ui/README.md), [`packages/libs`](packages/libs/README.md): shared UI and helpers, imported as source.
- [`.agents/skills`](.agents/skills/README.md): repo skills; `.claude`, `.cursor` and `.devin` link to it.
- [`plans`](plans/README.md): self-contained plans for other agents.

## Commands

Run the narrowest check first.

```bash
pnpm exec biome lint <path>             # lint only what you touched
pnpm --filter @aidr/web test            # vitest over worker/ and src/
pnpm --filter @aidr/web check-types
pnpm run validate                       # everything, including a build
pnpm dev                                # http://localhost:3014
```

## Rules that bite

- Ship in batches: lanes commit to a branch with no PR, then `pnpm ship <branch>...` merges them, checks the combined diff once and pushes master once. A master push deploys through CI, so a local deploy is only for a hotfix.
- Do not deploy, write to remote D1, or sync secrets unless the task says so. The `aidr-ops` and `aidr-validate` skills give the safe order.
- Add a migration to `apps/web/migrations` with the next number. `check:migration-order` and the deploy gate refuse a gap or a duplicate.
- Agents merge release-please PRs (owner, 2026-12-28): the website, the extension, email and iOS. Merge one when CI for the released code is green, there is something new to release, and the PR changes only version files and changelogs. Pass the head you checked with `--match-head-commit`, never `--auto`.
- iOS also needs a change a tester would see: merge `chore(ios): release 0.1.x` when master has a feature or fix a tester would notice since the last `ios-v*` tag and iOS CI for it is green. Skip one that is only CI, chores or docs.
- After TestFlight, `.github/workflows/ios-review-gate.yml` waits 30 minutes. No tester feedback in that window submits the build for App Store review. Feedback, or a version already with Apple, holds it. The check runs every 15 minutes and never withdraws. Only a manual run with `replace_waiting=true` may withdraw a version still `WAITING_FOR_REVIEW` for under 24 hours and submit the newer build.
- After user-visible website changes ship, run the `aidr-release` flow: release page plus release film (Opus).
- English and Vietnamese columns never fall back to each other (`worker/digest/edition.ts`). The one exception is `/changelog`, its feed and its OG image: English only for every reader (owner decision).
- A change to ranking, scoring, clustering, prompts or a model chain (`*_MODEL` in `apps/web/wrangler.toml`, `worker/llm`) adds an EN and VI entry to `apps/web/src/content/releases/algorithm.ts` in the same PR.
- Run tests only for API and core changes (owner, 2026-12-23): `worker/`, `src/routes/api`, ranking, data, auth, migrations and shared logic. A UI change (layout, style, copy) needs lint, types and a look at the page, no test run or new tests. Web and iOS alike; required CI checks still have to pass before a merge.
- Prove a change on the real surface with `.agents/skills/verify-aidr/bin/verify-aidr` (`doctor`, then `drive <feature>`), not only with unit tests. `pnpm --filter @aidr/web agent audit` checks production or a dry run with no email or Telegram.

## ui-sdk

Before using ui-sdk, read `node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading and read `rendering.md` next to it.

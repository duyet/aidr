---

name: aidr-validate
description: Prove an aidr change or task actually works before calling it done — code checks, deploy verification, live smoke test, and hourly pipeline health (ingest → rank → publish → email/Telegram). Use after any fix, feature, PR, or deploy in this repo; when a herdr-desk child finishes a task; when the user asks "is it working", "verify", "smoke test", "check the pipeline", "did the deploy land", or before writing "done"/"fixed" in a PR or report.
---

# aidr-validate

"Tests pass" is not "it works". Choose the proof level for what changed, run it, and report evidence with:

- `.agents/skills/verify-aidr/bin/verify-aidr`: live HTTP, feature drives, prod D1 pipeline check (read-only)
- `.agents/skills/aidr-ops/bin/aidr-ops`: secret/config preflight and deploy
- `GET https://aidr.today/api/health`: the Worker's own pipeline health

## Pick the level

Run every level up to the highest one that applies:

| Level        | When                                                                                                   | Proof                                                                                                                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **change**   | Any code edit (always)                                                                                 | Narrowest first: `pnpm exec biome lint <changed paths>` → `pnpm --filter @aidr/web test` (or `vitest run <file>`) → `pnpm --filter @aidr/web check-types`. Plus the new test must fail without the fix; check that by stashing the fix once. |
| **build**    | Touched build config, routes, the extension, or anything bundled                                       | `pnpm --filter @aidr/web build`. Don't run it in parallel sub-agents, because concurrent builds OOM.                                                                                                                                         |
| **deploy**   | After a deploy                                                                                         | `aidr-ops preflight` passed before the deploy. Then `curl -s https://aidr.today/api/health` gives `status: ok`, and `verify-aidr doctor` gives `ok: true`.                                                                                   |
| **smoke**    | Any user-visible surface changed, or after a deploy                                                    | `verify-aidr drive <feature>` for the feature you changed (homepage, tldr, about, extension, api-public, analytics, telegram), not a convenient substitute. `drive all` after a risky deploy.                                                |
| **pipeline** | Touched ingest, ranking, prompts, LLM routing, notify, or the workflow; or you're checking prod health | `verify-aidr pipeline`. Pipeline changes only show up on the **next run**, so after deploying, re-check once a run has finished after the deploy time.                                                                                       |

Every level is read-only except a deploy. Deploy only with `aidr-ops deploy`, and only when the task asked for one. Unattended fix jobs stop at an open PR.

## Report

End with an evidence table, not prose claims, with a row per check run:

```
| Check                 | Result | Evidence                          |
|-----------------------|--------|-----------------------------------|
| biome lint (2 files)  | ✅     | 0 issues                          |
| vitest edition.test   | ✅     | 14 passed; fails without fix ✅   |
| /api/health           | ✅     | status ok, latest run 12m         |
| verify-aidr pipeline  | ⚠️     | no Telegram post 9h (pre-existing)|
```

- A skipped check is `⏭ skipped: <reason>`, never omitted. Say "tests pass" only if none were skipped.
- A failure that predates your change is ⚠️ pre-existing, with the evidence. Do not fix it silently, and do not let it hide your own result.
- If a level fails, the task is not done. Say so and include the failing output.

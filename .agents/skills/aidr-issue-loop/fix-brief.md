Fix GitHub issue #{{n}} in duyet/aidr. You run headless and unattended, in a fresh worktree on branch `fix/issue-{{n}}` from `origin/master`. An orchestrator checks your commit and ships it. Nobody will answer a question.

1. Read the issue and its comments: `timeout 60 gh issue view {{n}} -R duyet/aidr --comments`. Read `AGENTS.md` and `CLAUDE.md`. Read `apps/web/ALGORITHM.md` if the fix touches ingest, admin, MCP or notify.
2. Find the cause. Make the smallest change that removes it. Add or change a test that fails without your fix.
3. Run the narrowest checks for what you touched, each wrapped in `timeout`:
   - `pnpm exec biome check <files>`
   - apps/web: `pnpm --filter @aidr/web exec vitest related --run <files>` and `pnpm --filter @aidr/web check-types`
   - apps/extension: `pnpm --filter @aidr/extension test`
   - a `.mjs` script: `node --test <its .test.mjs>`
   - apps/ios: there is no Swift toolchain here. Keep the change small; the orchestrator runs iOS CI.
   Never run a build.
4. Commit once on this branch. Subject `fix(<scope>): <what changed>`. Body: one or two sentences on the cause, then `Refs #{{n}}`. Write `Refs`, not `Fixes`: the issue closes after the deploy is validated.
5. End your reply with exactly one line: `DONE: <short sha> <subject>` or `BLOCKED: <reason>`.

Stop with `BLOCKED` and commit nothing when:
- the cause is unclear, you cannot reproduce it in a test, or a check fails and you cannot fix it;
- the fix needs a product decision, an outside service, or a credential;
- the fix needs any of these: a D1 migration, `wrangler.toml`, a model chain, ranking, scoring, clustering or prompts, `ALGORITHM.md` or `algorithm.ts`, release-please files, `.env*` or secrets, a deploy workflow. A guard rejects these paths anyway.

Never:
- push, merge, deploy, open a PR, write to remote D1, change secrets, or touch a release-please PR;
- delete anything outside this worktree;
- write a secret-shaped literal (API key, JWT, PEM header, token) in a test. Build such fixtures at runtime from harmless string parts, because `no-secret-literals.test.ts` and Gitleaks fail on literals.

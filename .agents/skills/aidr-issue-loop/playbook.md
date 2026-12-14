# aidr issue loop (herdr-desk job `local:issue-loop`)

You run unattended. Read `.agents/skills/aidr-issue-loop/SKILL.md` and follow its **Run** section exactly: intake → triage → claim → fix (headless Claude, at most 3, two at a time) → extra checks → ship one fix at a time with `pnpm ship`, revert on red CI or a failed smoke → close each validated issue with its commit → clean up → one notify.

Step 0 comes first, once a day (below). Write `changes.md` in the run folder with the summary from the skill's **Report** section. If intake filed nothing and the queue had nothing ready, write `no issue-loop work` and send no notification.

## Step 0: daily code review of master

Do this before the skill's step 1, and only once per UTC day. The marker is `~/.cache/aidr-issue-loop/last-review`, which holds the date of the last review. If it holds today's date, skip to step 1.

1. `git fetch origin master`, then the range: `BASE=$(git rev-list -1 --before='24 hours ago' origin/master)`, diff `$BASE..origin/master`. If it is empty, write the date in the marker and go on.
2. Run `/code-review medium $BASE..origin/master`. Keep only real correctness findings: a bug a reader or the ingest would hit, or a broken rule from AGENTS.md. Drop nits and anything that already predates the range.
3. File each finding as one issue titled `[review <sha7>/<file>] <finding in one line>`. `<sha7>` is the first 7 characters of the commit that introduced it and `<file>` is its path with no spaces. The slash keeps the key one token, so the intake dedupe reads it (`fingerprint` in `issue-loop.mjs`).
4. Dedupe before filing: `gh issue list -R duyet/aidr --state all --search '"[review <sha7>/<file>]" in:title' --json number,title`. An open or closed issue with the same key means skip: a closed one is the owner's answer.
5. Label the issue `bug`. Leave triage to step 2 of the skill: a finding is `auto-fix` only when that step's rules say so, otherwise `needs-owner`.
6. Write today's date in the marker, add the count to `changes.md`, and include it in the single notice at the end.

A failed `/code-review` goes in `changes.md`. Leave the marker unchanged so the next run retries, and do not fail the run.

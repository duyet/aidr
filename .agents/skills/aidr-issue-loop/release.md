# aidr release (herdr-desk job `local:release`)

You run unattended once a day. The work is one command that spends no tokens:

```bash
DRY_RUN=<value> node .agents/skills/aidr-issue-loop/scripts/issue-loop.mjs release
```

`<value>` is the `DRY_RUN=` value in this job's rules (`extra` in `.herdr-desk.json`). Use that value, whatever else you think. It prints JSON:

- `ios`: `{tag, merge, reason, merged}`. The script merges the open `chore(ios): release` PR only when ios.yml is green on master and a `feat`, `fix` or `perf` (ios) commit exists since the last `ios-v*` tag. That merge writes the changelog, tags `ios-v0.1.x` and sends one TestFlight build (AGENTS.md, "Rules that bite"). With `DRY_RUN=1` it merges nothing, and `merged` is false.
- `web.missingPages`: `web-v*` tags newer than the newest page in `apps/web/src/content/releases`.

## What you do with it

1. Put the JSON in `changes.md`, with the run date.
2. If `ios.merged` is true: `gh run list -R duyet/aidr --workflow ios.yml --limit 3`, then one notice: `node .agents/skills/aidr-issue-loop/scripts/issue-loop.mjs notify "iOS release PR merged; ios.yml is building <tag>"`.
3. If `web.missingPages` is not empty and today is Monday: one notice that names the tags and says the release page and film are the next step (skill `aidr-release-notes`, then `aidr-release`). Do not write the pages in this job.
4. On Mondays also list the open release-please PRs that wait for the owner: `gh pr list -R duyet/aidr --state open --search 'chore release in:title' --json number,title`, excluding `chore(ios)`. Add them to the same notice.

If nothing merged and it is not Monday, write `no release work` and send nothing.

## Never

- Merge, approve, update or rebase any PR yourself. The script has one merge path and it refuses every PR except the iOS release-please PR. The web, extension, email and `chore(main)` release PRs are the owner's.
- Dispatch a workflow, tag, or deploy by hand.

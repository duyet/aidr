# Ship report

`build.mjs` builds one self-contained HTML page from GitHub and this checkout:

- the last 60 runs of `ios.yml` with their unit and UI test counts and failures (from each run's `test-summary` artifact, cached in `~/.cache/aidr-ship-report`),
- the `ios-latest` IPA,
- the performance history in `history.jsonl` on the `ios-metrics` branch,
- each component's `CHANGELOG.md` (written by release-please) and its unreleased `feat`, `fix`, `perf` and `refactor` commits on master.

```bash
node scripts/ship-report/build.mjs --out /tmp/aidr-ship-log.html
```

The page is published as the claude.ai artifact "AI;DR Ship Log"
(https://claude.ai/artifact/AUwgyNEACcRUz5u16iSdAD). Rebuild and publish it to that URL after each
batch of iOS work so the history stays current.

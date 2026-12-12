# Perf budgets

The XCTest perf numbers of `AIDRUITests/PerformanceTests.swift`, the build sizes, and the
budgets in `apps/ios/scripts/perf-budgets.json` that fail `ios.yml` (`apps/ios/perf/README.md`).

## Sub-features

- `perf` job: cold launch, time to first content (Today, Feed, offline), Feed paging, story pager swipe, scroll, story open, journey memory and CPU.
- `report` job, "Perf compare and budgets": the table against the last master record and the median of the last 10, and the budget check.
- History: `history.jsonl` on the orphan `ios-metrics` branch, one record per master build.

## How to get to it (user POV)

- A reader feels it as launch time, the first paint of Feed and Today, and how smoothly Feed pages and stories swipe.
- A developer sees it as a red `report` job on master and a `[ci-failure ios]` issue.

## Driving it with verify-aidr-ios

1. `verify-aidr-ios perf <branch>`: dispatches `ios.yml` on the branch (a push there skips `perf`). It prints the run URL and returns.
2. When the run completes: `verify-aidr-ios perf-compare <run-id>`. Evidence: `evidence/perf-<run-id>/record.json`, `compare.md`.
3. Proof that a fix works: the metric is under its budget **and** below the master median printed in `compare.md` by more than the 20 percent runner noise. One run under budget is not proof; dispatch again if it is close.
4. For a master run, `perf-compare <master run id>` reproduces the CI verdict on this machine (proven on run 48928043445: feedpaging 6.381 s over 5.5 s, exit 1).

## Gotchas

- Dispatches have their own concurrency group, so `perf` never cancels a push run on the same branch, but it takes a macOS runner: stay at three macOS runs at once.
- `feedpaging.cpu_time` read 3.7 to 4.6 s on 2026-12-07..09 and 5.0 to 6.4 s on 2026-12-10..12; cold launch spreads 3.9 to 8.0 s. Raising a budget is the owner's call: report the history, do not edit `perf-budgets.json` to turn a run green.
- `perf-history.py` needs `GITHUB_REPOSITORY` and a token to read the history; the lever sets both from `gh`.

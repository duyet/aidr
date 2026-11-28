# iPhone app performance history

Every master build of `.github/workflows/ios.yml` adds one record to the perf
history, so a slow-down shows up as a step in the numbers.

## Where the numbers live

| What | Where |
|---|---|
| History, one JSON record per master build | `history.jsonl` on the orphan branch `ios-metrics`: <https://raw.githubusercontent.com/duyet/aidr/ios-metrics/history.jsonl> |
| One run's record and the raw XCTest metrics | the `perf-metrics` artifact of any run (`record.json`, `perf-raw.json`) |
| This run against the last one | the run's step summary, a table with the previous master record and the median of the last 10 |

A record is `{sha, run_id, run_number, ref, date, xcode, simulator, metrics: {name: {value, unit, n}}}`.
`value` is the median of the `n` measured iterations. The `ios-metrics` branch
does not trigger the workflow. Feature branches get the artifact and the
summary table, but never write to the history.

`scripts/perf-metrics.py` builds the record, `scripts/perf-history.py` compares
it and appends it (it retries when two master runs push at once).

## Metrics

Names are `perf.<test>.<xctest metric>` for the XCTest ones, `build.*` and
`tests.*` for the facts of the build. Lower is better, except `tests.*_passed`.

| Test in `AIDRUITests/PerformanceTests.swift` | Metric | What it measures |
|---|---|---|
| `testColdLaunch` | `XCTApplicationLaunchMetric(waitUntilResponsive:)` | process launch until the first frame is presented and responsive, 5 launches |
| `testTimeToFirstContentWarm` | `XCTClockMetric` | launch until digest row 1 exists, snapshot on disk, API reachable |
| `testTimeToFirstContentWarmOffline` | `XCTClockMetric` | the same with the API unreachable, so only the snapshot paints |
| `testScroll` | `XCTOSSignpostMetric` scroll deceleration and dragging | two fast swipes up and two down on Today, 5 iterations |
| `testStoryOpenTransition` | `XCTOSSignpostMetric.navigationTransitionMetric` | the push of a digest row into its story, 5 iterations |
| `testJourney` | `XCTMemoryMetric`, `XCTCPUMetric`, `XCTClockMetric` | Today, a story, back, the AI;DR tab, back to Today, 3 iterations |
| (build) | `build.ipa_bytes`, `build.app_binary_bytes` | size of the unsigned IPA and of the `AIDR` binary in the Release archive |
| (build) | `tests.unit_*`, `tests.ui_*`, `tests.perf_*` | passed and failed counts and wall time of each test step |

There is no cold-install time to first content: the app has no launch argument
that clears its snapshot, and a UI test cannot reach the app's container.
"Warm" is the case every real launch after the first one hits.

## How noisy it is

These are **simulator numbers** from a shared `macos-26` runner, in a Debug
build. They are not device numbers and not Release numbers. Expect run-to-run
spread of 10 to 30 percent on time metrics, more on scroll and CPU metrics,
and little on memory and the size facts. Read a trend over several builds, not
one point.

The step summary marks a metric when it is more than 20 percent worse than the
median of the last 10 master records (or than the previous one while there are
fewer than 3). That is a `::warning::`, never a failure. The live site and its
API are part of the run, so network time moves the first-content numbers.

## What the simulator does not report

- `XCTHitchMetric` produces no measurements, so hitches are not measured.
- CPU cycles and instructions retired read zero. `perf-metrics.py` drops them
  and keeps CPU time.

A metric with no measurements never reaches the record. The perf step runs with
`continue-on-error`, so the IPA still publishes when a perf test fails.

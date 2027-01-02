# iPhone app performance history

Every master build of `.github/workflows/ios.yml` adds one record to the perf
history, so a slow-down shows up as a step in the numbers.

## Where the numbers live

| What                                        | Where                                                                                                                        |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| History, one JSON record per master build   | `history.jsonl` on the orphan branch `ios-metrics`: <https://raw.githubusercontent.com/duyet/aidr/ios-metrics/history.jsonl> |
| One run's record and the raw XCTest metrics | the `perf-metrics` artifact of any run (`record.json`, `perf-raw.json`)                                                      |
| This run against the last one               | the run's step summary, a table with the previous master record and the median of the last 10                                |

A record is `{sha, run_id, run_number, ref, date, xcode, simulator, metrics: {name: {value, unit, n}}}`.
`value` is the median of the `n` measured iterations. The `ios-metrics` branch
does not trigger the workflow. Feature branches get the artifact and the
summary table, but never write to the history.

`scripts/perf-metrics.py` builds the record, `scripts/perf-history.py` compares
it, checks the budgets and appends it (it retries when two master runs push at once).

## Metrics

Names are `perf.<test>.<xctest metric>` for the XCTest ones, `build.*` and
`tests.*` for the facts of the build. Lower is better, except `tests.*_passed`.

| Test in `AIDRUITests/PerformanceTests.swift`             | Metric                                              | What it measures                                                                                                                                                                                                            |
| -------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `testColdLaunch`                                         | `XCTApplicationLaunchMetric(waitUntilResponsive:)`  | process launch until the first frame is presented and responsive, 5 launches                                                                                                                                                |
| `testTimeToFirstContentWarm`                             | `XCTClockMetric`                                    | launch until digest row 1 exists, snapshot on disk, API reachable                                                                                                                                                           |
| `testTimeToFirstContentWarmOffline`                      | `XCTClockMetric`                                    | the same with the API unreachable, so only the snapshot paints                                                                                                                                                              |
| `testTimeToFirstContentFeed`                             | `XCTClockMetric`                                    | launch with no tab argument, so on Feed where a reader starts, until the brief cover exists                                                                                                                                 |
| `testStoryPagerSwipe`                                    | `XCTClockMetric`, `XCTCPUMetric`                    | open a story, then two swipes left and two right along the list that opened it, 5 iterations                                                                                                                                |
| `testFeedPaging`                                         | `XCTClockMetric`, `XCTCPUMetric`                    | on the Feed brief, three swipes up and three down, 5 iterations                                                                                                                                                             |
| `testFeedIdle`                                           | `XCTClockMetric`, `XCTCPUMetric`                    | on the Feed brief, 16 s with no input, 3 iterations: the app's own CPU, to read against Feed paging. No budget                                                                                                              |
| `testScroll`                                             | `XCTOSSignpostMetric` scroll dragging               | two fast swipes up and two down on Today, 5 iterations                                                                                                                                                                      |
| `testStoryOpenTransition`                                | `XCTOSSignpostMetric.navigationTransitionMetric`    | the push of a digest row into its story, 5 iterations                                                                                                                                                                       |
| `testJourney`                                            | `XCTMemoryMetric`, `XCTCPUMetric`, `XCTClockMetric` | Today, a story, back, the AI;DR tab, back to Today, 3 iterations                                                                                                                                                            |
| `AIDRKitTests/FeedDecodeBenchmarkTests.testFeedDecode`   | `XCTClockMetric`                                    | decoding `Fixtures/feed-large.json` (831 KB, 385 stories, the live feed of 2026-12-03), 10 iterations. A unit test, so every run measures it                                                                                |
| `AIDRKitTests/PictureLoadBenchmarkTests.testPictureLoad` | `XCTClockMetric`                                    | one 1.4 MB picture through `ImagePipeline` from a stub server (download, cap check, ImageIO shrink), 10 iterations. A unit test, so every run measures it                                                                   |
| (build)                                                  | `build.ipa_bytes`, `build.app_binary_bytes`         | size of the unsigned IPA and of the `AIDR` binary in the Release archive                                                                                                                                                    |
| (build)                                                  | `tests.unit_*`, `tests.ui_*`, `tests.perf_*`        | passed and failed counts and wall time of each test step. `tests.ui_seconds` is wall time across the 3 UI shards (the first start to the last finish, from `scripts/merge-test-results.py`), not the sum of their run times |

There is no cold-install time to first content: the app has no launch argument
that clears its snapshot, and a UI test cannot reach the app's container.
"Warm" is the case every real launch after the first one hits.

Scroll deceleration was dropped: a fling's length is set by the swipe, so it
read 2.43 s on every build and could not show a regression.

## Budgets

`scripts/perf-budgets.json` caps fourteen metrics. The compare step fails the build
when one is over its `max`; the 20 percent comparison above still only warns.

| Metric                                                                                   | Budget           | Measured when set (run 47125240757, 2026-12-03)                                                                                               |
| ---------------------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `build.ipa_bytes`                                                                        | 8,900,000 bytes  | 7,695,196 on run 49343184287 (2026-12-14); was 6,510,731 with the Clerk SDK (run 47350050192) and 7,600,000 until that run went over          |
| `build.app_binary_bytes`                                                                 | 15,500,000 bytes | 13,274,608 with the Clerk sign-in SDK (run 47350050192)                                                                                       |
| `perf.journey.memory_physical_peak`                                                      | 165,000 kB       | 140,843 kB                                                                                                                                    |
| `perf.feeddecode.clock_time_monotonic`                                                   | 0.06 s           | 0.013 to 0.032 s                                                                                                                              |
| `perf.coldlaunch.applicationlaunch_applicationfirstframepresentationresponsive_duration` | 7 s              | 4.7 to 5.7 s (last 8 master runs)                                                                                                             |
| `perf.timetofirstcontentfeed.clock_time_monotonic`                                       | 10 s             | 6.0 to 9.1 s (master reads 8.53 s and 9.09 s)                                                                                                 |
| `perf.timetofirstcontentwarm.clock_time_monotonic`                                       | 12 s             | 6.5 to 8.6 s, then 4.9 to 11.4 s (last 10 master runs, 2026-12-10)                                                                            |
| `perf.timetofirstcontentwarmoffline.clock_time_monotonic`                                | 12 s             | 6.3 to 9.6 s, then 4.7 to 10.3 s (last 10 master runs, 2026-12-10)                                                                            |
| `perf.feedpaging.cpu_time`                                                               | 5.5 s            | 3.85 to 4.44 s (5 green runs, 2026-12-04); 3.5 to 5.86 s in the last 10 master runs, 2026-12-10, so it is over budget on some                 |
| `perf.storypagerswipe.cpu_time`                                                          | 3 s              | 1.24 to 1.97 s (5 green runs, 2026-12-04); 0.91 to 2.77 s (last 10, 2026-12-10)                                                               |
| `perf.pictureload.clock_time_monotonic`                                                  | 0.12 s           | new on 2026-12-10 with the chunked picture download (perf/ios-slim); set before its first CI run, so confirm it against the first few records |
| `perf.journey.cpu_time`                                                                  | 8.5 s            | 3.1 to 6.8 s (last 10 master runs, 2026-12-10)                                                                                                |
| `perf.scroll.ossignpost_scroll_dragging_duration`                                        | 0.2 s            | 0.134 to 0.153 s (last 10 master runs, 2026-12-10)                                                                                            |
| `perf.storyopentransition.ossignpost_navigationtransition_duration`                      | 0.9 s            | 0.53 to 0.72 s (last 10 master runs, 2026-12-10)                                                                                              |

Each budget sits 15 to 20 percent above the measured value for the sizes and
memory, and about twice it for the decode, whose runner noise is larger. The
Feed first-content budget is wider because master runs spread from 6 to 9 s.
The paging budgets cap CPU time, not clock time: Feed paging clock time spread
from 13.6 to 21 s and more on slow runners, while its CPU time stayed within
15 percent. They are simulator Debug numbers; a device Release profile (Time
Profiler and Hitches over Feed paging) is still owed and should reset them.

The perf tests run on master and on dispatches only, so a branch push checks
the two sizes and the two unit benchmarks and lists the journey as not measured.
A budget is raised on purpose, in the same change that needs it, with the reason
in the commit.

## Where the CPU goes

The `perf` job ends with `scripts/profile-app.py`. It runs `AIDRUITests/ProfileTests` (the same swipes as
`testFeedPaging` and `testStoryPagerSwipe`) and samples every thread of the app each millisecond with macOS
`sample`. The step summary and `profile/` in the `part-perf` artifact hold the shares, the app's heaviest frames and
the call graph; `*.sample.txt` is the full graph. Two floors come with it, both from the Settings app: the CPU of the
same swipes, and the wall clock of `launch()`. Launch is also read outside XCTest, from `simctl launch`.

Time spent for XCTest (it reads the screen inside the app's process) is counted once at the top and left out of every
share, because a reader without VoiceOver does not pay for it.

`gh workflow run ios.yml --ref <branch> -f perf_only=true` takes two Macs: the build, then the perf job.

## Old against new

`gh workflow run ios.yml --ref <branch> -f compare="<sha> <sha>"` takes one Mac. It builds each commit in the Release
configuration, then pages Feed on them in turns on one simulator: six rounds, 18 swipes a build in each, every second
round in the opposite order. `compare.md` in the `compare` artifact gives each build's CPU time for a swipe, what it
saved against the one before it and against the first inside each round, and how many rounds it won. Keep a change
when it wins every round, or when its median saving is larger than the range of the differences. `shots/` has the
first four pages of each build, to see that nothing moved. One sample of each build follows.

## Network bytes (by hand)

No CI metric. Launch downloads the feed and the row thumbnails; rerun this to
see what the feed costs on the wire (URLSession sends the same Accept-Encoding):

```bash
curl -s -o /dev/null -w '%{size_download}\n' -H 'Accept-Encoding: gzip, deflate, br' 'https://aidr.today/api/feed?days=3&lang=en'
```

2026-12-10: 148,867 bytes brotli (530,818 raw). A relaunch inside the ETag's
life costs a 304. Row thumbnails are /api/thumb 144-pixel WebP squares.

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

`testColdLaunch` gets one retry, on its own, when the simulator could not launch
the app ("Timed out while launching application via Xcode") or lost a launch's
metric ("Received unexpected number of metrics: 0"). XCTest never fails it for
being slow; the budget does. The record and the test counts take the retry's
result (`scripts/perf-retry.py`), so a launch that fails twice still fails.

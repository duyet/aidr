# AI;DR iPhone verification map

The maintained list of what to prove for `apps/ios`. Each feature file has the
same four sections: `Sub-features`, `How to get to it (user POV)`,
`Driving it with verify-aidr-ios`, `Gotchas`.

| Feature                         | File                                               | Proof                                                                |
| ------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------- |
| Today                           | [today.md](today.md)                               | `today-vi.png`, `today-en.png`                                       |
| Offline cache                   | [offline-cache.md](offline-cache.md)               | `today-offline.png`, `SnapshotStoreTests`                            |
| IPA install with Sideloadly     | [ipa-sideload.md](ipa-sideload.md)                 | `ipa-listing.txt`, then a manual install                             |
| App Store and TestFlight status | [appstore-status.md](appstore-status.md)           | `appstore.json`                                                      |
| TestFlight feedback             | [testflight-feedback.md](testflight-feedback.md)   | `feedback.json`, `comments.md`, screenshots                          |
| App Review demo sign-in         | [demo-signin.md](demo-signin.md)                   | `demo-signin.json`                                                   |
| Perf budgets                    | [perf.md](perf.md)                                 | `perf-<run>/record.json`, `compare.md`                               |
| Logo timeline menu              | [timeline-menu.md](timeline-menu.md)               | `today-timeline-papers-en.png`, `today-timeline-models-en.png`       |
| Topics and Only my topics       | [topics.md](topics.md)                             | `today-topic-sheet-two-topics.png`, `interaction-only-my-topics.png` |
| Paper of the day                | [papers.md](papers.md)                             | `papers-paper-diagram-en.png`, `papers-paper-not-ready-vi.png`       |
| Model releases                  | [models.md](models.md)                             | `papers-models-en.png`                                               |
| App Store screenshots           | [appstore-screenshots.md](appstore-screenshots.md) | `edition-<time>/live-feed.json`, `shots-<run>/` PNGs                 |

## Baseline preconditions

- `verify-aidr-ios doctor` passes.
- The UI journey needs `https://aidr.today/api/feed` to answer from the runner.
  A live outage fails Today; the failure is real, do not stub around it.
- Add a screen: add a UI test that saves an `XCTAttachment` with
  `lifetime = .keepAlways` and a stable `name`, then a feature file here.

# Logo timeline menu

Tapping the logo and name in Today's bar opens a menu that switches Today between three timelines: News (the AI;DR digest), Paper of the day with the earlier picks, and Model releases. The choice is saved in ReaderPrefs and survives a relaunch. Shipped on `feat/ios-fb-modes`; on a master that lacks `apps/ios/AIDR/Today/TimelineMenu.swift` this feature does not exist yet.

## Sub-features

- `timeline-menu`: the bar button, label `AI;DR, News` (en) with the current timeline's title.
- `timeline-news`, `timeline-papers`, `timeline-models`: the three menu rows, selected one has the `isSelected` trait.
- `timeline-persist`: a relaunch opens the last timeline.
- `timeline-masthead`: the name beside the logo reads AI;DR, Paper or Papers, Model or Models.

## How to get to it (user POV)

- Open the app, tap the logo with the chevron at the top left of Today.

## Driving it with verify-aidr-ios

Preconditions:

- `verify-aidr-ios doctor` passes; the run is on a commit that contains `TimelineMenu.swift`.

- **Run.** `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive`. `PapersJourneyTests.testTheLogoMenuSwitchesTodaysTimelineAndARelaunchKeepsIt` launches with `-AIDR_FIXTURE appstore`, asserts `timeline-menu` reads `AI;DR, News`, picks Papers (`paper-title` begins with the newest pick, `paper-archive-1` exists, `topic-menu` is gone), picks Models (`models-header` exists, `digest-row-1` is gone), terminates, relaunches into Models, then back to News.
- **Look.** Read `ios-screenshots/today-timeline-papers-en.png` and `today-timeline-models-en.png`: the masthead changed and no digest rows show.
- **Logic.** `test-summary/unit.json` shows `ReaderPrefsTests` and `TodayModelTests` passed.

## Gotchas

- The journey uses the `appstore` fixture, not the live edition, so the paper title is fixed.
- `savedPrefs` tests reset prefs afterwards; a failed run can leave Models selected on the simulator only.
- The topic button is hidden on Papers and Models because topics narrow the news only.

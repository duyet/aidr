# Topics and "Only my topics"

Readers pick several topics at once. After the top stories, stories about their topics move up; the "Only my topics" switch hides the other stories. The AI;DR brief is the same for everyone. Topics are chosen in the Today topic sheet, in onboarding and in Settings > Interests, and all three share one saved set. Shipped on `feat/ios-fb-modes`.

## Sub-features

- `topics-multi`: `topic-sheet` chips `chip-<topic>` toggle independently; the sheet stays open after a tap.
- `topics-only-mine`: `topic-sheet-only-mine` switch; on its own it hides nothing, with a topic picked it narrows the ranked list.
- `topics-brief`: the digest rows (`digest-row-N`) never change with topics.
- `topics-settings`: `settings-interest-<topic>` and `settings-only-my-topics` show the same choice after a relaunch.
- `topics-onboarding`: `onboarding-interest-<topic>` feed the same set; `for-you-header` marks the moved-up group.
- `topics-empty`: `topics-empty` and `topics-empty-all` when the switch empties the list.
- `topics-button`: `topic-menu` reads `All topics` when none is picked.

## How to get to it (user POV)

- Today, tap the topic button; scroll the sheet for the daily picks.
- Settings > Interests, or the interests step of onboarding.

## Driving it with verify-aidr-ios

Preconditions:

- `verify-aidr-ios doctor` passes; the commit contains `topic-sheet-only-mine` (`feat/ios-fb-modes`).

- **Run.** `verify-aidr-ios drive`. `InteractionTests.testOnlyMyTopicsNarrowsTheListButNotTheBrief` records the brief, switches to the ranked list, flips the switch, proves the count is unchanged, picks topics one at a time until the labels change, then proves the brief count is unchanged and that `All topics` shows every story again.
- **Two topics.** `TodayJourneyTests.testTwoTopicsFromTodaysSheetStayAfterARelaunchAndShowInSettings` picks `chip-models` and `chip-agents`, relaunches, and requires both selected in Settings with `settings-interest-papers` not selected.
- **Onboarding.** `OnboardingJourneyTests` flips the switch and requires no `for-you-header` when every row is the reader's.
- **Look.** Read `ios-screenshots/today-topic-sheet-two-topics.png`, `interaction-only-my-topics.png` and `onboarding-today-only-my-topics.png`.
- **Logic.** `test-summary/unit.json` shows `ReaderPrefsTests` and `TodayModelTests` passed.

## Gotchas

- Compare row counts, not labels: a live refresh can add a mark to a row mid-test.
- Close the sheet before the next tap; a tap during its dismissal opens nothing (`Driver.openTopicSheet`).
- Pull-down sheets scroll: a chip under the medium detent needs `Driver.tap`, which reveals it first.

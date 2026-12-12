# Model releases

A screen listing new AI models grouped into one release per family, organization and day. Each release head shows the family, organization and kind (Open weights or API) and links to a story that covers it. It opens from the topic sheet's daily picks and from the logo menu.

## Sub-features

- `models-screen`, `models-header`, `models-empty`.
- `model-release-<id>`: one element per release; the label carries family, organization and kind.
- `model-release-story-<id>`: opens the story (`story-headline`).
- Entry: `daily-pick-models` in `topic-sheet`, `settings-daily-pick-models`, `timeline-models`.

## How to get to it (user POV)

- Today, topic button, Model releases; or the logo menu, Model releases.

## Driving it with verify-aidr-ios

Preconditions:

- `verify-aidr-ios doctor` passes.

- **Run.** `verify-aidr-ios drive`. `PapersJourneyTests.testTheTopicSheetOpensModelReleasesAndAReleaseOpensItsStory` opens the sheet, taps `daily-pick-models`, waits for `models-header`, finds an "Open weights" and an "API" release, and opens a release's story.
- **Look.** Read `papers-topic-sheet-en.png` (Daily picks row) and `papers-models-en.png` (release heads, newest day first).

## Gotchas

- Fixture data, not live: the releases and dates are the same every run.
- Release heads are single elements; match on the label, not on child text.
- Live parity with `https://aidr.today/api/models` is a web check: `verify-aidr drive models`.

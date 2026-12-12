# Paper of the day

A card on Today opens the paper of the day: title, one-line take, links to the paper and its AI;DR story, a diagram of problem, idea, numbered steps, result and limits, a credit line, and the earlier picks. The card can be closed and stays closed for that day's pick. Vietnamese readers see a "not ready" note, never the English explainer, when no Vietnamese text exists.

## Sub-features

- `paper-card` and `paper-card-close` on Today.
- `paper-screen` with `paper-title`, `paper-tldr`, `paper-open`, `paper-story`, `paper-diagram`, `paper-node-problem|idea|steps|result|limits`, `paper-credit`, `paper-archive-N`.
- `paper-not-ready` (vi) and `paper-empty`.
- Entry from Settings > Interests (`settings-daily-pick-paper`) and from the logo menu (`timeline-papers`).

## How to get to it (user POV)

- Tap the paper card on Today, or choose Paper of the day from the topic sheet, Settings > Interests or the logo menu.

## Driving it with verify-aidr-ios

Preconditions:

- `verify-aidr-ios doctor` passes.

- **Run.** `verify-aidr-ios drive`. `PapersJourneyTests` uses `-AIDR_FIXTURE appstore`: `testTheCardOpensThePaperWithItsDiagramAndEarlierPicks` (steps numbered, an earlier pick opens and Back returns, the story opens), `testClosingTheCardKeepsItClosed`, `testSettingsInterestsOpensThePaperOnToday` (the Today tab is selected), `testAVietnameseReaderSeesNotReadyNeverTheEnglishExplainer`.
- **Look.** Read `papers-today-card-en.png`, `papers-paper-top-en.png`, `papers-paper-diagram-en.png`, `papers-paper-earlier-en.png`, `papers-paper-top-vi.png` and `papers-paper-not-ready-vi.png`. The diagram has five nodes joined in order and the VI not-ready shot has no English paragraph.

## Gotchas

- The fixture's paper and its Vietnamese line are fixed in the test; a change to either is a test edit, not drift.
- `paper-card` hides after a close; launches pass `-aidr.ui.paperCardReset YES` unless the test is about staying closed.
- Several screens carry the same identifiers off to the side; use `Driver.onScreen` or `.firstMatch`.

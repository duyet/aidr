# Timeline menu

The chevron beside the AI;DR logo opens a small panel that links the three timelines: AI;DR news (`/`), Paper of the day (`/papers`) and Model releases (`/models`). The logo itself still goes home.

## Sub-features

- `timeline-chevron`: every timeline page renders the chevron trigger, labeled `Chọn timeline` (vi) or `Choose timeline` (en).
- `timeline-panel`: the panel lists three links and marks the current one with `aria-current="page"`.
- `timeline-pages`: `/`, `/papers` and `/models` answer 200.

## How to get to it (user POV)

- Open `/`, `/papers` or `/models` and click the chevron next to the logo.
- On a phone the same three timelines sit in the bottom bar (Hôm nay, Tuần, Lịch, Model, AI;DR).

## Driving it with verify-aidr

Preconditions:

- `verify-aidr doctor` reports `ok: true`.

- **Chevron on every timeline.** Run `.agents/skills/verify-aidr/bin/verify-aidr drive timeline`. Each of the three pages returns 200 and its saved `timeline-<page>.html` holds the `aria-label` above. Evidence: `timeline-home.html`, `timeline-papers.html`, `timeline-models.html`, `timeline-models-mobile.png`.
- **Panel items.** The panel is client-rendered and closed in server HTML, so the drive cannot see the rows. Open it with a headless browser session, or read `apps/web/src/components/header/TimelineMenu.tsx` for the three hrefs, and report which one you did.

## Gotchas

- Default language is Vietnamese, so the label is `Chọn timeline`; request `?lang=en` for `Choose timeline`.
- A passing `drive timeline` proves the trigger and the routes, not the open panel.
- `track("nav_click", { placement: "timeline_menu" })` fires on a row click; see analytics.md.

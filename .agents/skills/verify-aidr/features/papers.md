# Paper of the day

One AI research paper a day, explained as a diagram: problem, idea, steps, result and limits, in English and Vietnamese. The page is `/papers`, each day is `/papers/<date>`, and `GET /api/papers` returns the newest picks.

## Sub-features

- `papers-page`: `/papers` renders the newest pick (SSR title `Bài báo AI của ngày | AI;DR` in vi).
- `papers-day`: `/papers/<date>` renders one day.
- `papers-api`: `/api/papers?limit=N` returns `papers[]` with `date`, `paper_id`, `title`, `title_vi`, `authors`, `paper_url`, `signals`, `explainer_en`, `explainer_vi`.
- `papers-explainer`: each explainer is `null` or has `tldr`, `problem`, `idea`, `steps[]`, `result`, `limits`. A null one is "not written yet", never the other language.

## How to get to it (user POV)

- Open `/papers`, or choose Paper of the day from the logo chevron.
- Follow `Tin trên AI;DR` to the story, or the arXiv chip to the paper.

## Driving it with verify-aidr

Preconditions:

- `verify-aidr doctor` reports `ok: true`.

- **Page, API and day.** Run `.agents/skills/verify-aidr/bin/verify-aidr drive papers`. `/papers` 200, `/api/papers?limit=3` has the shape above, `/papers/<newest date>` 200. Evidence: `papers.html`, `papers-api.json`, `papers-mobile.png`.
- **Look.** Read `papers-mobile.png` with the Read tool: badge, date, title, authors, arXiv chip, tl;dr, then the problem and idea cards joined by arrows.
- **Language rule.** In `papers-api.json`, an `explainer_vi` of `null` must stay `null`; the page must not show English text in its place.

## Gotchas

- The pick for today can lag the morning ingest; the drive reads the newest row, whatever its date.
- Sections carry the abstract's claims only; do not grade them against the full paper.
- A `null` explainer is a data state, not a failure.

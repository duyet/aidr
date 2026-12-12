# Model releases

A feed of new AI models grouped into one release per family, organization and day, each with the stories that cover it. The page is `/models`, the data is `GET /api/models`, and `/models.xml` is the RSS feed.

## Sub-features

- `models-page`: `/models` renders (SSR title `Model AI mới phát hành | AI;DR` in vi).
- `models-api`: `/api/models` returns `releases[]` with `id`, `family`, `org`, `date`, `kind` (`api` or `open-weight`), `models[]` and `stories[]`.
- `models-rss`: `/models.xml` answers 200 as XML.

## How to get to it (user POV)

- Open `/models`, the Model tab on a phone, or Model releases in the logo chevron panel.
- Subscribe to `/models.xml`.

## Driving it with verify-aidr

Preconditions:

- `verify-aidr doctor` reports `ok: true`.

- **Page, API, RSS.** Run `.agents/skills/verify-aidr/bin/verify-aidr drive models`. Evidence: `models.html`, `models-api.json`, `models-mobile.png`.
- **Look.** Read `models-mobile.png`: release heads with family, organization and kind, newest day first.
- **Days.** `GET /api/models?days=3` narrows the window; `before` pages back.

## Gotchas

- `/api/models` is cached for 5 to 10 minutes; a fresh release can take that long to show.
- The English and Vietnamese story titles never fall back to each other; check `?lang=en` separately.
- Prices and context sizes are the router's, not a claim to grade.

# Explain and More on this

Two additive story fields. `explain` is prepared English and Vietnamese explainer text for a story, and `related` is up to four stories from other days. Explain is dark: it exists only while the Worker var `EXPLAIN_ENABLED` is `"1"`. `related` is always present.

## Sub-features

- `explain-flag`: `GET /api/feed` carries `features.explain` (boolean, true only for `"1"`).
- `explain-story`: `GET /api/story/<id>` has `explain` only while the flag is on; a language with no usable text is `null`.
- `related`: `GET /api/story/<id>` always has `related`, an array of up to 4 with `id`, `title`, `title_vi`, `reason`.

## How to get to it (user POV)

- The iOS app and the story page read these fields; no web control exists yet while the flag is off.
- Call the two APIs directly.

## Driving it with verify-aidr

Preconditions:

- `verify-aidr doctor` reports `ok: true`.

- **Contract.** Run `.agents/skills/verify-aidr/bin/verify-aidr drive explain`. It reads the newest day's first story. Pass: `features.explain` is a boolean, `related` is an array, and `explain` is absent unless the flag is true. Evidence: `explain-story.json`.
- **Flag on.** With `featuresExplain: true`, open `explain-story.json` and check `explain.en` and `explain.vi` are each `null` or text; never copy one into the other.

## Gotchas

- `featuresExplain: false` on live is the expected dark state; report it as such.
- Turning the flag on is a deploy and not part of this skill.
- `/api/story` rejects non-browser User-Agents; the lever sends a Chrome one.

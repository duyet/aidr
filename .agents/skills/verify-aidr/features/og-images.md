# Link preview images

A shared link unfurls with an image: the home card, a story card, or the day card. Telegram, Facebook, X, and Slack fetch these.

## Sub-features

- `og-home` is the `og:image` of `/`.
- `og-story` is the `og:image` of a story permalink.
- `og-day` is `/api/og/date/<date>.png`, also the Telegram and Facebook day image.

## How to get to it (user POV)

- Paste an `aidr.today` link into a chat or social composer.

## Driving it with verify-aidr

Preconditions:

- `verify-aidr doctor` reports `ok: true`.

- **Fetch the three.** Run `.agents/skills/verify-aidr/bin/verify-aidr drive og`. `ok` needs each to answer 200 with an image 1200 pixels wide (home and story are 630 high). The images are saved as `og-home`, `og-story`, and `og-day`.
- **Look.** Read the saved files. A right-sized card can still be blank, clipped, or in the wrong language.
- **Score.** Use the `aidr-card-review` skill to judge the day card and story cards in EN and VI.
- **Telegram Instant View fields.** Run `verify-aidr doctor iv --id <8hex> --lang vi`.

## Gotchas

- A story older than the render window answers 302 to the home card, as do bulk crawlers. The drive uses the newest listed story and a browser User-Agent.
- A card drawn after a failed photo fetch has no picture and stays stored for a week.
- Chats cache previews by URL. A fixed card can still show the old image there.
- The first request for a new card renders and stores it on the live Worker.

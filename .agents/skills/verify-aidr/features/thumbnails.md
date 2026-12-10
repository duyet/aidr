# Feed thumbnails

Story rows show a small square picture. `/api/thumb/<id>` serves a resized WebP from R2, and sends the browser to the publisher's picture when none is stored yet.

## Sub-features

- `thumb-stored` answers 200 `image/webp` with an immutable cache policy.
- `thumb-fallback` answers 302 to the story's own picture on a miss.
- `thumb-owned` answers 404 for a picture the story does not carry, so the route is not an open proxy.

## How to get to it (user POV)

- Open `/` and look at the pictures beside the ranked stories.
- The iPhone app and the extension ask for the same URLs.

## Driving it with verify-aidr

Preconditions:

- `verify-aidr doctor` reports `ok: true`.

- **Homepage pictures.** Run `.agents/skills/verify-aidr/bin/verify-aidr drive thumbs`. It takes the first 3 thumbnail URLs from the homepage HTML. `ok` needs each one to be a stored WebP or a redirect to its own source, at least one stored, and 404 for an unknown source.
- **Missing pictures.** Read `publisherImage` on each fallback row. `false` means the publisher refused this fetch; open the URL in a browser before calling it broken.
- **Render job.** Check `gh run list --workflow render-thumbs.yml -L 3` when most rows are fallbacks.

## Gotchas

- A miss resizes and writes to R2 on the live Worker, as a reader's first view does. Keep the sample small.
- A fallback is the designed answer for a new story. All fallbacks fail the drive on purpose.
- A story with no picture has no thumbnail URL and is not sampled.

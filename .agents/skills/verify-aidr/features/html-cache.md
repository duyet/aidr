# Shared HTML cache

The home, story, day, and week pages are cached in each colo and shared across colos through R2, per language. A reader sees a stored page in the language they asked for, never one rendered for someone else's link or session.

## Sub-features

- `cache-state` stamps each response with `x-aidr-cache`: `HIT`, `STALE`, `R2`, or `MISS`.
- `cache-key` drops tracking parameters, so a shared link and the clean URL are one entry.
- `cache-clean-render` renders a tracked request as the clean page (#1267).
- `cache-purge` drops a story's stored pages after an editorial change.

## How to get to it (user POV)

- Open `/`, `/?lang=vi`, or a story permalink.
- Open the same page from a Telegram or email link, which carries `utm_*`.

## Driving it with verify-aidr

Preconditions:

- `verify-aidr doctor` reports `ok: true`.

- **Tracked then clean.** Run `.agents/skills/verify-aidr/bin/verify-aidr drive html-cache`. For the home page and one story it requests a one-off `utm_campaign`, then the stored entry, then the clean URL. `ok` needs all 200 with an `x-aidr-cache` value, no `Set-Cookie`, no `noindex`, a canonical without `utm_`, and no one-off value in the later bodies.
- **Read what was exercised.** `exercisedStore: true` means the tracked request was a `MISS` and the next read came from a stored entry, which is the #1267 path. With `false` that path was not proven; run the drive again after a few minutes or say so.
- **Purge.** Not driven: it needs an admin write. Cover it with `pnpm --filter @aidr/web exec vitest run src/lib/global-html-cache`.

## Gotchas

- Read `cf-cache-status` before `x-aidr-cache`. The zone's CDN can serve a copy in front of the Worker, and its `x-aidr-cache` is the value from when that copy was stored, so a `MISS` there can be minutes old.
- Do not expect a `MISS` then `HIT` pair. Another reader or colo may have filled the entry already.
- A stored page can outlive a deploy by hours when the story is settled. An old page right after a deploy is not by itself a bug.
- Signed-in requests bypass the cache. This drive is signed out and says nothing about signed-in pages.

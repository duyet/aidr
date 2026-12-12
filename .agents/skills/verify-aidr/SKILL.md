---

name: verify-aidr
description: Drive and prove aidr.today (AI news digest — TL;DR + ranked stories), the Chrome extension package, analytics attribution, and the public Telegram path. Use mid-ship or /poteto-mode when verifying homepage/feed, AI;DR, /about, /extension, channel workflows, GET /api/public or /api/health, story thumbnails, the shared HTML cache, or link preview (OG) images before claiming a public-surface change works.
---

# Verify aidr (aidr.today)

`pnpm test` and `check-types` do not prove the live Worker is healthy. Drive the real surface with the lever, from the repo root. It prints JSON and a non-zero exit means the claim is not verified. `verify-aidr --help` lists every command; `features/README.md` maps each feature to its recipe, and you drive the feature you are claiming, not a convenient substitute.

```bash
V=.agents/skills/verify-aidr/bin/verify-aidr
$V launch            # ping live; --local starts the Worker on port 3014; --base or VERIFY_AIDR_BASE overrides the origin
$V doctor            # read-only; run first whenever anything looks off
$V pipeline          # read-only prod D1 SELECTs: ingest age, Telegram posts, failed notifications, dead LLM chains
$V drive <feature>   # health, homepage, html-cache, thumbs, og, tldr, about, extension, api-public, analytics, telegram, timeline, papers, models, topics, explain, all
$V screenshot --path / --viewport mobile
$V cleanup           # stops only the local PID this lever started
```

- Do not drive an instance whose `doctor` reports `ok: false`. Pipeline warnings fail it too, and a D1 query that cannot run is `skipped` and does not.
- `/api/public` can answer 200 while ingest or Telegram posting is dead, so run `pipeline` after anything that touches ingest, ranking, prompts or notify.
- `launch --local` refuses a taken port 3014. Never attach to a session this run did not start, never `pkill vite`, `workerd` or `chrome`, and never delete the evidence directory.
- Evidence lands in `.agents/skills/verify-aidr/evidence/<run-id>/` (printed as `evidenceDir`, override with `VERIFY_AIDR_EVIDENCE`).
- `screenshot` finds Chrome in this order: `CHROME_BIN`, a real binary at `/opt/google/chrome/chrome`, `/usr/bin/google-chrome-stable`, `/usr/bin/chromium-browser` or `/usr/bin/chromium` (a snap stub is skipped), then the newest Playwright headless shell under `~/.cache/ms-playwright`. Its result names the binary it used.

## Proof standards

- Exercise the live (or launched) HTTP surface and capture the request and the resulting body, not only a screenshot or a unit test.
- An empty digest (`tldr: null`) is live data. Report it, do not invent a UI bug.
- `/api/public` must not leak `summary`, and OPTIONS from `chrome-extension://` must not return HTML.
- The extension package: `pnpm --filter @aidr/extension lint`, `test`, `build`, then `verify` (the browser-backed proof).
- Analytics: `drive analytics`, then inspect the browser event queue for `page_view` and `channel_click`.
- Telegram: `drive telegram` skips real delivery unless credentials are configured. Never print or persist them.

## Doctor IV (Telegram Instant View field gate)

`$V doctor iv --id <8hex> --lang vi|en` is the machine-checkable gate from `docs/decisions/telegram-instant-view.md`. It is read-only and needs no bot token. It does not enable IV, build a `t.me/iv` link, create a template or send anything. The `{rhash-from-editor}` token in its output is a literal placeholder: never paste a made-up `rhash` into this repo and never point it at a production channel. `--image <https url>` also runs the SSRF-checked preflight over a candidate that is not the generated card.

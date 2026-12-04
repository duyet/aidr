---
workflow: product-launch-video
storyboard: no
message: "v0.1.23: AI;DR has an iPhone page, the day's video leads the homepage, and Vietnamese text arrives on time again."
destination: youtube (16:9 video, 9:16 Short), release page hero
aspect: 1920x1080 and 1080x1920 (rendered at 1080p on a low-memory Linux host)
language: en, vi
length: 29.5s
narration: no (music and effects only, as v0.1.18; this lane spends no ElevenLabs quota and touches no secrets)
---

## Intent

The release film for aidr.today v0.1.23 (range `web-v0.1.22..web-v0.1.23`, release-please PR #1192). It reuses the v0.1.18 project with three scenes, each at a station the machine already has. `plateDay` in `film.json` sets the letter on the TL;DR press plate (here ▶ for the day's video).

## Highlights (copy from `apps/web/src/content/releases/v0.1.23.ts`)

| # | Station | Capture | Grounding |
|---|---|---|---|
| 1 | Dispatch web port, three "iOS" chips leave | `/ios` | 414a488, cba0d5f |
| 2 | TL;DR press stamps a ▶ plate | `/date/2026-12-02` (a day with its video) | ddc4e13, 36dd747 |
| 3 | TL;DR press stamps the VI plate | `/?lang=vi` | 7bc5d66 |

Not in the film: /account (needs sign-in to capture), the suggest-form fixes, RSS language fix, title entities, Hugging Face sitemap, confirm mail retry, Telegram picture fallback, story page caching.

## Review status

Not shipped. Without a voice-over the three `vo.*` rows (3 points) score 0, so the rubric tops out at 7/10. The `content.hook` gate fails too, because the first 2 s are the title card. The `style.sound-fresh` gate also fails, because the effects are the launch film's stock whooshes. `motion_report.py` on the English 16:9 cut flags only two music onsets (frames 2 and 116). To ship it: open on scene 1's hero frame, add a voice-over from `videos/brand/voices.json`, swap the effects, then render and review again.

## Build

```bash
export PATH=/usr/lib/jellyfin-ffmpeg:$PATH   # any ffmpeg on PATH
PUPPETEER_CORE=<puppeteer-core entry> CHROME=<chrome binary> node v0.1.23/capture.mjs
node v0.1.23/build.mjs && node v0.1.23/build.mjs --lang vi
cd v0.1.23 && npx --yes hyperframes@0.8.96 render --workers 1 --low-memory-mode --resolution landscape --quality high --output renders/aidr-v0.1.23-en-16x9.mp4
```

The 1080p render of one cut took 1 min 40 s and peaked at about 1 GB RSS.

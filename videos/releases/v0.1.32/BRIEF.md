---

workflow: product-launch-video
storyboard: yes
message: "AI;DR keeps up with the AI day for you: every new paper in one picture, every new model side by side."
destination: youtube (16:9 video, 9:16 Short), release page hero
aspect: 1920x1080 and 1080x1920 (rendered at 1080p on a low-memory Linux host)
language: en, vi
length: about 8 s
narration: yes (house cast, ElevenLabs)
---

## Intent

The release film for aidr.today v0.1.32 (`apps/web/src/content/releases/v0.1.32.ts`, Dec 14 to 31, 2026). It is cut as a TV spot by the rules in `aidr-video` "Script and voice", like v0.1.23: the hook is the hero picture and the first line together, three voice lines of eight words or fewer, one idea, no feature tour.

v0.1.23 failed `content.no-feature-list` in every review round because it covered four changes. This film covers two, under one idea, in parallel lines ("Every new paper... Every new model..."), and the close names the address.

## Shots and grounding

| #   | Shot                                                                                                                                                        | Change                                                                           | Grounding                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------- |
| 1   | `paper`: the Paper of the day page on a phone, opened close on its result chart (the yellow YiMu v1 bar), pulling out to the whole page on "in one picture" | Papers open with a picture; a chart of the main result drawn from quoted numbers | 165c6be2, 6ae74fbc, 73369389 |
| 2   | `models`: the Models list on a phone, pushing in on the rows of new models with their lab logos                                                             | A page for every new model, compare side by side                                 | e7fc075d, 98cd415e, 96e37eb0 |
| 3   | Close: logo, "AI news, papers and models", aidr.today, "What's new, Dec 14 to 31, 2026"                                                                     | Where to read it                                                                 | aidr.today                   |

Both shots are AI;DR's own drawings and lists, with no third-party news photos, so the film is safe to post on YouTube.

## Data

Captures of the live site taken on 2026-12-31 by `capture.mjs`: `/papers/2026-12-31` and `/models`, in English and Vietnamese, at 402x874, 3x (1206x2622, the same shot size as the v0.1.23 iPhone captures, so `build.mjs`, `timeline.js` and `render.sh` are reused unchanged). The paper is "YiMu: Direct Your Avatar in Real Time with Versatile Control", the Paper of the day for Dec 31. No other figure is on screen.

## Build

```bash
export PATH=~/.nvm/versions/node/v22.12.0/bin:/usr/lib/jellyfin-ffmpeg:$PATH
cd videos/releases
PUPPETEER_CORE=<puppeteer-core> CHROME=<chrome> node v0.1.32/capture.mjs   # shots into v0.1.32/capture/ (gitignored)
node v0.1.32/build.mjs && node v0.1.32/build.mjs --lang vi                 # voice (needs ELEVENLABS_API_KEY), mix, captions, 4 projects
v0.1.32/render.sh                                                         # 1080p, one worker, one cut at a time, cover stills
```

## Voice

| #   | EN                               | VI                                   |
| --- | -------------------------------- | ------------------------------------ |
| 1   | Every new paper, in one picture. | Mỗi bài báo mới, gọn trong một hình. |
| 2   | Every new model, side by side.   | Mỗi model mới, đặt cạnh nhau.        |
| 3   | Read it free at AI DR dot today. | Đọc miễn phí tại AI DR chấm today.   |

Hosts come from the house cast, seeded by the version (`build.mjs`).

## Status

Not built yet: the voice needs `ELEVENLABS_API_KEY`, which lives in `apps/web/.env.local`, and that file is hidden from the agent's sandbox. The owner runs the build once with the key loaded; render and review follow.

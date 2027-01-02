---

workflow: product-launch-video
storyboard: yes
message: "AI;DR gives you the story with its numbers, and the rest of it without leaving the page."
destination: youtube (16:9 video, 9:16 Short), release page hero
aspect: 1920x1080 and 1080x1920 (rendered at 1080p on a low-memory Linux host)
language: en, vi
length: about 8 s
narration: yes (house cast, ElevenLabs)
---

## Intent

The release film for aidr.today v0.1.36 (`apps/web/src/content/releases/v0.1.36.ts`): the new home card, live since Jan 2, 2027. It is cut as a TV spot by the rules in `aidr-video` "Script and voice", like v0.1.23 and v0.1.32: the hook is the hero picture and the first line together, three voice lines of eight words or fewer, one idea, no feature tour. View counts, feed views and the reader's own order are on the release page, not in the film.

The card is the picture. There is no phone frame: the story itself fills the colour field, so its text can be read at 1080p and on a phone.

## Shots and grounding

| #   | Shot                                                                                    | Change                                            | Grounding          |
| --- | --------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------ |
| 1   | `grow`: the box of key numbers alone, then the frame grows to the whole story around it | Short headline, summary and key numbers per story | 8b5e75f9, 5732d29e |
| 2   | `open`: the same story opens in place                                                   | Stories open in place                             | 8b5e75f9           |
| 3   | Close: logo, "Today's AI news", aidr.today, "New home page, Jan 2, 2027"                | Where to read it                                  | aidr.today         |

## Data

Both shots are the first story of the live home page on Jan 2, 2027, "code-vad achieves SOTA accuracy with only 18 KiB of C code", taken by `capture.mjs` in English and Vietnamese and cropped to the story. `data/card.json` has the text on screen. The story has no picture, so the film shows no third-party photo. The page opens a story over 280 ms; the film takes 0.75 s, and the camera steps back with it.

## Build

```bash
export PATH=~/.nvm/versions/node/v22.12.0/bin:/usr/lib/jellyfin-ffmpeg:$PATH
cd videos/releases
PUPPETEER_CORE=<puppeteer-core> CHROME=<chrome> node v0.1.36/capture.mjs   # shots into v0.1.36/capture/ (gitignored)
node v0.1.36/build.mjs && node v0.1.36/build.mjs --lang vi                 # voice, mix, captions, 4 projects
v0.1.36/render.sh                                                         # 1080p, one worker, one cut at a time, cover stills
```

With no `ELEVENLABS_API_KEY`, `build.mjs` warns "NOT VOICED" and builds with music, effects and captions only, timed at the target pace. Run it again with the key to add the voice: the cut is timed again to the real read.

## Voice

| #   | EN                                   | VI                                 |
| --- | ------------------------------------ | ---------------------------------- |
| 1   | Today's AI news, with the numbers.   | Tin AI hôm nay, có cả số liệu.     |
| 2   | Read more without losing your place. | Đọc tiếp, không cần rời trang.     |
| 3   | Read it free at AI DR dot today.     | Đọc miễn phí tại AI DR chấm today. |

Hosts come from the house cast, seeded by the version (`build.mjs`).

## Status

Voiced cuts rendered on Jan 2, 2027. The `tempo` and `cut` values in `film.json` bring each take to the target pace. The owner sees the film before anything is uploaded.

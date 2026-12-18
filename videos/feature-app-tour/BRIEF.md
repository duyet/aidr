# AI;DR for iPhone — app tour

A 24-second voiced spot cut from the owner's screen recording of the iPhone app (18 Dec 2026, 19:41).
It shows the daily loop: the day's count, the brief, a story, pull for the next one, the Feed, a heart.
Two cuts: 9:16 (1080x1920) and 16:9 (1920x1080). Same beats and timing.

## Owner direction

- "Cut out not related screen, keep only nice timeline. Can cut, crop, adding text, components, pointer."
- "Adding VO as well (English), motion design, effect, animation."
- A finger pointer is wanted, so the cut shows taps and drags, unlike the house rule against cursor tours.
- Voice, second pass: "less TV show", "keep normal and progression content, less TVC vibe", "introducing
  AI;DR for the iOS", read by ElevenLabs voice `c6SfcYrb2t09NHXiT80T` (Jarnathan). So the script walks
  through the app in order in plain sentences, read calm (stability 0.5, style 0), not the house TVC rules.
  The Today screen holds 1 s longer (2.6 s freeze) so "fifteen" lands while the boxed "15" is on screen.

## Beats (film seconds, 9:16 and 16:9)

| Time      | Picture                                                                  | Voice (Jarnathan)                                                    |
| --------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| 0–2.7     | Ink field, today's headlines rushing up, a count to 128                  | "A hundred and twenty-eight AI stories today."                       |
| 2.7–6.9   | Phone rises into Today's header: 128 underlined, "15 in the brief" boxed | "This is AI;DR for iPhone. It reads them all and gives you fifteen." |
| 6.9–10.0  | Brief scrolls, tap on the Grok 4.8 row, story opens                      | "Tap a story to read it."                                            |
| 10.0–13.0 | Pull up twice: Agent Arena, then Huawei                                  | "Pull up for the next one."                                          |
| 13.0–16.5 | Back, Feed tab, swipe up into the cards                                  | "Or swipe through the Feed."                                         |
| 16.5–19.5 | Heart on the Claude Conjectures card, swipe to Mistral                   | "Like a story with the heart."                                       |
| 19.5–24.0 | Yellow end card, logo, "AI;DR for iPhone", `aidr.today/ios`              | "AI;DR for iPhone is at aidr.today/ios."                             |

Cut from the recording: idle holds, the rest of the Feed list, the Grok 3 wrongful-death card (the cut goes
from the hearted card straight into the swipe past it), and the Mistral story page, which says
"No English AI;DR for this story yet."

## Rebuild

```bash
PY=<python with numpy+opencv> node scripts/plate.mjs   # capture/recording.mp4 -> assets/plate.mp4, data/plate.json
node scripts/voice.mjs                                 # data/script.json -> assets/voice (ElevenLabs, cached)
node scripts/sound.mjs                                 # data/sound.json -> assets/music, assets/sfx (cached)
node scripts/build.mjs portrait                        # index.html + assets/music/bed-film.wav (ducked bed)
npx hyperframes@0.8.181 render . -o renders/app-tour-9x16.mp4 --video-frame-format png --workers 2
bash scripts/master.sh renders/app-tour-9x16.mp4 renders/aidr-app-tour-9x16.mp4
# then the same with landscape / 16x9
```

Every time in `build.mjs` derives from `data/plate.json` and the voice word timings, so a recut of the
plate moves the voice, captions, pointer and ducking with it.

## Checks on the delivered renders

- `freezedetect=n=0.0003:d=0.25`: no static stretch in either cut.
- Loudness after `master.sh`: −14.4 LUFS, true peak −1.7 dBFS, 24.0 s, 720 frames, both cuts.
- The bed ducks about 9 dB under every voice line (−23.4 against −14 between lines).

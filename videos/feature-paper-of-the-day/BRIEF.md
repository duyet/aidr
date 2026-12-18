# Brief: Paper of the day, iPhone feature film

- **What:** a 20 s film introducing Paper of the day in the AI;DR iPhone app. It is cut from the owner's screen recording of 18 Dec 2026. A finger dot shows each tap, cards lift off the screen, and kinetic captions sit on brand marker blocks. There is no voice, only music and effects.
- **Post:** "just added Paper of the day to AI;DR app for … aidr.today/ios".
- **Formats:** two layouts, each laid out for its own frame.
  - 9:16: 1080×1920, captions above the phone.
  - 16:9: 1920×1080, captions in a left column with the phone on the right.
  - Both run at 30 fps and last 20.0 s. Masters are normalized to −14 LUFS with a true peak of −1.5 dBTP.
- **Owner direction:** the owner asked for a cursor, motion design and "super impressive". The repo's video skills were used as reference only; their "no cursor tours / no UI callouts" rules were set aside at the owner's request.
- **Claims:** every caption is in `data/claims.md` with its source. The hook's wall shows real titles from `data/papers.json` (`https://aidr.today/api/papers`).

## Beats (film seconds, 120 BPM)

| Time      | Beat                                                                                                           |
| --------- | -------------------------------------------------------------------------------------------------------------- |
| 0–1.0     | Ink field. A wall of real paper titles streams past. "Too many / AI papers." lands on beats 0 and 0.5.         |
| 1.0–2.0   | Yellow wipe. "NEW" pill, then "Paper of the day", then "One AI paper a day, explained."                        |
| 2.0–17.0  | The phone plate (`assets/plate.mp4`). Each tap is shown by a finger dot with a ring.                           |
| 17.0–20.0 | Yellow end card: logo, "Paper of the day", "Now in AI;DR for iPhone", then a tap on the `aidr.today/ios` pill. |

The phone section runs these steps in order:

1. Tap the logo, then Paper of the day.
2. The One sentence card lifts out.
3. The diagram and the sections scroll by.
4. The Result card lifts out.
5. Earlier papers.
6. Read the paper opens the PDF.
7. Done.
8. The story.
9. Heart.

## Rebuild

```bash
PY=<python with numpy+opencv> node scripts/plate.mjs   # recording -> cleaned plate + data/plate.json
node scripts/sound.mjs                                  # ElevenLabs music + effects (needs ELEVENLABS key in env)
node scripts/build.mjs portrait                         # writes index.html (one root composition at a time)
npx --yes hyperframes@0.8.181 render . -o renders/paper-of-the-day-9x16.mp4 --video-frame-format png
scripts/master.sh renders/paper-of-the-day-9x16.mp4 renders/aidr-paper-of-the-day-9x16.mp4
node scripts/build.mjs landscape                        # then the same render and master steps with 16x9
```

The source recording is `capture/recording.mp4`. It is git-ignored; copy it from the owner's upload. `plate.mjs` does four things:

- It cuts out the notification banner and dead time.
- It speeds up the scrolls.
- It adds the two freeze holds used for the card lifts.
- It paints out the red recording dot. `clean_button.py` then inpaints the AssistiveTouch button away.

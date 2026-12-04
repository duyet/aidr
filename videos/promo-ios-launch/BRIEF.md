# Brief: iPhone app launch film

- **What:** a 27 s TV-style film for AI;DR on iPhone. One idea: AI news never stops, and one ranked edition a day lets you stop. It ends on `aidr.today/ios` for 6 s.
- **Owner direction (2026-12-04):** a launch video for X, YouTube and TikTok; real app UI, real screenshots, device mockups in 3D, kinetic type; an ElevenLabs voice; realistic and professional.
- **Status of the app:** in TestFlight, not on the App Store. The end card says "Now in TestFlight beta" and points to `aidr.today/ios`. Nothing in the film says App Store, shows sign-in, or uses a price word.
- **Output:** 1080p H.264 High, yuv420p, 30 fps, AAC-LC 48 kHz, faststart (the X upload profile). Not 4K: four 4K captures do not fit this host's memory budget alongside other work.
- **Formats:** 16:9 (`index.html`, 1920x1080) for YouTube and X, and 9:16 (`9x16/index.html`, 1080x1920) for TikTok and Shorts. Same beats and audio; each shape has its own layout in `layout()` in `scripts/build.mjs`. In 9:16 all type sits between 220 px from the top and 400 px from the bottom, and 90 px in from the sides.
- **Languages:** English, and a Vietnamese cut (`vi/`, `vi-9x16/`) with its own voice, screens and type. The Vietnamese lines were written from `apps/ios/AppStore/metadata.vi.md`, not translated word for word.
- **Footage:** the App Store fixture screenshots from the `ios-screenshots` workflow (run 47325912662, branch `r3/ios`, 2026-12-04, the 6.9 inch set, 1320x2868). They show neutral sample stories, so no publisher photo or brand is in the film. The "You're all caught up" screen comes from the iOS UI-test screenshots of the same day; it has no story content. `scripts/shots.py` stages them as lossless WebP in `assets/shots/`.
- **Device:** the iPhone is drawn in CSS: 24 stacked slabs for the titanium band, a bezel, the island, a glare strip. It is not an Apple marketing render.
- **Captions:** burned in. Every spoken word of lines 1 to 4 is set on screen as kinetic type and lands on its spoken word (`assets/voice/<lang>/*.words.json`). Line 5 is the end card: the product name and the link. Line 5 spells the brand twice, so it reads at about 2 words a second but 4 syllables a second, the same syllable rate as lines 1 to 4; faster takes dropped the "A" or the "I" of AIDR when transcribed back.
- **Voice:** one announcer per language (`data/script.json`, `data/script.vi.json`). English: Alex, `eleven_multilingual_v2`, commercial settings (style 0.45, stability 0.32). Vietnamese: Đức Huy on `eleven_v3` (lines 4 and 5 on `eleven_flash_v2_5`). `node scripts/pace.mjs <lang>` prints each line's rate and runs the review rubric's voice check. Multilingual v2, the brand default in `videos/brand/voices.json`, does not speak Vietnamese: its takes of these lines transcribed as non-Vietnamese. Every take was transcribed back with ElevenLabs Scribe. No person has listened to either language yet; how each voice says "AIDR" needs the owner's ear.
- **Sound:** all new, generated with ElevenLabs for this film (`assets/sfx/CREDITS.md`, prompts in `data/sound.json`). 120 BPM bed, low-passed under the first shot, thinned under the flash montage so the end card lands as the drop, ducked about 11 dB under the voice. Two hits and two whooshes alternate on the cuts. A sound-only change does not need a new capture: `scripts/mix.mjs` mixes a cut's `<audio>` tags over the rendered picture. Files are mastered to -16 LUFS with a limiter at about -1.5 dBFS by `scripts/master.sh`.
- **Review:** `aidr-video-review`, five rounds by independent reviewers on the English 16:9 cut, 2026-12-04: 4.75, 6.5, 6.75, 8.25, then 8.75/10 with all four TVC gates passing. No reviewer could listen, so half of `vo.natural` stays withheld until a person hears both languages. The 9:16 and Vietnamese cuts share the timeline and were checked from frames by the builder, not by a reviewer. Left open from round 5: the story's "From labwire.news" line half-fades at the bottom of the close pass (8 to 9 s); "9:41" is cut by the top edge for a few frames after the match cut at 9.0 s; the punch-in at 13.5 s carries the phone's right edge out of frame; the ink block behind `/ios` touches the "y" of "today".
- **Claims:** `data/claims.md` maps each spoken and written claim to its source.
- **Not posted anywhere.**

## Rebuild

```bash
python3 -I scripts/shots.py <appstore-screenshots/6.9> <ios ui-test screenshots> assets/shots   # only when a screenshot changes
ELEVENLABS_API_KEY=... node scripts/voice.mjs en && node scripts/voice.mjs vi
ELEVENLABS_API_KEY=... node scripts/sound.mjs     # only when an effect or the track is missing
node scripts/pace.mjs en && node scripts/pace.mjs vi   # voice rate check
node scripts/build.mjs            # writes the four index.html files, the covers and assets/bgm/
npx hyperframes@0.8.181 render -w 2 -q high --resolution landscape -o renders/raw-en-16x9.mp4
(cd 9x16 && npx hyperframes@0.8.181 render -w 2 -q high --resolution portrait -o renders/raw-en-9x16.mp4)   # same for vi/ and vi-9x16/
node scripts/mix.mjs . renders/raw-en-16x9.mp4 renders/aidr-ios-launch-en-16x9.mp4   # the audio tags mixed offline over the picture; same for 9x16, vi, vi-9x16
scripts/master.sh renders/aidr-ios-launch-en-16x9.mp4
node scripts/hits.mjs renders/raw-en-16x9.mp4 8 10 15 17   # where each move peaks, for MOVE in build.mjs
(cd cover && npx hyperframes@0.8.181 snapshot . -o /tmp/cover --at 0.5 --no-end)   # the cover still; same for each cut's cover/
```

A 16:9 render takes about 10 minutes on this host with two workers, a 9:16 one about 15. Render one at a time.

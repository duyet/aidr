# Sound credits

Every effect and the music track were generated for this film with ElevenLabs (`/v1/sound-generation` and `/v1/music`) on the owner's account, 2026-12-04, under that account's plan terms. Prompts are in `data/sound.json`; `scripts/sound.mjs` makes them. None is reused from `promo-chrome-ext` or from the Pixabay pack `aidr-launch-2026` uses.

| File | What it is | Length |
|---|---|---|
| `tick.mp3` | soft glassy tap. The film uses its first 60 ms (`assets/bgm/tap.mp3`, cut by `scripts/build.mjs`): each screen in the flash montage, and "slash" on the end card | 0.5 s |
| `swipe.mp3` | finger swipe on glass: each time a phone screen pages | 0.6 s |
| `thud.mp3`, `thud2.mp3` | the cut hit and a sub thud. Alternate cuts use `assets/bgm/thudb.mp3`, the hit pitched down three semitones over the sub thud (made by `scripts/build.mjs`) | 0.8 s, 0.7 s |
| `whoosh.mp3`, `whoosh2.mp3` | air whoosh on the close pass and the two phones rising; a lighter swish on the wall | 0.9 s, 0.7 s |
| `riser.mp3` | riser into the first cut and into the end card | 2.0 s |
| `drop.mp3` | sub hit on the end card; the film uses its first 0.5 s, faded | 1.5 s |
| `sting.mp3` | logo sting on the end card | 2.5 s |
| `pop.mp3`, `shutter.mp3`, `slam.mp3`, `page.mp3`, `blip.mp3`, `rush.mp3`, `chime.mp3`, `hit2.mp3`, `sting2.mp3`, `swell.mp3` | The later cuts' effects (tour, news, hook), generated 2026-12-05 the same way: a row lifting off the glass, the share card, a phone landing, a page, a switch, the rushing list, the daily edition, the cut hit, the end sting, the swell into the end card | 0.5 to 2.4 s |
| `../music/tour.mp3`, `../music/news.mp3`, `../music/hook.mp3` | One bed per later cut, generated 2026-12-05. Measured with `scripts/beats.mjs`: tour 120 BPM (first beat 0.04 s), news 120 BPM (0.03 s), hook 150 BPM (0.05 s) | 34 s, 28 s, 20 s |
| `../music/track.mp3` | 120 BPM instrumental bed, 32 s generated. Measured with `scripts/beats.mjs`: 120 BPM, first beat 0.04 s in, steady groove for 28 s | 32 s |

# Workflow: one video, start to finish

The `hyperframes` skill owns the build. This page is the AI;DR view of it: the order, the gates, and the problems already hit.

Run every command below from the project folder (`videos/<project>/`) once it exists.

## Steps

| # | Step | Output |
|---|------|--------|
| 1 | Intent and brief. Start from the series spec in `videos/specs/`. | A confirmed brief |
| 2 | `npx hyperframes init "videos/<project>" --non-interactive --example=blank --skill=product-launch-video` (from the repo root) | `hyperframes.json` |
| 3 | Write `BRIEF.md` right after init. Init refuses a non-empty folder. | `BRIEF.md` |
| 4 | `npx hyperframes capture "<URL>" -o ./capture --json` | `capture/` (ignored by git) |
| 5 | Save the day's real headlines and counts. | `data/` |
| 6 | Copy `videos/brand/frame.md` and `videos/brand/assets/fonts/` into the project. | `frame.md`, `assets/fonts/` |
| 7 | Storyboard: one frame per beat. | `STORYBOARD.md` |
| 8 | Audio: music, and narration if the brief has any. | `audio_meta.json` |
| 9 | Visual design: a time-coded shot sequence per frame, written into `STORYBOARD.md`. | Enriched `STORYBOARD.md` |
| 10 | Frames: one sub-agent per frame. | `compositions/frames/NN-*.html` |
| 11 | Assemble. | `index.html` |
| 12 | `npx hyperframes lint`, `npx hyperframes check`, `npx hyperframes snapshot` | Contact sheet in `snapshots/` |
| 13 | `npx hyperframes preview --background` | Studio preview |
| 14 | `npx hyperframes render --skill=product-launch-video --quality high --output renders/video.mp4` | `renders/` (ignored by git) |
| 15 | Review the render with the `aidr-video-review` skill. | A score and the top five fixes |

## Review after every render

Every render and re-render goes through `.agents/skills/aidr-video-review/`:

1. **Measure** the rendered file (the skill ships `scripts/motion_report.py`).
2. **Review** it against the storyboard, frame by frame.
3. **Fix the top five** issues it returns.
4. **Re-render only the affected section**, then review again.

Nothing ships below 8/10.

## Gates

- **The owner approves the plan** (the frame table from `STORYBOARD.md`) before frames are built.
- **The owner approves before render.** Checks passing is not approval.
- `lint` and `check` must pass before the preview is offered. If one fails, fix the frame and rerun that check.
- **A render scores at least 8/10** in `aidr-video-review` before it is called done or posted.

## Formats

Build the 16:9 master first (1920x1080). 9:16 (1080x1920) and 1:1 (1080x1080) are follow-on versions of the approved master, **laid out again for their shape**. They are not crops.

## Motion

Follow `.agents/skills/aidr-motion-designer/`.

## Films cut from a screen recording

Lessons from the Paper of the day and app tour films (Dec 2026), now in [`duyet/launch-video`](https://github.com/duyet/launch-video) as `aidr-feature-paper-of-the-day/` and `aidr-feature-app-tour/`. Their `scripts/` are working examples: start a new one by copying them.

- **Derive every time from data.** `scripts/plate.mjs` cuts the recording (segments with speed and freeze, gestures with times and points) and writes `data/plate.json`. The voice engine writes word times to `assets/voice/<id>.words.json`. `scripts/build.mjs` places voice, captions, pointer, camera, sound effects and ducking from those two, so a recut or a re-voice is a data change and a rebuild, never hand retiming.
- **Let the build refuse bad timing.** `build.mjs` throws when two voice parts overlap and when a caption does not match the spoken words. Split a long line into two captions at a named spoken word (`splitAt("l2", "It")`), not at a fixed second.
- **A longer line moves the picture, not the words.** When a re-voice ran long, the Today screen held 1 s longer in the plate so "fifteen" still landed while the boxed "15" was on screen.
- **Prove it on the rendered MP4, not the preview.**
  - Run `ffmpeg -vf freezedetect=n=0.0003:d=0.25` on the unmastered render. It catches holds the preview hides. Fill each hold with a slow camera drift.
  - Check loudness with `ebur128` after `scripts/master.sh`: −14 LUFS, true peak at or under −1 dBFS.
  - Look at frame sheets picked by frame number.
  - After a fix, render again from the fixed source, so the file matches the committed code.
- **Duck the bed in the file.** `build.mjs` writes a ducked bed with an ffmpeg volume envelope under each voice part. Without it the voice sat only about 3.5 dB over the music.
- **Watch the plate frame by frame for content to keep out.** A wrongful-death headline was readable mid-swipe, and one story page read "No English AI;DR for this story yet". Cut past both.
- **Clean the recording.** Paint out the recording dot. Remove the AssistiveTouch button with an inpaint (`scripts/clean_button.py`).
- **In 9:16, cap the camera clamp.** Pushes to the bottom of the phone (tab bar, heart) were clamped off frame until the top clamp was capped.
- **Voice for an app intro: plain, not a TV ad.** The owner asked for "less TV show, normal and progression content". So the script walks through the app in order (count, brief, story, next story, Feed, like, link) in plain sentences. ElevenLabs voice `c6SfcYrb2t09NHXiT80T` (Jarnathan) reads it calm (stability 0.5, style 0). This overrides the TVC rules in the `aidr-video` skill for this kind of film. A finger pointer was also wanted, so taps and drags show.
- **Copy before you share.** The second film copied the first film's scripts. Pull them into a shared library only when a third film needs them.
- **One render at a time.** Check `MemAvailable` (at least 4 GB) before each render, and stop anything you started.

## Known issues

- **Music needs a provider.** Library music needs a HeyGen sign-in: `npx hyperframes auth login`. The offline route is local MusicGen, which needs `pip install transformers torch soundfile numpy`. `npx hyperframes auth status` reports which one is available; it exits 1 when signed out, which is normal.
- **nvm shell functions.** On machines where `node` and `npx` are nvm shell functions, a non-interactive shell fails with `command not found: _load_nvm`. Call the real binaries instead (put the nvm `bin` directory on `PATH` and use `command node` / `command npx`).
- **The brand remix mis-maps.** `build-frame.mjs` picked the wrong accent and display font for AI;DR. Copy `videos/brand/frame.md` instead; see `videos/brand/brand.md`.
- **Capture has no vision captions** without a vision API key. Asset descriptions are then derived from filenames and page context only.

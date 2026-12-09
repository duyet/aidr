---
workflow: product-launch-video
storyboard: yes
message: "On AI;DR for iPhone you can look at a story before you open it, go as deep as you like, and pull one thread to find every story on it."
destination: youtube (16:9 video, 9:16 Short), release page
aspect: 1920x1080 and 1080x1920 (rendered at 1080p on a low-memory Linux host)
language: en
length: 11s
narration: yes (house cast, ElevenLabs)
---

## Intent

The release film for the iPhone app 0.1.22 and 0.1.23 (`apps/ios/CHANGELOG.md`, tags `ios-v0.1.22` and `ios-v0.1.23`, Dec 9, 2026). The release page that lists these changes is `apps/web/src/content/releases/v0.1.23.ts` (990f5d8d). That page's own film, about iPhone 0.1.19, is `../v0.1.23/`. This folder is separate so that film stays untouched.

It is cut as a TV spot by the rules in `aidr-video` "Script and voice". The hook is the hero picture and the first line together. There are four voice lines of eight words or fewer. The film has one idea, "follow a story further without losing your place", and no feature tour. The tooling (`build.mjs`, `timeline.js`, `render.sh`) is copied from `../v0.1.23/`. Only the corner label (`chrome` in `film.json`), the package name and the output names differ.

## Highlights and grounding

| # | Shot (capture) | Change | Grounding |
|---|---|---|---|
| 1 | `peek`: a story held in the Today list, its preview card over the list with Open, Like, Share, Copy link under it | Preview a story on long press, with Open in the menu | 5bee73d, 574d10f (0.1.22), 9f0bc557 (0.1.23) |
| 2 | `story`: the story page, with the image credit inline under the picture ("Image: huggingnews.com") and the hashtags as tappable chips | Inline image credit, tappable hashtags | c20c35a (0.1.22) |
| 3 | `tags`: the #regulation tag screen, every story with that tag | Tag screen | c20c35a (0.1.22) |
| 4 | Close: the logo, "AI;DR for iPhone", aidr.today, "What's new, Dec 9, 2026" | Where to get the app | aidr.today/ios links the App Store listing |

No marker or callout sits on a hashtag chip or a menu row. Those would be highlighted controls, which fail `content.no-feature-list`. Each shot shows its change as the app draws it.

## Not in the film

- **Story video playback (0.1.22).** No capture of the player exists. The UI test that would save one (`testVideoOpensThePlayer`, `story-video-player-en`) skips when the live feed has no playable video near the top, and it skipped in all three runs checked (48254837903, 48249063267, 48227540358). The `brief-video-*` shots are the older day-video page of the Brief, and in the simulator they read "Can't play here". Using them would show the opposite of the change. To add the beat, get a capture of `story-video-player-en` from a run where the test passes.
- **Selectable headline (0.1.22).** A still cannot show text selection, and no capture of a selection exists.
- **Vietnamese cut.** The peek and tag-screen shots exist only in English: `interaction-peek-menu` is taken in English, and there is no `story-tag-screen-vi`. A Vietnamese cut would show English UI under Vietnamese copy, or drop two of the three beats. When VI captures of these two screens exist, add a `vi` block to `film.json` the way `../v0.1.23/film.json` does, and add `vi:16x9 vi:9x16` to `render.sh`.

## Data

Every picture is a screenshot of the real app on the live feed of Dec 9, 2026. They are not the App Store fixture. Source: the `ios-screenshots` artifact of the `ios` workflow, run 48254837903, on master at adcc2fc3. `data/shots.md` records the files and the headlines on screen. No other figure is on screen.

## Build

```bash
export PATH=~/.nvm/versions/node/v22.12.0/bin:/usr/lib/jellyfin-ffmpeg:$PATH
cd videos/releases
node ios-v0.1.23/capture.mjs        # shots into ios-v0.1.23/capture/ (gitignored)
node ios-v0.1.23/build.mjs          # voice (ELEVENLABS_API_KEY for uncached lines), mix, captions, 2 projects
ios-v0.1.23/render.sh               # 1080p, one worker, one cut at a time, cover stills
```

Each render took about 40 s on one worker.

## Voice

| # | EN (host) | Read |
|---|---|---|
| 1 | See the story before you open it. (Allison) | 3.14 words/s |
| 2 | Then go as deep as you like. (Ivanna, speed 0.8, tempo 0.97) | 3.25 words/s |
| 3 | Pull one thread. Find every story. (Tyler Cruz, speed 1.15, tempo 1.1) | 2.84 words/s |
| 4 | Get the app at AI DR dot today. (Alex, speed 0.92) | 3.13 words/s |

Hosts come from a shuffle seeded by `version` ("ios-0.1.23"), and the closer differs from the opener. Each read is under the `voiceProblems` limit of 3.51 words/s (2.6 × 1.35).

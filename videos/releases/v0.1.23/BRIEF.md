---
workflow: product-launch-video
storyboard: yes
message: "AI;DR on iPhone reads and shares faster: draw on a story and send it, summaries you read at a glance, the next story already waiting, your news the way you read."
destination: youtube (16:9 video, 9:16 Short), release page hero
aspect: 1920x1080 and 1080x1920 (rendered at 1080p on a low-memory Linux host)
language: en, vi
length: 14.5s (en), 13s (vi)
narration: yes (house cast, ElevenLabs)
---

## Intent

The release film for aidr.today v0.1.23 (`apps/web/src/content/releases/v0.1.23.ts`, Dec 2 to 7) plus iPhone build 0.1.19 (`apps/ios/CHANGELOG.md`, `ios-v0.1.19`). It replaces the first music-only draft of this folder, which covered an earlier v0.1.23 page (iPhone page, day video, Vietnamese fallback) and failed the hook, voice and fresh-sound gates.

It is cut as a TV spot by the rules in `aidr-video` "Script and voice": the hook is the hero picture and the first line together, five voice lines of eight words or fewer, one idea (AI;DR on iPhone reads and shares faster), no feature tour. Each change is one shot that serves that idea.

## Length

`aidr-release-notes` asks for 45 to 75 s that opens on an "AI;DR vX.Y.Z" title card. That layout fails the `content.hook` and `vo.tvc` gates in `aidr-video-review`, which block shipping whatever the total. The gates are the newer, stricter rule, so this film follows them: about 14 s, no title card, no feature labels, the version in the corner chrome and on the close. The release-notes recipe should be brought in line (left for the owner).

## Highlights and grounding

| # | Shot (App Store capture) | Change | Grounding |
|---|---|---|---|
| 1 | `04-share`: Share as image; the pencil stroke under the headline draws itself, then the "Worth a read" label is there | Text and pencil drawing in Share as image | d9560fc, release page highlight 3 |
| 2 | `01-feed` (dark): the story card and its one-sentence summary | Short summaries (one sentence, at most 140 characters EN and 160 VI) | 8e16ff34 |
| 3 | `03-story`: the page is pulled up past its end, as the new gesture does, and a marker draws under the Read next headline | Pull past the end of a story to open the next one; the original link sits on this page too | 068d518 (#1272), 749bc40, 06c0c9a |
| 4 | `07-customize` (Display & text), one page per topic with the value on each row | Nested Settings | e23e424 |
| 5 | Close: logo, aidr.today, "What's new, Dec 2 to 7, 2026" | Where to get the app | aidr.today/ios links the App Store listing (e8ffd64) |

Not in the film: the anonymous usage switch, the Trending label in Vietnamese, the thumbnail fixes. The release page lists neither pull to next story nor nested Settings yet; they shipped in iPhone 0.1.19 after the page was written.

## Data

Every picture is a capture of the real app from the `ios-screenshots` workflow, run 48019015770 (2026-12-08, iPhone 17 Pro, 1206x2622), the same set aidr.today/ios shows (688f7dc1). The headlines in them are the App Store fixture (`apps/ios/AIDR/Resources/Fixtures/appstore.json`), the listing copy the app ships for screenshots, not a live edition. `data/shots.md` records the run and how to fetch it again. No other figure is on screen.

## Build

```bash
export PATH=~/.nvm/versions/node/v22.12.0/bin:/usr/lib/jellyfin-ffmpeg:$PATH
cd videos/releases
node v0.1.23/capture.mjs                                   # shots into v0.1.23/capture/ (gitignored)
node v0.1.23/build.mjs && node v0.1.23/build.mjs --lang vi  # voice (needs ELEVENLABS_API_KEY for uncached lines), mix, captions, 4 projects
v0.1.23/render.sh                                          # 1080p, one worker, one cut at a time, cover stills
```

- `film.json`: copy, voice lines, camera focus per shot. The `vi` block overrides by field (scenes by index).
- `build.mjs`: voice by the house cast (seeded by the version; closer differs from opener; a line may set its own `speed`), captions, effects made with ffmpeg `aevalsrc` (thump on each cut, swish on each camera move and card, tick on each marker, a struck chord on the logo; no stock whooshes), the News Theme bed from 16 s in with a sidechain duck, -14 LUFS. Writes `assets/audio/cues-<lang>.json` (effect times) and `vo-<lang>.json` (word timings).
- `timeline.js`: the one paused GSAP timeline; it reads the same event times as the effects.
- One render took about 50 s and peaked under 1 GB RSS. The kickoff for this lane asked for the render, which stands as the owner's approval.

## Voice

| # | EN (host) | VI (host) |
|---|---|---|
| 1 | Draw on the story. Send it on. (Allison) | Viết, vẽ lên tin rồi gửi đi. (Phan Anh) |
| 2 | Summaries you can read at a glance. (Kristen) | Tóm tắt đủ ngắn để đọc lướt. (Thanh) |
| 3 | Keep reading. The next story is waiting. (Ivanna) | Đọc tiếp, tin sau đã chờ sẵn. (Đức Huy) |
| 4 | Your news, the way you read. (Alex) | Tin tức theo đúng cách bạn đọc. (An Nhiên) |
| 5 | Get the app at AI DR dot today. (Tyler Cruz) | Tải ứng dụng tại AI DR chấm today. (Thanh) |

Pace (words per second over each line, target EN 2.8 to 3.3, VI 3.4 to 4.0): EN 3.14, 2.88, 3.14, 3.40, 3.45; VI 3.97, 4.19, 3.48, 3.59, 3.51. EN line 2 and VI line 3 are tightened with `tempo` (ffmpeg atempo, pitch kept): their hosts draw the line out on every take.

## Review status

Independent reviews (fresh Sonnet subagents, `aidr-video-review` rubric judged by hand): round 1 4.75/10, round 2 5.75/10, round 3 5.75/10, round 4 6.75/10 (two gates failing: `content.no-feature-list`, `vo.tvc` on pace), round 5 (this build) EN 16:9 7.75, EN 9:16 8.25, VI 16:9 8.5, VI 9:16 9.0, with `content.no-feature-list` still failing on scope alone (four screens for four changes; no line names a control). After round 4: line pace fixed with `tempo`, the hook marker waits for the stroke, the VI stroke patch no longer cuts glyphs, `youtube.md` no longer says "one sentence". Round 3 fixes, also in this build: one Settings page instead of a stacked second card, the share stroke drawn on screen, a larger lift in 9:16 so the Read next marker sits in the safe zone, lower opening zooms, no burned-in caption on the close, the hook line at full opacity from frame 0.

Known conflict: the reviewers read covering four changes, Settings included, as a feature tour (`content.no-feature-list`). The lane's kickoff asks for Settings to be covered, so it stays as one Display & text page under one benefit line ("Your news, the way you read.").

Left for a later pass (round 5 list):
- Story shot: the pull exposes the Read next thumbnail sliced by the capture edge (EN) and a sliced meta line (VI); patch them with #1f1e1d or recapture with the full row. Underline line 2 of the next headline too.
- Hook: open closer on the stroke (`from: [0.30, 0.34, 1.5]`) and pull out at 1.3 s as "Send it on" starts; the stroke barely reads at 320 px.
- EN line 2: a new take, or trim the 0.25 s gap after "read"; atempo kept the hitch.
- Shots outlast their lines by 0.3 to 0.6 s.
- The App Store fixture's story `summary` is two sentences (`apps/ios/AIDR/Resources/Fixtures/appstore.json`), so the share card and story page show a two-sentence summary. The film avoids claiming "one sentence" over them. Making the fixture one sentence needs an `ios-screenshots` run (about 37 min) and a recapture.
- The release page (`apps/web/src/content/releases/v0.1.23.ts`) does not list pull to next story or nested Settings yet.

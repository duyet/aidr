---

name: aidr-daily-news
description: Make the AI;DR Daily Brief — today's top AI stories as a two-anchor TV news video in 16:9 (YouTube, Facebook) and 9:16 (TikTok, Reels, Shorts), with a rotating opening (summary grid, cover, chapter and more), real post images, voices, music, sound effects, burned-in captions, cover stills and per-platform post captions, rendered at 4K. Use when the user asks for "today's news video", "daily video", "daily brief", "news video for TikTok / YouTube / Facebook", "generate today's video", or to change the daily template under videos/daily-news/.
---

# aidr-daily-news

One template, a new edition every day. Scripts do the mechanics; your job is the newsroom: pick the pictures, write the anchors' lines and the screen text, and make today look different from yesterday.

Reference for every file and field: `videos/daily-news/README.md`. Brand rules: `videos/brand/brand.md`.

## The run (writing passes, then `publish.mjs`)

From `videos/daily-news/`. If `node` is an nvm shell function, put `~/.nvm/versions/node/<v>/bin` on `PATH` and call `command node`.

```bash
git pull
node scripts/new.mjs                 # fetch edition + media, assets-sheet.jpg, draft script.json
# → read editions/<date>/assets-sheet.jpg and edition.json, then rewrite script.json (below)
# → in parallel, a sonnet subagent writes script.vi.json from the edition's text_vi (Vietnamese hosts)
node scripts/publish.mjs <date> --steps render      # voice → build → lint → snapshots → 4K renders, per language
# → read snap-*/ contact sheets and a few frames of each render; fix the script; rerun
node scripts/publish.mjs <date> --steps upload,attach   # YouTube serially (owner's Chrome), then the day page
node scripts/publish.mjs <date> --steps telegram        # staging chat first; look at it
node scripts/publish.mjs <date> --steps telegram --prod # then the real channels
```

Upload, attach and telegram are public. Say what will happen before running them, and never run `--prod` before the staging post was checked. The Vietnamese subtitles cut (`visub`), the scheduled run and the weekly edition are in `videos/daily-news/README.md`.

**Override.** The scheduled run writes `script.json` itself unless a finished one is committed. Commit yours before 01:00 UTC (08:00 Vietnam) and it wins. Reels are 3 to 90 s: keep the English cut under 90 s.

## Writing script.json

The draft has every field, `TODO`s, and a `_bullet` per story holding the source text. `daily.mjs` refuses to run until every `TODO` and `_bullet` is gone.

### Facts

Only what the story's bullet in `edition.json` says. Reword for the ear; never add a number, name, date or claim. Spell numbers as spoken ("sixty billion dollars"); the screen shows "$60B" in `stat`.

### Anchors: talk like TV

- Anchors are the hosts in `videos/brand/voices.json` (`aidr-video` "Voices"), named by key: `alex`, `allison`, `tyler-cruz`, `ivanna`, `kristen` (English). `new.mjs` drafts them in the day's seeded order; keep that order unless a line reads better with another host. The HeyGen pair (Gareth, Tabitha, `config.voice.heygen`) stands in when an ElevenLabs call fails for a reason other than quota or key. A line is a list of `{ "anchor", "text" }` parts; hand off mid-story when there is a natural second beat (the detail, the consequence, the "why it matters"). Single-anchor stories are fine; vary who leads.
- **No rank cues and no filler.** Never "Number one", "Two", "Next up", "Let's go", "Moving on". Each story opens on the news itself: the subject and the verb ("Cloudflare is launching Clef…"). Light anchor segues are allowed only as part of the news: "In research, …", "Meanwhile at Microsoft, …", "And finally, …" for the last story.
- Present tense or present perfect ("is launching", "has released"). Plain words, no hype ("huge", "insane", "game-changing").
- 18–35 words per story keeps six stories near 70–85 s. Write for the ear: the first sentence is the news in at most 12 words, no sentence runs past 18, one number per sentence. The intro is at most 14 words. `auto-script.mjs` (`PACING`) holds model copy to these numbers.
- Intro: one line, one anchor, straight into the news. No greeting, no "This is AI DR", no date line (the date is on screen). Name the lead story or the day's theme ("Anthropic lands $60B for chips, and Cloudflare ships Clef."). Never reuse yesterday's line.
- Outro: the sign-off with "aidr dot today" and a short goodbye. Spoken "AI DR" and "aidr dot today" show as "AI;DR" and "aidr.today" in captions.

### Screen text

- `kicker` — who or what, 2–5 words (auto-shrinks to one line).
- `headline` — 5–9 words, the news itself, not a copy of the voice. `*stars*` mark the 2–4 words the yellow marker sweeps.
- `stat` + `statLabel` — the one number or state that sums the story (`$60B`, `Public beta`, `SOTA`). `statWord` is the spoken word it lands on (first word of the stat as spoken, e.g. `sixty`).
- `category` — from the edition; sharpen it when wrong (a vulnerability → `Security`).

### Pictures

Read `assets-sheet.jpg` (tiles row by row in the printed file order). Keep each story's best real photo or product image first in `images`. Drop media that belongs to another story and text-heavy OG cards (they crop badly in 9:16 and the grid). No usable image → `images: []` plus `paper: { venue, title }`, the typographic card. An agent may generate a still for a story with no picture using the `google-flow-video` skill (save it to `assets/`, list it in `images`); never present a generated image as a real photo. Video b-roll is not supported yet.

### Make it look different every day

- Leave `theme` and `layout` out of `script.json`. The build rotates intro, transition, background, choreography and story layout by date (`videos/daily-news/scripts/look.mjs`), and a key pins that axis on every rebuild. Set one only when the owner asks. An unknown id fails the build.
- The intro line names one or two stories. Set `intro.focus` (`[{ "rank", "word" }]`) so the intro lifts them on the spoken word.
- `thumb` is the story and a 3 to 7 word hook for the cover still. Pick the biggest or most surprising story, not always #1, and prefer one that has a picture and a numeric `stat`. The build prints `! cover:` when it falls back.

## Captions and post copy

`build.mjs` writes `captions.srt` (YouTube upload; captions are also burned in) and `posts.md` from `script.json` `post`:

| Field               | Rule                                                                             |
| ------------------- | -------------------------------------------------------------------------------- |
| `post.hook`         | One sentence used across platforms                                               |
| `post.youtubeTitle` | ≤ 100 chars: the lead story, "& more", the date (default generated)              |
| `post.shortsTitle`  | ≤ 92 chars; `#Shorts` is appended                                                |
| `post.tiktok`       | ≤ 150 chars: the 2–3 biggest names, then a question or 👇                        |
| `post.facebook`     | 1–2 sentences naming the top stories; the build adds the list, link and hashtags |
| `post.hashtags`     | 5–8: `AI`, `AINews`, then the companies in today's stories                       |

`posts.md` links the day page `https://aidr.today/date/<date>` and folds YouTube chapters shorter than 10 s (a short intro takes the first story's title at 0:00).

Where it goes: YouTube (16:9, `cover-<date>-16x9.png` as thumbnail, `captions.srt`), YouTube Shorts, TikTok, Instagram Reels (9:16, `cover-<date>-9x16.png` as cover), and the AI;DR Facebook Page https://www.facebook.com/profile.php?id=61595124655150 (16:9 video, or the 9:16 as a Reel).

## Review before handing over

From the contact sheets and, after render, a few frames of each MP4:

- Frame 0 shows the day's intro finished, with the date and real pictures; every label readable.
- No text over text; captions clear of the copy card; the chrome bar readable.
- The stat lands with its word; anchors alternate as written; no dead air longer than a breath.
- Every fact on screen and in the voice is in `edition.json`.
- For a deeper pass, or after a template change, run `aidr-video-review` on the renders.

## Changing the template

Look and layout live in `videos/daily-news/template/style.css` and one entry per variant in `videos/daily-news/scripts/looks/`. Motion is `videos/daily-news/template/motion.js`, which follows `aidr-motion-designer`. Timing, music and effects are `config.json`. Hosts are `videos/brand/voices.json`. Rebuild an older edition after a template change.

## Done

- [ ] `script.json` has no rank cues or filler, a fresh intro line, and differs from yesterday in transition or background.
- [ ] Every fact traces to `edition.json`.
- [ ] Both contact sheets looked at; frame 0 shows the intro with its date and pictures.
- [ ] Two 4K MP4s and two covers in `renders/`; `posts.md` and `captions.srt` written.
- [ ] Sources committed, renders not. Report paths, durations and anything skipped.

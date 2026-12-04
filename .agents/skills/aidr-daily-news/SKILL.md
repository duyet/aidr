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

`publish.mjs` is idempotent: state is `editions/<date>/STATUS.json` (ignored), one row per cut, and each step skips cuts already done (YouTube cannot replace a file, Telegram cannot unpost). It refuses to start until `script.json` (and `script.vi.json`) are finished; it never writes them. `--dry-run` prints every command. `--lang en` runs one language only. The telegram step uploads the 16:9 video file itself (`--telegram-fmt 9x16` for the vertical cut; `--telegram-mode card` for the old YouTube card via the Worker); it needs the render, not the upload, and the YouTube button appears only when the cut has an id. Upload, attach and telegram are public: say what will happen before running them, and never run `--prod` before the staging post was checked. `daily.mjs <date> [--lang vi] [--render]` still runs a single language by hand.

Vietnamese subtitles (`visub`): the English cut with Vietnamese captions burned in and Vietnamese screen text. It uses the same English voice, mix and timing; there is no Vietnamese voice and no `script.vi.json`. The scheduled run makes it after the English posts, uploads it to YouTube, attaches it to the Vietnamese day page and sends it to the Vietnamese Telegram channel; a visub failure fails the job at the end but never blocks the English posts. By hand, after the English cut is built on this machine: `node scripts/publish.mjs <date> --lang visub --steps render,gate`, then `--steps upload,attach` (YouTube, then the Vietnamese day page), then `--steps telegram` (staging), then `--steps telegram --prod`. `visub.mjs` translates `captions.srt` with the `auto-script.mjs` model chain (`ANYROUTER_LOCAL_API_KEY` locally, `ANYROUTER_API_KEY` in CI) in the Worker's house style (`aidr-vi-translation`) and caches `captions.visub.json` / `.srt`. `visub-screen.mjs` writes the screen text (kicker, headline with its `*marker*`, category, stat, statLabel, paper card, intro and outro titles, cover hook) to `screen.visub.json`: the edition's own Vietnamese where a field is the story's `title`/`text` or a known category, else the same model chain with the story's `text_vi` as the wording to follow. Labels and the dateline come from the `vi` `UI` table, and the cut renders its own Vietnamese cover. The voice, `statWord` and `intro.focus` stay English. Commit `captions.visub.json` / `.srt` and `screen.visub.json` with the other sources, and read the snapshot frames: a Vietnamese headline runs longer than the English one. It is one 1080p 16:9. The upload runs `visub.mjs <date> --youtube` first: the English 16:9 description translated line by line (cached per line in `youtube.visub.json`, commit it too), the translated title, `defaultLanguage` vi and `defaultAudioLanguage` en. `attach` puts it on the Vietnamese day page (16:9 only). The Vietnamese-voice cut wins the Vietnamese page: visub is not uploaded or attached once that cut has a video. Its Telegram button links its own video, else the English one (a failed upload still posts; `STATUS.json` `uploadError` says why). It is skipped on Telegram when the Vietnamese-voice cut is already on the channel. Details: README "Vietnamese subtitles".

Vietnamese cut: write `script.vi.json` from the edition's `text_vi` (same facts, Vietnamese hosts `thanh`, `duc-huy`, `an-nhien`, `phan-anh` in the seeded order, statWord without diacritics is fine). Avoid descenders in a giant `stat` (`−20 TỶ USD`, not `tỷ`).

Voices: each cut uses several voices from the `voices.json` cast, alternating per story and seeded by the date; see Voices below.

Then commit the sources (`script.json`, `edition.json`, `captions.srt`, `posts.md`, `timeline.json`, template changes) on a branch, push when the owner asks, and hand over the MP4 and cover paths, the duration and `posts.md`. Renders, media and voice files stay ignored.

`new.mjs` never overwrites a written `script.json` (use `--force` to redraft). Voice parts are cached per sentence, so rerunning `daily.mjs` after a wording fix only re-voices the changed sentence. Voices use `$ELEVENLABS_API_KEY`. **Out of quota means no voice:** `voice.mjs` checks `GET /v1/user/subscription` against the characters it still has to synthesize, and if they do not fit (or the key is missing or rejected, or a quota error hits mid-run) the whole cut is rendered no-voice, never half voiced and never through HeyGen for that reason. It prints `! no voice: <reason>`; the cut keeps the music bed and sfx and burns read-along captions timed by `config.timing.noVoice` (EN 2.6, VI 3.2 words/s); `timeline.json` says `voice: false` and `STATUS.json` records `voice` per cut. Say so in the report. `--no-voice` forces it (`daily.mjs`, `voice.mjs`, `build.mjs`, `publish.mjs`). HeyGen only stands in for other ElevenLabs errors, and its sign-in expires about hourly: `npx hyperframes auth status`, and `npx hyperframes auth login` when it is not valid.

**Automated path.** `.github/workflows/daily-reel.yml` runs every day without an agent, started by the Worker right after the 08:00 Vietnam digest (`workflow_dispatch`; the 03:30 UTC cron is only a backstop that skips a date already started): `auto-script.mjs` writes `script.json` (model, checked against the bullets, else a template) unless a finished one is committed, then render → `--steps gate` → YouTube (Data API, skipped without the `YOUTUBE_*` secrets) → attach → `--steps facebook --prod` (the 9:16 as a Facebook Reel) → telegram `--prod`, then the `visub` cut (below): YouTube, the Vietnamese day page and the Vietnamese channel. Your hand-written script is the manual override: commit `script.json` before 08:00 Vietnam (01:00 UTC) and the run uses it. A manual dispatch defaults to `dry_run` (render + gate + plan). Reels are 3–90 s, so keep the English cut under 90 s (about 5 stories at 15–22 words). By hand: `node scripts/publish.mjs <date> --lang en --steps gate,facebook --prod`, or `node scripts/facebook-reel.mjs --file <9:16 mp4> --description "..."` for any vertical film. Details: README "Automated run".

The owner approved rendering the daily brief without a separate preview gate (2026-10-02). Posting needs the owner: there are no posting credentials here, so hand over files and copy.

## Writing script.json

The draft has every field, `TODO`s, and a `_bullet` per story holding the source text. `daily.mjs` refuses to run until every `TODO` and `_bullet` is gone.

### Facts

Only what the story's bullet in `edition.json` says. Reword for the ear; never add a number, name, date or claim. Spell numbers as spoken ("sixty billion dollars"); the screen shows "$60B" in `stat`.

### Anchors: talk like TV

- Anchors are the hosts in `videos/brand/voices.json` (see Voices below), named by key: `alex`, `allison`, `tyler-cruz`, `ivanna`, `kristen` (English). `new.mjs` drafts them in the day's seeded order; keep that order unless a line reads better with another host. The HeyGen pair (Gareth, Tabitha, `config.voice.heygen`) stands in when an ElevenLabs call fails for a reason other than quota or key. A line is a list of `{ "anchor", "text" }` parts; hand off mid-story when there is a natural second beat (the detail, the consequence, the "why it matters"). Single-anchor stories are fine; vary who leads.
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

- The opening rotates by date over seven intros (`scripts/looks/intro.mjs`), never the same two days running: `grid` (every story's picture, number and headline), `cover` (the cover story's picture and hook, the other stories in a footer band), `date-slam` (the cover picture full bleed beside a yellow panel with the date), `chapter` (the story count as a jumbo numeral over a strip of pictures), `hinge` (two stories either side of a yellow band with the date and the semicolon), `headline-stack` (one numbered row per story) and `countdown` (the masthead over numbered squares). Each is finished on frame 0 with the date and real pictures, so the first frame works as a thumbnail. Pin one with `theme.intro` only when the owner asks.
- The intro line names one or two stories; set `intro.focus` (`[{ "rank", "word" }]`) so the intro lifts those stories on the spoken word (a grid tile, a band cell, a row, a hinge side) while the others step back.
- Leave `theme` out of `script.json`. The build derives `intro`, `transition` (`wipe` | `ink` | `shutter`), `background` (`paper` | `soft` | `grid`) and `choreography` (`rise` | `slide` | `mask`, how each story arrives) from the date (`scripts/look.mjs`), so both change every day. A `theme` key pins that axis on every later rebuild; set one only when the owner asks. An unknown id fails the build.
- Story `layout` is optional: leave it out and the build picks one from the images that are really on disk (`scripts/look.mjs`, scores in `scripts/looks/layout.mjs`): `split` (image + column), `full` (strong photo full-bleed, card over it), `stat` (the number is the story), `poster` (the `thumb` story's copy on a yellow panel, once a day), `statement` (an image-less story's headline centred in large italic, at most twice). `stat` at most twice, never the same layout three times in a row, and `full` only when the story has an image. Set `layout` only to ask for one, e.g. `full` for a photo that holds up large. It wins when it can render; a `full` whose images are all gone falls back to the rules and the build prints `! look:`. An unknown id fails the build. `scene` is what the script model asks for (`auto-script.mjs`); it only applies within the same limits (image need, daily cap, no third in a row) and otherwise the build prints `! look:` and chooses, and a `layout` pin beats it. `timeline.json` `layouts` records what shipped.
- The sound changes by date too (`scripts/looks/sound.mjs`): each cue (open, story wipe, rank tile, stat, intro tick, outro) draws one effect from its pool, and the music bed starts on a different 8 s phrase. Every cut of a day (en, vi, visub) gets the same picks; `timeline.json` `sound` records them. Nothing to set.
- `thumb` — the story and a 3–7 word hook for the cover still. Pick the biggest or most surprising story, not always #1. The cover's picture and hook always come from one story: when the thumb story has no image, the build uses the first ranked story with one (its kicker as the hook) and prints `! cover:`; when no story has an image, the thumb story keeps its hook with its paper card. Give the thumb to a story with a picture to keep your hook. The hook is the largest text on the cover, and the cover story's `stat` sits on its picture when it has a digit, so give that story a numeric stat when it has one. The list under the hook names the other stories.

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

- Look and layout: `template/style.css` (shared: `.f-16x9` / `.f-9x16` variables, chrome, the split story, captions, outro). Every variant (intro, transition, background, story layout) is one entry in `scripts/looks/` with its markup, CSS, motion and cues.
- The grid intro's layout for each story count (1–8, both formats) is the table in `scripts/grid.mjs`. Fewer stories get bigger tiles and type, and an odd count gives the lead a hero tile. Raising `config.count` or `weekCount` past 8 fails `grid.test.mjs` until the table has a layout for the new count.
- Motion: `template/motion.js` (one paused timeline; follow `aidr-motion-designer`; tween transforms and opacity only — `lint` rejects `left`/`top` tweens).
- Voices, music, effects, timing, captions: `config.json`. Add a host to `videos/brand/voices.json` (with `name` and `gender`); voice settings live there too.
- A new option goes in the CSS and motion, is read from `script.json`, and is listed in the README and here. Rebuild an older edition too.

## Done

- [ ] `script.json` has no rank cues or filler, a fresh intro line, and differs from yesterday in transition or background.
- [ ] Every fact traces to `edition.json`.
- [ ] Both contact sheets looked at; frame 0 shows the intro with its date and pictures.
- [ ] Two 4K MP4s and two covers in `renders/`; `posts.md` and `captions.srt` written.
- [ ] Sources committed (with `captions.visub.json` / `.srt`, `youtube.visub.json` and `screen.visub.json` when the visub cut ran); renders not. Report: paths, durations, anything skipped.

## Weekly edition

The same template makes a weekly cut ("AI;DR Weekly") from `GET https://aidr.today/api/week/<YYYY-Www>`. The week is the ISO week (Monday..Sunday) of Asia/Ho_Chi_Minh dates, which is how the Worker keys its snapshots (`scripts/week.mjs`, tested by `node --test scripts/week.test.mjs`). The "date" argument of every script is `week-<week>`, e.g. `week-2026-W41`.

```bash
node scripts/fetch-week.mjs [--week 2026-W41] [--count 8]   # default week: the last closed one; edition.json (kind "weekly") + assets/
node scripts/new.mjs --week [2026-W41]                      # fetch-week + assets-sheet.jpg + draft script.json (intro from intro_en)
# write editions/week-<week>/script.json (and script.vi.json from text_vi / intro_vi, never from English)
node scripts/publish.mjs week-2026-W41 --steps render      # daily.mjs --render per language
```

`build.mjs` reads `edition.kind === "weekly"`: labels "WEEKLY EDITION" / "BẢN TIN TUẦN", the dateline is the week range, files are `renders/aidr-weekly-<week>-<lang>-<fmt>-4k.mp4` and `cover-weekly-<week>-<lang>-<fmt>.png`, and `posts.md` links to `https://aidr.today/week/<week>` (`?lang=vi`). Daily output is unchanged. For weekly, `publish.mjs` only runs `--steps render` (and `--dry-run`); upload, attach and telegram are planned, not wired, and exit with a message.

## Voices

The voice cast lives in `videos/brand/voices.json` (ElevenLabs): five
English hosts and four Vietnamese hosts, the owner's picks. Every voiced
AI;DR video — release films, the daily brief, changelog/feature clips —
uses it the same way: hosts alternate per scene or story like a TV show or
podcast, never the same voice twice in a row, opener and closer differ,
order from a seeded shuffle (seed = edition date or release version) so
re-renders match. Short natural hand-offs between hosts are fine. Add a
voice to the account from the shared library when it is missing
(`POST /v1/voices/add/{public_owner_id}/{voice_id}`).

## Delegation

To keep the daily cheap, hand the mechanical steps to subagents named
`<model>-<level>-<task>`: `haiku-low-*` for the render and status report,
contact sheets, and the oEmbed check after upload; `sonnet-medium-*` for
`posts.md` copy and the Vietnamese `script.vi.json`. Picking pictures,
writing the anchors' lines, the frame review and anything on the owner's
Chrome stay in the main session. The `script.vi.json` pass runs in parallel with the English writing; `publish.mjs` render, upload, attach and telegram run in the main session. Renders and uploads are serial. Full plan:
`aidr-release` → Delegation.

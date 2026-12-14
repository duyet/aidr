# Content quality audit, 2026-12-12

Status (2026-12-14, chore/plans-sweep): PARTIAL. Seven findings fixed (adds the empty English summary F2 and the English copy of Vietnamese-source stories F8, on this branch, sweep); the rest are prompt, ranking or product calls.

Item status (2026-12-14):

- DONE: F1 TL;DR closer grounding, VI bullet length, review voice and length: 43f4e89b, `worker/tldr-grounding.ts`.
- DONE: F2 byline-only summary, empty-English pass: 90f79c3f, 903af02e.
- DONE: F3 Techmeme lead credit strip: 90f79c3f, `stripLeadingCredit`.
- DONE: F6 Techmeme "(Outlet)" title strip; F9 VI paper explainer rejects English "abstract"; F10 `-Comfy` repacks.
- OPEN: F1 prompt change (allow one sentence, ban "signals" frames): prompt change; blocked on a bench key.
- DONE: F2 empty English summary: 1a2903c8 (sweep), a story marked as having no text shows no English summary.
- OPEN: F4 VI title over 80: second repair or cap 90.
- OPEN: F5 VI noun-stack examples in `VI_STYLE`: prompt change; blocked on a bench key.
- OPEN: F6 EN title length: `EN_TITLE_MAX_CHARS` unused (`summary-budget.ts:12`); a product call.
- OPEN: F7 cluster cap on Telegram highlights, cross-aggregator same-story check: touches clustering and ranking.
- DONE: F8 English copy of Vietnamese-source stories: 0bdd0426 (sweep) serves the stored English translation.
- OPEN: F9 pick quality and "result" restating the abstract: prompt or ranking judgement.
- IN FLIGHT: F10 model-release list gaps: `feat/model-benchmarks` and the Epoch history lane.
- OWNER-ONLY: `clean-stored-titles.ts` run and `agent tldr-regenerate` for the 12-12 digest: remote D1 writes.
- OPEN: Drop a story that grounds down to a bare headline: ranking or edition selection; not specified enough.

Scope: today's and the last 3 days' TL;DR (tldr_snapshots 12-09 to 12-12), 400 published stories from the last 3 days (read-only D1 SELECTs through `scripts/cf-d1.ts`), the live `/api/public`, `/api/feed`, `/api/papers`, `/api/models`, `/papers`, `/models`, and the review scripts in `apps/web/scripts/review`. EN and VI judged as a reader. Story ids are the first 8 characters.

Not verified: the text actually sent to Telegram and Facebook (the post review rebuilds it from stored data, nothing is stored for the digest), story images by eye (only URL patterns), any model bench (no `ANYROUTER_LOCAL_API_KEY` in this worktree, and the key is not copied in).

## Review script scores, live, 2026-12-12

| Script             | Auto                  | Notes                                                                                                                              |
| ------------------ | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `review/digest.ts` | 7 earned, best 9/10   | length: EN bullet 10 is 117 chars, VI bullet 10 is 123, VI bullet 14 (d6353593) is 281                                             |
| `review/vi.ts`     | 6 earned, best 8.5/10 | vi_length: 7d8c1678 summary 260, d6353593 title 91. vi_keep_terms: df62e515 benchmark, 68d90fdf foundation model, dc2d09f0 chatbot |
| `review/post.ts`   | 8 earned, best 10/10  | all rebuilt, none stored                                                                                                           |

## Findings, ranked by reader impact

### 1. TL;DR bullets close with a sentence the sources do not support

The TL;DR prompt asks for "about 2 sentences or 180-240 characters" and "the why must come from the cited items". When the cited item has a headline and no body, the model writes the second sentence anyway. The same bullet goes to the site, email, Telegram and Facebook, in both languages. `generateTldr` validates nothing on the EN side, and the VI repair (`tldrBulletIssues`) has no grounding or length check.

Method: for each of the 55 EN bullets in the four snapshots, a lexical overlap of the last sentence's content words against the cited items' title, summary and summary_en flagged 14. Two were false positives and one was a different defect, so only bullets whose cited items I could open and read are counted. Confirmed 5 of the 55, each with an empty or tagline-only source summary:

| Day, bullet          | Closer                                                                            | Source                                                              |
| -------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 12-12 #5 (f1a76077)  | "The move targets both cyber defense and crisis handling."                        | summary is the byline "By Eric Geller / Cybersecurity Dive."        |
| 12-12 #10 (8c4408d9) | "The increase makes access to the model more expensive for users and developers." | summary is "The fastest path from prompt to production with Gemini" |
| 12-11 #6 (97bac3bf)  | "The report signals preparations for a potentially major public-market debut."    | no summary                                                          |
| 12-11 #7 (20fc6456)  | "The proposals could add new controls to how open-weight models are distributed." | no summary                                                          |
| 12-11 #10 (afe76e65) | "Her position signals tougher personal accountability for AI industry leaders."   | one sentence, already stated                                        |

Not counted: 12-10 #6 (the "tech giants urge" clause is in the source), 12-10 #5 ("findings, methodology and limits" is source promo copy, a chrome defect), and bullets whose cited items fall outside the loaded window (12-09 #9, #14 are among them).

Coupling: the digest review `length` row floors a bullet at 150 characters, and the prompt targets 180-240. Together they reward padding. A grounded one-sentence bullet of 117 characters fails the review. Relaxing only the prompt turns the review red.

Fix in this branch: a deterministic closer-grounding gate plus a VI bullet length issue (see "Fixes"). Proposal, blocked on a bench key: let the TL;DR prompt allow one sentence when the cited items hold one fact, and lower the review floor to match.

### 2. A byline-only or tagline-only source summary reaches the reader as fact

- f1a76077 (Techmeme, Cybersecurity Dive): raw summary is "By Eric Geller / Cybersecurity Dive." (36 characters). `stripTrailingAttribution` keeps it because `isSourceList` needs a known outlet. The EN summary says "tasks the National Security Council with developing a unified incident response plan", the VI copies it, and TL;DR bullet 5 builds on it. The same story from huggingnews (726e771c) never mentions a unified plan.
- 8c4408d9 (Gemini 4 price): url is aistudio.google.com/docs/changelog, raw summary is a page tagline, `summary_en` is '' (no text), `llm_quality` 0. The VI summary is "Google tăng giá Gemini 4 thêm 25%, con đường nhanh nhất từ prompt đến sản xuất với Gemini." The tagline is in the VI card. The EN card shows the raw summary for an empty `summary_en`. The story reached TL;DR bullet 10 on a headline alone, with an unverified 25% claim from an HN title.
- bc74ff9d (Entrackr) has the same byline-only shape.

### 3. Techmeme lead credit leaks reporter names into Vietnamese

25 of 40 Techmeme rows in the window open "Author / Outlet : <title> — <body>". Nothing strips that lead. Three VI summaries named the reporter:

- eb715cad: "Theo Forlini từ Fortune, OpenAI sẽ không trình làng..." (source "Emily Forlini / Fortune :")
- fa19c21a: "Theo Gurman từ Bloomberg, SVP Panos Panay..."
- dccb9ef9: "Sam Rutherford / Engadget đánh giá Google Intelligent Eyewear..."

### 4. VI headline cap of 80 is not met after a failed repair

All 429 VI rows were fetched after the 12-07 cap commit (`8e16ff34`). Fetched after the 12-11 17:39 commit (`486a5744`): 8 of 77 VI titles are over 80 characters (10%). Fetched between the two: 67 of 352 (19%). Examples: aa04c424 (106), 33625b2b (91), d6353593 (91), 20fc6456 (94). `repairDrafts` runs one repair call and stores the draft when it does not improve. Summaries got a whole-sentence fallback (`shortenToCap`) on 12-11; titles have none. Summaries over 230: 1 of 77 after the gate (7d8c1678, 260), 8 of 352 before.

Proposal: a second title-only repair when the first leaves it over 80, or a VI title cap of 90 with the day-card fit measured by `review/card.ts`. Needs a model call, so not in this branch.

### 5. Vietnamese meaning errors in noun-stack and ambiguous titles

- ec95e708: "Maryland Declares Emergency... After AI Unemployment Attacks" became "Maryland ban bố tình trạng khẩn cấp vì AI tấn công thất nghiệp" (AI attacks unemployment). The source: AI-driven attacks on the unemployment insurance portal.
- 07adb8d0: "AI Agents Hide 28 Code Changes From Monitors" became "AI agent che giấu mã nguồn" (hide source code). The 28 changes and the deleted monitor references are gone from the VI summary; the EN summary keeps the 28.
- 30c30b10: "AI Encryption Briefings" became "cuộc họp về AI giải mã" (decrypting AI).
- 4ff14484: EN summary says key-customer spend fell 95%; the VI summary drops it.

These are prompt-level (`VI_STYLE` examples for noun stacks). Blocked on a bench key; not changed here.

### 6. English titles are raw aggregator headlines

- 14 of 400 carry a trailing "(Outlet)" credit (8bfcf9e0 "(Artificial Analysis)", ef7f9b85 "(Reuters)"). `stripTitleByline` only handles "(Person Name/Outlet)".
- 43 of 400 are over 110 characters. `EN_TITLE_MAX_CHARS` (70) is declared and used nowhere.
- 6 start "Source:" or "Sources:". That hedge is meaningful, so it stays.
- The story H1, the Telegram EN digest and the day page show them as stored. The Telegram EN digest line is headline plus a summary that restates it (8bfcf9e0, f1a76077).

Fix in this branch: strip a trailing "(Outlet)" on Techmeme titles at ingest. Stored rows need `scripts/clean-stored-titles.ts`, a write, not run here.

### 7. Stories not clustered, and three stories take half the Telegram digest

- f1a76077 (Techmeme) and 726e771c (huggingnews) are the same Trump cyber memo, both published. 726e771c's VI summary is also garbled: "củng cố hệ thống internet", "mô hình frontier super intelligence".
- 8bfcf9e0, c530ccf1 and 7d8c1678 (three GPT-6.3 Astra stories) are 3 of the 6 Telegram digest highlights. The TL;DR merged them into one bullet; the Telegram digest did not.
- Hawley/AOC appears as eef9f13d and a second "Josh Hawley Proposes 1-Year Ban on AI Data Center" story; three Texas data-center stories share one image (static.marketbrief.now .../HZN4iq8WcAAjb8S-large.jpg).
- 8c4408d9 has the generic ai.google.dev share image (URL pattern, not viewed).

Proposal only (clustering and ranking): use `story_related` to cap one cluster at 2 Telegram highlights, and a same-day same-entity check before publishing a second story from another aggregator.

### 8. Vietnamese-source stories render in Vietnamese for EN readers

13 of 312 stories in `/api/feed?lang=en` are genk.vn items with a Vietnamese title and summary (c0ff468e "CEO Anthropic được vinh danh Nhân vật của năm 2026"). The EN story page `/c0ff468e?lang=en` renders the Vietnamese title and body. Home and day pages did not list them in my fetch, so the leak is the API and the story page. An English translation exists in `translations` with `lang='en'` ("Anthropic CEO named Person of the Year 2026"); `notify/index.ts:505` and `notify/posted-events.ts:117` join it, `feed-queries.ts:69` and `story-queries.ts` do not. Fix is a feed and story query change plus the iOS model, so it is left as a proposal.

### 9. Paper of the day (/papers)

- 12-12 pick (2612.17246, survey of latent knowledge, 83 upvotes, importance 6) over 12-11 CausalViT (159 upvotes). The EN "result" is a restatement of the abstract's claim.
- VI `limits` starts "Abstract để ngỏ..." with "Abstract" left in English; the EN twin says "The abstract leaves open". 12-11 VI steps: "20B cặp ảnh-văn bản", "dữ liệu video-văn bản dài 1M giờ" (house style is `tỷ`/`triệu`; "dài 1M giờ" garbles "1M-hour video-text").

### 10. Model releases (/models)

- Ideogram-4.6-dev-Comfy is listed as its own family beside Ideogram-4.6-dev (a ComfyUI repack of the same weights).
- Hugging Face trending rows carry the template blurb "X của Y đang thịnh hành trên Hugging Face", which states no fact.
- Qwen4-35B-A3B shows 57B parameters (HF count, not the name's size). Not changed.
- Open-weight releases named in stories (Kimi K3.1 Pro 43cd3796, Inkling 2 Mini Base ebe4f01d, ACE Music v1 Flash dc9fee99) are not in the list because the sources are HF org lists and OpenRouter only.

## Fixes in this branch

Each has a test that fails before it. No prompt, ranking weight or model chain changes. The closing-sentence cut changes reader-visible TL;DR text from `worker/llm`, so it has an EN and VI entry in `algorithm.ts`.

| Fix                                                                                                                             | Finding | Test that failed before                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stripLeadingCredit` in `stripSourceBoilerplate`                                                                                | 3       | `translation-terms.test.ts` "Techmeme credits". On the 400 stored rows it changes 40 summaries, all Techmeme, none other                                                                                                                                                                                                                 |
| "By Name / Unlisted Outlet." byline-only summary                                                                                | 2       | same file, f1a76077 and bc74ff9d                                                                                                                                                                                                                                                                                                         |
| Empty English pass (`summary_en = ''`) sends the headline alone to the VI translator                                            | 2       | `backfill.test.ts`, `backfill-translate-english.test.ts`                                                                                                                                                                                                                                                                                 |
| Trailing Techmeme "(Outlet)" dropped from the stored headline                                                                   | 6       | `source-normalize.test.ts`. On the 40 stored Techmeme titles it changes 12, all real credits                                                                                                                                                                                                                                             |
| `groundTldrBullets`: cut an unsupported closing sentence, EN and VI twin; VI bullet over 270 characters goes to the repair call | 1, 4    | `tldr-grounding.test.ts`, `llm.test.ts`, `translation-draft-check.test.ts`. Replayed on the four stored snapshots it cuts 9 of 55 bullets; 5 are checked against their sources, the other 4 (12-11 #4, 12-11 #15, 12-09 #9, 12-09 #14) were not checked against their sources and are the possible false positives of the 0.25 threshold |
| `review/digest.ts`: `voice` fails an unsupported closer, a one-sentence bullet needs 80 characters not 150                      | 1       | `review-digest.test.ts`. Live 12-12 now loses `voice` (bullets 5 and 10) as well as `length`                                                                                                                                                                                                                                             |
| VI paper explainer rejects "abstract" left in English                                                                           | 9       | `paper.test.ts`                                                                                                                                                                                                                                                                                                                          |
| `-Comfy` repacks are not release repos                                                                                          | 10      | `source-adapters-0057.test.ts`                                                                                                                                                                                                                                                                                                           |

Which path covers 8c4408d9. A fresh item is translated at ingest from its raw summary, and `backfill-en-summary` runs after `backfill-translate` in `workflow.ts`, so the VI row exists before the English pass marks the source empty. The marker therefore reaches that row through the recheck: `storedRowIssues` counts a VI summary on an `en_no_text` row as an issue, the retry sends the headline alone, and the stored summary becomes empty. That recheck takes the newest unchecked rows of the last 2 days, 3 per run, once per item. A read-only count on prod: 8c4408d9 has no recheck row, and 24 published rows of the last 2 days (34 in all, 31 never rechecked) have an empty-English mark and a VI summary, so the fix drains them in about 8 runs and every one of them loses its VI summary. The EN card still shows the raw tagline for an empty `summary_en` through `enSummarySql` (proposal: return '' there).

Blast radius of the credit strip. The upsert in `ingest/write.ts` rewrites `summary` on every re-fetch and never `title`. A Techmeme row still in the feed gets its stripped summary once; `trg_items_source_revision` then bumps `source_revision`, which re-queues its English summary and VI translation once (40 of the 400 stored rows have such a credit). The title change reaches new rows only.

Review harness on the fix's own output. Replaying `groundTldrBullets` over the four stored snapshots and running `autoChecks` on the result: 12-12 goes from `length` 3 and `voice` 2 to `length` 3 and `language` 1, 12-11 from `length` 4, `numbers` 4, `voice` 5 to `length` 4, `numbers` 4, 12-10 stays at `numbers` 1, 12-09 from `length` 2, `ids` 14, `voice` 2 to `length` 2, `ids` 14. The 8c4408d9 bullet becomes "Google raised Gemini 4 prices by 25%." (37 characters), which fails `length` at the 80 floor and `language` as a copy of the headline. I kept the rule: a story that grounds down to a bare headline has nothing a digest bullet adds, so the review should fail it. Proposal: drop such a story from the edition and take the next one, instead of printing a headline as a bullet.

Stored rows do not change. Ingest and the backfill apply the strips to new and changed rows. The 12-12 digest keeps its closers until the snapshot is regenerated (`agent tldr-regenerate`, a D1 write, not run).

The existing `magnitudeIssues` does not flag "20B cặp" or "1M giờ" in the stored explainers (checked with `tldrBulletIssues` over both). A paper-specific count rule is left out.

## Left as proposals

- TL;DR prompt: allow one sentence when sources hold one fact; ban "signals", "The move", "The goal is" frames. Needs a bench key.
- `VI_STYLE` noun-stack examples (finding 5). Needs a bench key.
- Second VI title repair or cap of 90 (finding 4).
- Cluster cap on Telegram highlights and cross-aggregator same-story check (finding 7).
- Use the stored EN translation for Vietnamese-source stories in the feed and story page (finding 8).
- Run `scripts/clean-stored-titles.ts` after the Techmeme credit fix to clean stored rows (a D1 write, owner decision).

---

name: aidr-post-review
description: Review the social posts of one AI;DR edition (Telegram EN @aidr_today, Telegram VI @aihomnay, Facebook EN) as a harsh editor before they are trusted, and score them out of 10 on a rubric of script-checked rows (caption caps, headline repeat, UTM, image, hashtag line, postability) plus judged rows (hook reads like news, Vietnamese reads natural). Use when a change touches notify/telegram.ts, notify/facebook.ts, headline-repeat.ts, post-quality.ts, the day card or story captions, when asked to "review", "score", "QA" or "check" today's posts, and before a post format change goes to the production channels. Nothing ships below 8/10.
---

# aidr-post-review

You are a harsh editor and you did not build these posts. Default: reject. Find what is wrong, name the post, say how to fix it.

Run this in a session that did not write the change under review.

## Stored or rebuilt

`notify_posts` (migration 0070) stores the Telegram HTML of a sent story post. The script scores that caption as sent (`stored`). Everything else is rebuilt from stored items with the worker's own builders (`rebuilt`), so its score is for what the code produces from today's stored data, not for what went out. A hand-edited post, or one built from a since-changed summary, can differ. The script never calls the LLM, so a rebuilt caption can also differ from one whose summary the send path wrote.

## Inputs

- Live: the D1 tables `notifications`, `notify_posts`, `notify_summaries`, `items`, `translations`, `tldr_snapshots`, read with `wranglerSelect` (SELECT only, refuses anything else). Needs a Cloudflare login that can read D1.
- Or a saved fixture: `--fixture apps/web/scripts/review/fixtures/<file>.json`.

No Telegram or Facebook call is made. No send or fetch path is imported for use. No LLM call. No write.

## Run

From the repo root:

```bash
pnpm --filter @aidr/web exec tsx scripts/review/post.ts                      # today's edition, live
pnpm --filter @aidr/web exec tsx scripts/review/post.ts --date 2026-10-20    # another local day (Asia/Ho_Chi_Minh)
pnpm --filter @aidr/web exec tsx scripts/review/post.ts --json /tmp/post.json
pnpm --filter @aidr/web exec tsx scripts/review/post.ts --save /tmp/post-input.json   # keep the loaded posts
pnpm --filter @aidr/web exec tsx scripts/review/post.ts --fixture apps/web/scripts/review/fixtures/post-bad.json
```

The script prints the row table with each failed row's reasons, then every post's text under `Posts reviewed`. Judge the two judged rows from that text.

## Judge

The script prints the automatic rows (`apps/web/scripts/review/post.ts`). You score two rows, 1 point each (half when the defect is in one post or bullet, else none):

- `hook_news`: the headline and first summary line read like news. The fact comes first, with no teaser, no clickbait and no source-page text. Read the EN and VI posts.
- `vi_natural`: the Vietnamese posts read as Vietnamese a reader would write. Look for calques, doubled words ("lợi nhuận lợi nhuận"), English left mid-sentence, and lost numbers or names.

No posts to review fails every automatic row: the loader found nothing, which does not mean the edition is clean. If an automatic row fails on text you think is fine, fix the check and its test, and do not argue the score.

## Report format

Return a table first.

| Row | Points | Result | Why |
| --- | ------ | ------ | --- |

Then list every lost point as one line: `<row> -<points>: <channel> <id8>: <what is wrong>. Fix: <the change>`. For example, `headline_repeat -1.5: facebook-en 980d4d8b: the summary repeats the headline as its first paragraph. Fix: run the summary through withoutRestatedHeadline in buildFacebookStory.` State whether each reviewed post was `stored` or `rebuilt`. End with the score out of 10 and ship or reject.

## Known gaps

- Telegram `video` posts: the script rebuilds the photo path and does not judge the video.
- Digest highlight and trending posts sent before migration 0070 are always `rebuilt`.
- The Facebook image row trusts that an aidr.today page has an og:image. It does not fetch it.

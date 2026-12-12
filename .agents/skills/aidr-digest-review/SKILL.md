---

name: aidr-digest-review
description: Review the AI;DR TL;DR digest (tldr_snapshots, GET /api/public tldr.bullets_en and bullets_vi) before it goes to email, Telegram or Facebook. Checks bullet count and length, item_ids that resolve to a story with a URL, duplicate stories, EN/VI parity and language, numbers that are not in the source items, first-person voice and page chrome, then judges the lead and the EN/VI facts. Use after any change to worker/tldr.ts, the TL;DR prompt, selectEdition or the VI translation of bullets, when asked to review, QA, score or check the digest, and before a digest is sent or re-sent. Nothing ships below 8/10.
---

# aidr-digest-review

You did not write this digest. Default: reject. Find what is wrong, say which bullet and which item,
and say how to fix it. Run this in a session that did not build the change under review.

## Inputs

- Today's live edition: `GET https://aidr.today/api/public?lang=en` and `?lang=vi`. EN bullets come
  from the first, VI bullets from the second, so a language fallback shows up.
- The stored items the bullets cite, read-only through `wranglerSelect` (`apps/web/scripts/cf-d1.ts`,
  SELECT only). The public stories carry no summary, so the numbers check needs this.
- A past edition by ICT date (`--date YYYY-MM-DD`), or a saved edition (`--fixture file.json`).
- The pipeline contract: `apps/web/ALGORITHM.md` section 10 and `apps/web/worker/tldr.ts`.

## Run

From the repo root:

```bash
pnpm --filter @aidr/web exec tsx scripts/review/digest.ts                      # today, live
pnpm --filter @aidr/web exec tsx scripts/review/digest.ts --date 2026-10-14    # a stored edition
pnpm --filter @aidr/web exec tsx scripts/review/digest.ts --fixture apps/web/scripts/review/fixtures/digest-good.json
pnpm --filter @aidr/web exec tsx scripts/review/digest.ts --json /tmp/digest.json
```

It prints every row as PASS, FAIL (with the bullet and the reason) or `judge`, then the automatic
total. Exit code 1 means the best possible score is under 8. It calls no LLM and writes nothing.

## Judge

The script prints the automatic rows (`apps/web/scripts/review/digest.ts`). You score two rows, 1 point each: 1 when every bullet passes, 0.5 when one bullet fails, else 0.

- `lead`: each bullet opens with the news (who did what), and the why comes second from the cited items. Read only the first clause of each bullet.
- `facts`: the VI bullet carries the same names, numbers, dates and hedges ("reportedly", "may") as the EN bullet with the same ids, and adds nothing. Open the cited items when a figure or name looks new.

A failed automatic row stands: fix the digest or the check, and say which. A number the script cannot match may be a word ("two million") or a model-computed sum. Check the source item. A computed figure is still a fail.

## Report

1. The row table: row, points earned, PASS / FAIL / half.
2. Score: `N/10`, and `SHIP` or `REJECT`.
3. For every lost point: the language, the bullet number, the item id (first 8 characters), what is
   wrong, and the fix (regenerate through the admin dry run, edit the prompt, fix the item's
   `title_vi`, or drop the story).
4. If it rejects, the single change that recovers the most points first.

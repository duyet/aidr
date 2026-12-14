---

name: aidr-explain-review
description: Review the AI;DR Explain text (story_explain rows, GET /api/public story explain) before EXPLAIN_ENABLED is turned on, and review on-device Explain answers the same way. Checks every field is present, within length, in the right language, free of unsourced numbers, terms outside the story, first person, URLs, emoji, advice and a copy of the summary, then judges accuracy, plainness and natural wording. Use after any change to worker/explain, the Explain prompt or the explain model chain, when asked to review, QA, score or check Explain, and before the flag flips. Nothing ships below 8/10.
---

# aidr-explain-review

You did not write this prompt. Default: reject. Find what is wrong, say which story and which field,
and say how to fix it. Run this in a session that did not build the change under review.

## Inputs

- Prepared text: the latest `story_explain` rows and their stories, read-only through `wranglerSelect`
  (`apps/web/scripts/cf-d1.ts`, SELECT only). Run it once per language.
- On-device answers: a JSON file `{"answers": {"<item id>": {"en": {...}, "vi": {...}}}}`, scored
  against the same stories.
- The contract: `apps/web/ALGORITHM.md` section 10f, `apps/web/worker/explain/parse.ts` and
  `plans/ios-explain-phase2.md` R1.

## Run

From the repo root:

```bash
pnpm --filter @aidr/web exec tsx scripts/review/explain.ts --lang en --stories 30
pnpm --filter @aidr/web exec tsx scripts/review/explain.ts --lang vi --stories 30
pnpm --filter @aidr/web exec tsx scripts/review/explain.ts --lang en --fixture answers.json --provenance on_device
pnpm --filter @aidr/web exec tsx scripts/review/explain.ts --lang vi --stories 30 --json /tmp/explain-vi.json
```

It prints every row as PASS, FAIL (with the story and the reason) or `judge`, the automatic total,
then each story with its answer for you to read. Exit code 1 means the best possible score is under 8,
or the language row failed. It calls no LLM and writes nothing. Do not flip `EXPLAIN_ENABLED`
from this skill: report SHIP or REJECT and let the owner flow decide.

## Judge

Three rows, 1 point each: 1 when every story passes, 0.5 when one story fails, else 0.

- `accuracy`: the answer says nothing the story does not, besides a plain definition of a term.
- `plain`: `simple` reads for a non-expert; `why` gives a consequence, not the headline again.
- `natural`: EN is plain English; VI follows the house style with no translationese (run it
  through `aidr-unslop`).

A failed automatic row stands: fix the answer or the check, and say which. The language row must be
full in both languages ("no answer in the wrong language").

## Report

1. Per language, the row table: row, points earned, PASS / FAIL / half.
2. Score per language: `N/10`, and `SHIP` or `REJECT`.
3. For every lost point: the language, the story id (first 8 characters), the field, what is wrong,
   and the fix (prompt, parser rule, or drop the story).
4. If it rejects, the single change that recovers the most points first.
5. On-device VI under 8: say to ship with on-device VI off and prepared VI on, as the plan says.

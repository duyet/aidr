# Scorer signal evals, 2026-12-03 (#918, #919, #832)

Offline evals for three open ranking and scoring tickets. Nothing here
shipped: no candidate beat production without a regression. The numbers
below are what to quote before the next attempt.

## Setup

- Data: production D1, read-only SELECTs. Gold window is the 14 days to
  2026-10-16 12:00 UTC (`rank-replay --end 2026-10-16T12:00:00Z`), so all
  659 stories of `scripts/fixtures/rank-kinds/gold.json` are live in the
  replay. The window has 2,197 published stories. On stored scores it
  reproduces the #917 table within half a point: base to `base+K4`
  moves rise@10 from 0.488 to 0.542 and fall@10 from 0.146 to 0.097.
- Model: `typesafe/jev` (served as `jev-1.14.0`) on
  `ANYROUTER_LOCAL_API_KEY`, production score questions, one call per
  story, concurrency 2 with retry on 429. Every story in the window was
  scored again (`scripts/score-signal-eval.ts`). At concurrency 5 the eval
  key returned 429 on 444 of the first 917 calls. At concurrency 2, with
  retries, every story was answered.
- Jev has moved since October: fresh importance differs from the stored
  value by 0.47 on average, and fresh argmax quality equals the stored one
  on 1,474 of 2,197 stories. So every comparison below puts fresh answers
  in both arms (`rank-replay --overrides`), never fresh against stored.

### Noise floor (30 stories scored twice)

| signal | mean abs diff | max | share changed |
|---|---|---|---|
| importance | 0.02 | 0.11 | 0.30 |
| quality, argmax (production) | 0.20 | 4.00 | 0.10 |
| quality, probability-weighted | 0.05 | 0.38 | 0.30 |
| kind (#919 question) | | | 0.03 |

Adding the `kind` question to the same call moves importance by 0.08 and
quality (weighted) by 0.14 on average, changes the category of 2 of 30
stories, and adds 283 input tokens per call (1,559 to 1,842).

## #918: Jev gives HN quality 0

Still true: 129 of 197 HN stories published in the 14 days to 2026-12-03
have `llm_quality = 0` (65%). In the gold window it is 154 of 225 (68%)
stored and 143 of 225 (64%) fresh.

Cause: the quality answer is bimodal for reader-site stories (most mass on
0 and 4), and `scoreLevelIndex` reads Jev's numeric `score` through
`scoreNorm`, which takes the most likely level. A test story with source
`hn` got 0.26 on level 0 and 0.29 on level 4. Read with argmax, that is 4. Its
expected level is 2.63. Read as the probability-weighted level (as
`importanceFromJev` already reads importance), no HN story is at 0.

| group | n | argmax q0 | argmax mean | weighted mean |
|---|---|---|---|---|
| hn | 225 | 64% | 1.72 | 2.66 |
| lobsters | 109 | 56% | 1.89 | 3.15 |
| other | 1,863 | 1% | 5.72 | 4.91 |

The weighted decode lifts the HN quality factor by 7% on average and
lowers every other source by 3.7%.

Replay, gold window, fresh Jev answers in every row:

| formula | rise@10 | rise@30 | fall@10 | tldr@8 | dup/30 | >36h | 5v->top5 |
|---|---|---|---|---|---|---|---|
| production, argmax quality | 0.544 | 0.420 | 0.095 | 0.431 | 0.22 | 0.23 | 0.94 |
| production, weighted quality | 0.540 | 0.423 | 0.099 | 0.442 | 0.22 | 0.22 | 0.94 |
| production + reader floor 4 (`Q4`) | 0.536 | 0.420 | 0.096 | 0.443 | 0.20 | 0.24 | 0.92 |

On stored scores, `Q4` moves rise@10 from 0.542 to 0.539 and fall@10 from
0.097 to 0.101 (`Q5`: 0.531 and 0.105).

Verdict: not shipped. Neither the floor nor the decode beats production
on the gold set. The decode moves rise@10 and fall@10 by 0.004 each, the
wrong way, against the 0.054 rise@10 gain `K4` made in #917. It does not lose rise stories, so
it is a candidate only if the owner wants HN quality read honestly for
its own sake. That change is `worker/systemone.ts` (`scoreJudgmentFromJev`
quality through a weighted decode like `importanceFromJev`) plus a
monitored rollout, because every source's quality moves.

## #919: drama and breaking from the scorer

Jev was asked one extra choice question (`KIND_QUESTION` in
`scripts/score-signal-eval.ts`: release, drama, breaking, research,
product, business, policy, other; the definitions follow the gold rules).
Against the gold set (659 of 659 answered):

| kind | predicted | correct | precision | gold | recall |
|---|---|---|---|---|---|
| drama | 101 | 77 | 76% | 101 | 76% |
| breaking | 31 | 20 | 65% | 37 | 54% |

The bar is 85% precision. The headline regex it was meant to replace was
56%. Drama false positives: 18 are gold neutral/other and 2 neutral/policy.
Breaking false positives: 5 neutral/policy, 3 neutral/other, and 3 that
the gold set calls drama.

Replay, gold window, fresh Jev answers, 1.2× factor on the scorer kind:

| formula | rise@10 | fall@10 | dup/30 | >36h | drama share | release share | breaking share |
|---|---|---|---|---|---|---|---|
| production | 0.544 | 0.095 | 0.22 | 0.23 | 14.5% | 21.2% | 6.9% |
| + drama (`JD`) | 0.572 | 0.090 | 0.27 | 0.22 | 20.6% | 20.2% | 6.2% |
| + breaking (`JB`) | 0.540 | 0.091 | 0.24 | 0.23 | 13.6% | 20.8% | 8.9% |
| + both (`JDB`) | 0.569 | 0.087 | 0.29 | 0.22 | 19.5% | 19.6% | 8.2% |

Verdict: not shipped. Precision is under the bar for both kinds. `JD`
does lift drama and the rise share, but duplicate slots in the top 30
rise from 0.22 to 0.27. That is the guard that rejected `K7` in #917.
The release, research and tech shares also fall. The factor is weighted
on the gold set it is judged on, so the lift is an upper bound.

## #832: importance band recalibration

`scripts/importance-eval.ts --rubric` scored three band texts with Jev:
production (`r0`), the reverted #813 bands (`r813`), and #813 with the
7-8 list made open and given product-launch and research routes (`r832`,
`scripts/fixtures/importance-rubrics/`). Two sets were scored:

- the 72-row fixture, which is the 50 rows of
  `scripts/fixtures/importance-eval.json` plus `importance-eval-832.json`
  (the 20 rows #813 added, and the two stories #832 names as too low);
- 150 random stories scored in the 7 days to 2026-12-03.

| set | rubric | mean | p7 (≥ 7) | band hits | MAE | negatives ≥ 7 |
|---|---|---|---|---|---|---|
| fixture | r0 | 5.58 | 33.3% | 50/72 | 0.45 | 10 |
| fixture | r813 | 4.82 | 13.9% | 52/72 | 0.40 | 3 |
| fixture | r832 | 4.93 | 13.9% | 56/72 | 0.34 | 3 |
| real 150 | stored | 5.95 | 22.7% | | | |
| real 150 | r0 | 5.81 | 21.3% | | | |
| real 150 | r813 | 5.10 | 16.7% | | | |
| real 150 | r832 | 5.15 | 16.0% | | | |

The 7-day production range is p7 17.9% to 33.4% and a mean of 5.57 to
6.10 (excluding marketbrief and huggingnews: 4.8% to 21.0%). On the
same 150 stories, the share without those two sources was 10.7% (r0),
5.4% (r813) and 7.1% (r832).

Verdict: not shipped. `r832` is the best band text on the fixture: 56
band hits, MAE 0.34, and 3 negatives at 7 or above where production has
10. On real stories, though, it drops the mean to 5.15 and p7 to 16.0%,
below the range. The new routes also did not lift the stories #832
named: the Lean proof went from 5.04 to 6.96, and the Meta open model on
Macs fell from 7.23 to 6.86. Gemini 4 Argon fell from 9.52 to 7.98. That
is under 8, which is a frontier flagship tripping the #813 downward
trigger. The three negatives still at 7 or above under `r832` are
FLUX 3 Klein 7.03, "Nvidia and AMD Lobby Trump" 7.80 and "OpenAI and
Meta Leaders Warn" 7.19. The next attempt has to keep the flagship end
(9-10) where `r0` has it and cut only the 4-6 negatives.

## Reproduce

From `apps/web`, with `$S` a scratch directory:

```bash
pnpm exec tsx scripts/score-signal-eval.ts fetch --end 2026-10-16T12:00:00Z --out $S/items.json
pnpm exec tsx scripts/score-signal-eval.ts run --items $S/items.json --cache $S/calls.jsonl --concurrency 2
pnpm exec tsx scripts/score-signal-eval.ts run --items $S/items.json --cache $S/calls.jsonl --sample 30 --tag repeat
pnpm exec tsx scripts/score-signal-eval.ts run --items $S/items.json --cache $S/calls.jsonl --sample 30 --tag nokind --no-kind
pnpm exec tsx scripts/score-signal-eval.ts report --items $S/items.json --cache $S/calls.jsonl \
  --repeat-tag repeat --no-kind-tag nokind --overrides-out $S
pnpm exec tsx scripts/rank-replay.ts --end 2026-10-16T12:00:00Z --cache $S/replay.json \
  --overrides $S/overrides-argmax.json --formulas production,base+K4+Q4,base+K4+JD,base+K4+JB,base+K4+JDB
pnpm exec tsx scripts/rank-replay.ts --end 2026-10-16T12:00:00Z --cache $S/replay.json \
  --overrides $S/overrides-expected.json --formulas production
pnpm exec tsx scripts/importance-eval.ts --paths jev --concurrency 1 --out $S/r832.json \
  --fixture scripts/fixtures/importance-eval.json,scripts/fixtures/importance-eval-832.json \
  --rubric scripts/fixtures/importance-rubrics/r832.json
```

About 2,400 Jev calls in total. The real-story sample is `ORDER BY random()`,
so a rerun draws other stories.

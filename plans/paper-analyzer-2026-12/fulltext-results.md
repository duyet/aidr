# Paper decks on full text: results (2026-12-14)

Input B: abstract, Hugging Face summary, Papers with Code, author thread and
the arXiv HTML full text cut by `pickSections`. Eval set: the 10 papers of
unit 1 (`unit1-results.md`). Held-out set: 5 Hugging Face daily papers from
Dec 7 to 11 (2612.09310, 2612.04464, 2612.07395, 2612.13700, 2612.11702).
A cell passes when `parseDeck` accepts the deck within 2 attempts; a
Vietnamese deck runs only after its English deck passes. Local AnyRouter key
through `scripts/bench-env.ts`, `scripts/paper-deck-eval.ts run`.

Bar: 8/10 English and 7/10 Vietnamese.

## Tokens

|                     | Whole full text | After `pickSections` |
| ------------------- | --------------- | -------------------- |
| Per paper (chars/4) | 9,700 to 57,000 | 3,800 to 5,500       |

Cutting everything after the conclusion changed one paper (2612.05701,
19,836 to 15,743 characters).

## Models (input B, eval set, English unless noted)

| Model                                         | Price per 1M in/out | Result                                                      |
| --------------------------------------------- | ------------------- | ----------------------------------------------------------- |
| openai/gpt-6-luna                             | $0.05 / $0.25       | 8/10 EN, 4/10 VI (35 s first token)                         |
| meta/muse-ember-1.1 (free)                    | 0                   | 1/9 at 120 s first token; provider errors after 80 to 120 s |
| nvidia/nemotron-3-ultra-550b-a55b (free)      | 0                   | 0/10; fast, far over caps                                   |
| nvidia/nemotron-3.5-super-vl-120b-a12b (free) | 0                   | 0/10; broken structure                                      |
| nvidia/nemotron-3.5-lightning-30b-a3b (free)  | 0                   | 0/6; first-token timeouts                                   |
| moonshotai/kimi-k3.1-pro (free)               | 0                   | 429 on every call                                           |
| openai/gpt-oss-20b (free)                     | 0                   | 413 on every call                                           |
| deepseek/deepseek-v4-flash                    | $0.04 / $0.08       | not measured: 403, BYOK only on the local key               |
| anthropic/claude-haiku-5-5                    | $0.10 / $0.50       | not measured: 403, BYOK only on the local key               |

The chain `meta/muse-ember-1.1,openai/gpt-6-luna` served every passing
cell from luna; muse added 80 to 120 s to each attempt it failed.

## Levers (openai/gpt-6-luna)

Each row is one run. Runs of the same code differ by up to 4 cells, so
compare pooled rows, not single draws.

| Code                                                               | Eval EN              | Eval VI       | Held-out EN | Held-out VI |
| ------------------------------------------------------------------ | -------------------- | ------------- | ----------- | ----------- |
| L1: 120 s first token, drop after conclusion, JSON stray-brace fix | 9, 5, 7 of 10        | 7, 5, 5 of 10 | 0, 4 of 5   | 0, 3 of 5   |
| L2: L1 with caps raised 10% and dense lede 160                     | 7/10 (2 lost to 502) | 7/10          |             |             |
| L3, L3b: prompt edits                                              | about 6 to 7/10      |               | 4/5 (L3b)   |             |
| S: L1 + retry rewrites only over-cap fields                        | 6/10                 | 5/10          | 3/5         | 3/5         |
| M: S + drop an unmarked English term while 6 remain                | 5, 8 of 10           | 3, 8 of 10    | 4, 3 of 5   | 2, 2 of 5   |
| N (shipped): M + name unmarked terms beside cap failures           | 9, 7 of 10           | 7, 5 of 10    | 5, 3 of 5   | 3, 3 of 5   |

Pooled: L1 code 21/30 EN and 17/30 VI on the eval set; shipped code 16/20 EN
and 12/20 VI on the eval set, 8/10 EN and 6/10 VI held out. English meets
the bar on average; Vietnamese does not (6/10 against 7/10). L2 and L3 were
reverted.

Vietnamese failures on the shipped code (last attempt): stutter or garbled
text 3, an English-kept term translated 3, an untraced number on a visual 2,
a cap 1.

## Caps

No cap changed. At the current caps the prototype already overflows on 23
of 46 English phone slides (393 px) and 22 of 46 desktop slides. Slides
with a diagram of more than 3 entries overflow on phone 11 of 12 times
whether the lede is 160, 180 or 200 characters: the diagram, not the lede,
is what overflows. Padding the idea from 110 to 120 characters raised phone
overflow from 28 to 32 of 46.

## Cost per deck (shipped code, 4 runs)

|            | Prompt tokens (median, all attempts) | Output tokens | Seconds (median) | USD (mean) |
| ---------- | ------------------------------------ | ------------- | ---------------- | ---------- |
| English    | 6,629                                | 2,071         | 60               | 0.00099    |
| Vietnamese | 5,622                                | 2,354         | 47               | 0.00111    |

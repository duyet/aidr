# Model and prompt upgrade, 2026-12

Status (2026-12-14, ecb98a80): OWNER-ONLY. Harness, chain changes and the 919 kind eval are on master; the open items are owner decisions and one unrun experiment.

Item status (2026-12-14):

- DONE: Harness (blind panel, en-summary and explain steps, cost per day): 3aab74a1, `scripts/model-bench.ts`.
- DONE: en-summary 25 to 30 words: `worker/en-summary.ts:107`.
- DONE: `ANYROUTER_MODEL` Haiku replaces GLM: 6f5c014d, `wrangler.toml:245`.
- DONE: Translate tail hotfix (Sonnet third id): `wrangler.toml:292`.
- DONE: Cluster failed chain is a no-answer, 403 is a provider error: in 3aab74a1.
- OWNER-ONLY: Decisions 1-5: Gemma or Sonnet as translate head (about $6.4 a day), Sonnet for explain (about $0.19 a day), own score-fallback chain, DeepSeek BYOK 403; a reorder needs an `algorithm.ts` entry.
- DONE: Decision 6 English translate chain has 2 ids: matters only when translation review returns (still off).
- PARTIAL: TL;DR closer experiment: prompt rule rejected; deterministic closer gate shipped (43f4e89b); the same-run A/B rep was never run.
- OWNER-ONLY: Issue #918 (HN at q0): the floor is an owner call.
- DONE: Issue #919 kind eval: `apps/web/scripts/kind-eval.ts` is on master (fbc0d213, feat/919-jev-kind-2); branch feat/919-jev-kind is SUPERSEDED.
- OWNER-ONLY: Issue #832 importance rubric experiment: scoring product call; next experiment not run.
- DONE: `model-prompt-upgrade-2026-12.evals.jsonl`: 22 lines; regenerate only after a new bench run.

Owner request: "improve more prompt, using more good models for translate and algo of the aidr pipelines".
Branch `feat/model-prompt-upgrade`. Hotfix `fix/translate-chain-tail` (deployed as b33371e7) is separate.

## What changed

| change                                                                                                                                                                                                                                                                                                                       | where                                                                                                                                    | evidence                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Harness: blind two-judge panel (Claude Sonnet 5.5 = jA, GPT-5.6 Luna then GPT-6.1 Sol = jO, minus the candidate's own family), new `en-summary` and `explain` steps, `review/*.ts` deterministic checks on translate and TL;DR, `--retries`, judge coverage gate (0.9), per-attempt latency, cost per day                    | `apps/web/scripts/model-bench*`                                                                                                          | this file                                                |
| Results in AnyRouter task-evals JSONL (`model, task, language, topic, score, samples, date, source, harness`): score is quality over answered cases, repeated runs pooled, at least 6 cases. Availability (served share, failures) is only in this file's tables, so Gemma's and the free models' failures do not show there | `scripts/model-bench.ts` `jsonl()`, `plans/model-prompt-upgrade-2026-12.evals.jsonl` (rebuilt with `model-bench.ts report <runs> --out`) | see file                                                 |
| 403 counts as a provider error, so a BYOK refusal is not scored as a bad answer                                                                                                                                                                                                                                              | `scripts/model-bench.ts`                                                                                                                 | DeepSeek flapped 403 all day                             |
| Cluster step marks a failed chain (model null) as no answer instead of a "no duplicates" verdict                                                                                                                                                                                                                             | `scripts/model-bench/steps.ts`                                                                                                           | glm and nemotron timeouts had scored as empty answers    |
| English card summary prompt says 150 to 180 characters is 25 to 30 words and asks the model to count and cut past 30                                                                                                                                                                                                         | `worker/en-summary.ts`                                                                                                                   | A/B below, 2 reps on DeepSeek                            |
| `ANYROUTER_MODEL`: `deepseek/deepseek-v4-flash,anthropic/claude-haiku-5-5,openai/gpt-5.6-luna` (Haiku replaces `z-ai/glm-latest`)                                                                                                                                                                                            | `wrangler.toml`                                                                                                                          | glm 0 of 10 in prod 48h, Haiku 86 of 86 in bench, 2 reps |
| Hotfix (other branch): `ANYROUTER_TRANSLATE_MODEL` gains `anthropic/claude-sonnet-5-5` as a third id                                                                                                                                                                                                                         | `fix/translate-chain-tail`                                                                                                               | Sonnet 24 of 24 translate and summarize calls            |

Not changed, with reasons: the translate head (Gemma, owner choice), the TL;DR prompt and model, the explain model, `VI_STYLE`, `ANYROUTER_ENGLISH_TRANSLATE_MODEL` (2-id cap).

## Method

- Fixtures, frozen from prod D1 with SELECT only: 39 translate cases (5 accepted reader suggestions, 12 knowledge-rule gold, 22 recent; 38 have the stored English summary), 6 TL;DR editions (12-07 to 12-12, 16 items each), 65 score cases with a gold importance band, 30 cluster cases (silver `duplicate_of`).
- Every step calls the production function (`translateItems`, `summarizeEnglishBatch`, `generateTldr`, `callExplain`, `scoreBatchPrompt`, `clusterSimilar`) with a one-id chain, through the AnyRouter local key.
- Quality is per step, 0 to 1. Judged steps mix deterministic checks (`review/vi.ts`, `review/digest.ts`, `en-summary.ts` gate) with the blind rubric. Rubrics: VI natural, faithful, terms; EN summary grounded, informative, clear; TL;DR grounded, informative, natural VI; explain grounded, plain, language.
- Judge calibration: both judges scored DeepSeek, so it is the anchor. jO runs higher than jA (translate 0.720 against 0.654, TL;DR 0.792 against 0.683). Cross-family rows are compared only through the anchor under the same judge, and gaps under 0.05 count as noise.
- "q answered" is quality over the cases a model answered; "served" is the share it answered. A model that 429s is not a bad writer; it is an unavailable one, and the two are reported apart.
- Rate limits: the free models and Gemma were rerun alone at concurrency 1 with retries. Their failures (429, invalid JSON, 35 s timeouts) persisted, so they are availability, not contention.
- $/day = list price per unit × prod volume from 48 h of `llm_calls` (translate 165 batches, summarize 89, TL;DR 7, explain 9, cluster 44, score fallback 23). Billed $ was 0 for every row: the workspace routes these ids on BYOK.

## Results

### translate EN→VI (39 stories, 13 batches of 3)

| model                                 | served          | q answered | jA    | jO    | checks clean | call p50 / p95 s | attempt errors     | $/day if it served all |
| ------------------------------------- | --------------- | ---------- | ----- | ----- | ------------ | ---------------- | ------------------ | ---------------------- |
| anthropic/claude-sonnet-5-5           | 1.00            | **0.859**  | –     | 0.833 | 1.00         | 14.1 / 21.7      | 0/14               | 6.42                   |
| anthropic/claude-haiku-5-5            | 1.00            | 0.761      | –     | 0.736 | 0.97         | 11.2 / 35.0      | 7/28               | 0.50                   |
| deepseek/deepseek-v4-flash (prod 2nd) | 1.00            | 0.716      | 0.654 | 0.720 | 0.85         | 3.8 / 9.5        | 0/20               | 0.056                  |
| openai/gpt-5.6-luna                   | 1.00            | 0.707      | 0.622 | –     | 1.00         | 12.3 / 33.3      | 0/17               | 0.27                   |
| google/gemma-latest (prod head)       | 0.31            | 0.687      | 0.618 | 0.683 | –            | 25.6 / 34.0      | 44/48              | 0.003                  |
| nvidia/nemotron-3-ultra (free)        | 1.00 (12 cases) | 0.638      | –     | –     | –            | 27.5             | 1/8                | 0                      |
| meta/muse-ember-1.1 (free)            | 0.17            | 0.269      | –     | –     | –            | 14.9             | 48/50 invalid JSON | 0                      |
| moonshotai/kimi-k3.1-pro (free)       | 0               | –          | –     | –     | –            | –                | 13/13 timeouts     | 0                      |

Reading: Sonnet is the only clear quality step up (jO 0.833 against DeepSeek's 0.720 on the same judge). Gemma writes Vietnamese about as well as DeepSeek on the cases it answers (jA 0.618 against 0.654, jO 0.683 against 0.720, within noise), but it answered 31% of cases and failed 44 of 48 attempts. In prod over 48 h it served 32 of 179 translate attempts (18%). No free model is usable.

### English card summary (39 stories)

| model                                                 | served      | q answered     | gate clean (first pass) | over 200 chars | call p50 s | $/day |
| ----------------------------------------------------- | ----------- | -------------- | ----------------------- | -------------- | ---------- | ----- |
| anthropic/claude-sonnet-5-5                           | 1.00        | **0.928**      | 0.97                    | –              | 7.3        | 1.17  |
| openai/gpt-5.6-luna                                   | 0.31 (503s) | 0.877          | 1.00                    | –              | 30.6       | 0.013 |
| anthropic/claude-haiku-5-5                            | 1.00        | 0.816          | 0.62                    | 0.38           | 5.1        | 0.028 |
| deepseek/deepseek-v4-flash, old prompt (prod)         | 1.00        | 0.691          | 0.56 to 0.72            | 0.23 to 0.41   | 3.7        | 0.006 |
| deepseek/deepseek-v4-flash, new prompt                | 1.00        | 0.787 to 0.808 | 0.77 to 0.85            | 0.08 to 0.15   | –          | 0.006 |
| free: nemotron-3-ultra, muse-ember-1.1, kimi-k3.1-pro | 0           | –              | –                       | –              | –          | 0     |

### TL;DR (6 editions) and explain

| step    | model                       | served      | q answered | jA    | jO    | $/day |
| ------- | --------------------------- | ----------- | ---------- | ----- | ----- | ----- |
| tldr    | openai/gpt-5.6-luna (prod)  | 1.00        | 0.823      | 0.708 | –     | 0.021 |
| tldr    | deepseek/deepseek-v4-flash  | 1.00        | 0.833      | 0.683 | 0.792 | 0.004 |
| tldr    | anthropic/claude-sonnet-5-5 | 1.00        | 0.831      | –     | 0.875 | 0.62  |
| tldr    | anthropic/claude-haiku-5-5  | 0.33        | –          | –     | –     | –     |
| explain | openai/gpt-5.6-luna (prod)  | 1.00        | 0.699      | 0.607 | –     | 0.009 |
| explain | anthropic/claude-sonnet-5-5 | 0.96        | **0.902**  | –     | 0.946 | 0.19  |
| explain | anthropic/claude-haiku-5-5  | 0.58        | 0.796      | –     | 0.917 | 0.004 |
| explain | deepseek/deepseek-v4-flash  | 0.17 (403s) | –          | –     | –     | –     |

TL;DR: the three models that answered are within 0.01; no change. Explain: Sonnet beats luna, but on different judges (luna can only be judged by jA), so the gap is not proven; an owner call at about $0.19 a day.

### score (chat fallback behind Jev, 65 cases) and cluster (30 cases), two or three runs

| model                                  | score q           | band hit    | importance ρ | cluster F1                  | attempt errors | p50 s      | $/day |
| -------------------------------------- | ----------------- | ----------- | ------------ | --------------------------- | -------------- | ---------- | ----- |
| anthropic/claude-haiku-5-5             | **0.767 / 0.806** | 0.74 / 0.80 | 0.87         | 0.549 / 0.549 / 0.611       | 0/116          | 3.1 to 5.4 | 0.019 |
| openai/gpt-5.6-luna                    | 0.734             | 0.66        | 0.85         | 0.471 / 0.539               | 0/73           | 3.5 to 8.0 | 0.023 |
| deepseek/deepseek-v4-flash (prod head) | 0.678 / 0.622     | 0.60 / 0.52 | 0.76         | **0.646 / 0.593\* / 0.646** | 6/118          | 1.6 to 3.2 | 0.005 |
| z-ai/glm-latest (prod 2nd, removed)    | 0                 | –           | –            | 0                           | 8/8 timeouts   | 20         | –     |
| nvidia/nemotron-3-ultra (free)         | 0.072             | –           | –            | 0.274\*                     | 25/43 timeouts | 16 to 20   | 0     |

\* Runs before the cluster-step fix scored a failed call as an empty "no duplicates" answer: DeepSeek's second run had 4 failed calls and nemotron 13 of 30, so those F1s are low by their failures. Haiku and luna had none. The third run (after the fix) is clean.

Prod `llm_calls`, 48 h: cluster DeepSeek 80 of 89, glm 0 of 9 (all timeouts), luna 6 of 9; score fallback DeepSeek 45 of 46, glm 0 of 1. Haiku goes second on `ANYROUTER_MODEL`. DeepSeek stays first: it is best on cluster, and the chain is shared.

## Prompt A/B (same models, same cases, A = base, B = changed)

| prompt                                                                        | model                     | metric                                               | A                                              | B                                              | kept                          |
| ----------------------------------------------------------------------------- | ------------------------- | ---------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------- | ----------------------------- |
| en-summary 25 to 30 words                                                     | DeepSeek, rep 1           | over 200 chars / gate clean / informative            | 0.359 / 0.615 / 0.638                          | 0.154 / 0.769 / 0.606                          | yes                           |
| en-summary 25 to 30 words                                                     | DeepSeek, rep 2           | same                                                 | 0.231 / 0.718 / 0.651                          | 0.077 / 0.846 / 0.619                          | yes                           |
| VI_STYLE last line ("one or two sentences, as long as the user message asks") | Haiku, 37 pairs           | checks clean / faithful                              | 0.892 / 0.536                                  | 0.946 / 0.596                                  | no                            |
| same                                                                          | DeepSeek, 24 pairs        | checks clean / faithful                              | 0.792 / 0.568                                  | 0.708 / 0.500                                  | no (regresses the prod model) |
| TL;DR "lead with the news, no closing reading" (V1)                           | luna, 4 A reps / 3 B reps | editorial closer rate / checks clean / length issues | 0.098 to 0.146 / 0.88 to 0.91 / 0.024 to 0.084 | 0.024 to 0.062 / 0.84 to 0.88 / 0.061 to 0.092 | no                            |
| TL;DR V2 (explicit 80 to 240 bounds)                                          | luna, 2 reps              | same                                                 | –                                              | 0.024 / 0.78 / 0.14                            | no                            |
| TL;DR V3 (old length line kept, lead + second-fact rule)                      | luna, 2 reps              | same                                                 | –                                              | 0.060 / 0.79 / 0.15                            | no                            |
| TL;DR V4 (old text plus only the closer ban)                                  | luna, 2 reps              | same                                                 | –                                              | 0.073 / 0.79 / 0.14                            | no                            |

The en-summary change costs about 0.03 judged informativeness in both reps, for 13 to 15 points more first answers passing the gate (fewer retries and fewer rows left raw).

TL;DR finding: about 1 bullet in 8 ends on the model's own reading ("signals", "underscores", "marks a shift"). Every rule against it removed most of those closers but pushed more bullets outside `review/digest.ts`'s 150 to 270 character band, so none passed the bar "closers down and checks clean no worse". The later variants (V2 to V4) ran 30 to 60 minutes after the A reps with no A rep beside them, so some of their drop may be the model's drift. Next step if wanted: an A rep run beside each B rep, or a deterministic closer check in `review/digest.ts` with a repair retry.

## Cost per day (list price, prod volume)

|                          | before                                                                          | after                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| translate + summarize    | about $0.06 (DeepSeek serves about 90% of answered calls; Gemma is nearly free) | about $0.06 plus Sonnet on what Gemma and DeepSeek miss: $0.4 at the 48 h DeepSeek failure rate (6%), $2.5 at today's worst (a third refused), $7.6 if DeepSeek is gone |
| TL;DR + explain          | $0.03                                                                           | $0.03                                                                                                                                                                   |
| score fallback + cluster | $0.01 (glm cost nothing, but each miss waited 20 s)                             | $0.01 to $0.02                                                                                                                                                          |
| **total**                | **about $0.10**                                                                 | **about $0.5 typical, $2.6 on a day like today**                                                                                                                        |

By branch: almost all of the rise is the hotfix the lead chose (Sonnet as the last translate fallback). This branch adds about $0.01 a day (Haiku in place of glm on the shared chain); the en-summary prompt change costs nothing.

AnyRouter billed $0 on every row because these ids route on BYOK in this workspace. That does not make them free: the owner's own Anthropic, OpenAI and DeepSeek keys pay list price, so the list-price column is the real cost.

Shared dependency: Sonnet (translate tail) and Haiku (shared chain) both run on the Anthropic BYOK key. When that key ran out of credit on 10-29, Sonnet went 404, and both would fail together again. A 404 fails in under a second, so the chain still moves on at once, unlike glm's 20 s timeouts.

## Owner decisions

1. **Gemma as the translate head.** It served 18% of prod translate attempts in 48 h and 31% in the bench, with p50 26 s, so most batches spend 30 s on it before a fallback. Its Vietnamese is not better than DeepSeek's on the cases it answers. Moving DeepSeek or Sonnet first would save that wait; the eval does not show Gemma's Vietnamese as better.
2. **Sonnet as the translate head**, about $6.4 a day: the only model with a clear Vietnamese quality gain (0.859 against DeepSeek's 0.716 and Gemma's 0.687).
3. **Sonnet for explain**, about $0.19 a day (0.902 against luna's 0.699, on different judges).
4. **Score fallback head**: Haiku beat DeepSeek on score in both reps (0.77 / 0.81 against 0.68 / 0.62), but cluster reads the same chain and DeepSeek wins there. Splitting score onto its own chain variable is a code change for a call that runs about 23 times a day behind Jev.
5. **DeepSeek BYOK flapping** (403 "BYOK only", "Provider authentication failed") is an AnyRouter or account issue, reported by the lead.
6. **ANYROUTER_ENGLISH_TRANSLATE_MODEL** keeps 2 ids (`QA_MAX_MODEL_ATTEMPTS`), so it has no third fallback; translation review is paused, so this matters only when review comes back.

## Issues

- #918 (HN items published at q0): 14-day count is 135 of 224 HN items published at quality 0 (60%), Lobsters 5 of 17. The 12-03 measurement found that neither the weighted decode nor the Q4 floor beats production. No change; an owner call on the floor.
- #919 (kind eval): the port of `kind-eval.ts` is a harness only; 12-03 precision drama 76%, breaking 65%, bar 85%. No prod change; owner call.
- #832 (importance rubric): the next experiment (r0's 9 to 10 text with only the 4 to 6 negatives cut, gated on the real sample's p7 and mean) was not run in this round. Haiku's importance ρ 0.87 against DeepSeek's 0.76 on the gold band is the only new data point.

## Reproduce

```bash
cd apps/web
pnpm exec tsx scripts/model-bench.ts run --steps translate-en-vi,en-summary --models deepseek/deepseek-v4-flash --retries 2 --out /tmp/x.json
pnpm exec tsx scripts/model-bench.ts run --steps score,cluster --models anthropic/claude-haiku-5-5 --concurrency 1 --out /tmp/y.json
```

---

name: aidr-vi-translation
description: >
Translate AI news into Vietnamese in the aidr house style, or change the
EN→VI prompt, glossary, and draft gate. Use when the user asks to dịch,
translate to Vietnamese, fix a bản dịch, improve Vietnamese copy, or edit
VI_STYLE, RULES_OVERVIEW, or the translate chain. Also /aidr-vi-translation.
---

# Vietnamese translation

The house style lives in code. Read it before writing or editing a translation. Do not paste a second copy of the glossary into a prompt, a test, or this skill.

Read `apps/web/worker/llm/vi-style.ts` (`VI_STYLE`), `worker/llm/translate.ts` (`RULES_OVERVIEW`), `worker/translation-terms.ts` (`KEEP_ENGLISH_TERMS`), `worker/translation-knowledge.ts` (`viSystemPrompt`) and `worker/translation-draft-check.ts` (`translationDraftIssues`, the repair gate) before you write or edit a translation.

`apps/web/ALGORITHM.md` is the pipeline. Languages do not fall back (`worker/digest/edition.ts`). An empty Vietnamese column stays empty.

## Translate one item

Restate the news the way a Vietnamese tech journalist would say it out loud. Every fact you state is exact: names, numbers, dates, who did what, and hedges such as "may" or "reportedly". Add nothing. The summary carries the main fact only, within the card budget below.

- An unchanged English title is a failed translation unless the title is already Vietnamese.
- `open-source` becomes `mã nguồn mở`. An AI agent stays `AI agent`, never `đại lý` or `đặc vụ`.
- A vague word is not a number. `Countless` is not `hàng triệu`.
- Do not swap who did what. If A accuses B, do not write B's thing of A.
- Write news in the third person, not the source's own voice. A press release's, paper's, or blog's "we", "our", or "I" becomes the company or author the text names, else `nhóm tác giả` for a paper, `tác giả` for a blog post, `hãng` for a company announcement. Never name a speaker the text does not give. "You" the reader becomes `người dùng` or is dropped. Keep the first person only inside a direct quote. Drop a feed footer ("The post … appeared first on …").
- Prefer everyday words (`dùng`, `hãng`) over formalese when they mean the same thing. Split a long English sentence. Drop a repeated subject Vietnamese would omit.
- Only Vietnamese plus the kept English terms. No third-language word (`abonnement` is `gói thuê bao`) and no English word that has a plain Vietnamese one (`các senators` is `các thượng nghị sĩ`).
- `AI lab` and `frontier lab` (a company) stay English, never `phòng thí nghiệm`; a university or wet lab is a `phòng thí nghiệm`. `active parameters` is `tham số kích hoạt`, `autonomy` is `quyền tự chủ` (`tự động hóa` is automation), and `$4.8K` is `4.800 USD`.
- A named conjecture, theorem, or paper title you cannot render with certainty stays in English (`Unique Games Conjecture`).
- A Vietnamese TL;DR bullet carries the same facts as its English twin: every name (co-investors, the source outlet), nothing added (`mạnh mẽ`, `vừa`, `trực tiếp`).

After a draft, run the `aidr-unslop` pass (Vietnamese rules V1 to V16), then run the same checks the worker runs. In a node snippet or a unit test, call `translationDraftIssues` with the stripped source, the candidate, and the knowledge rules. Fix every issue it returns. Do not store a draft that still has issues.

## Change the pipeline

Change the smallest of these, then the test that locks it:

| Change                                                                                                                                             | File                                                                                                          | Test                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Voice, examples, calques                                                                                                                           | `VI_STYLE` in `llm/vi-style.ts`                                                                               | `llm.test.ts`                                            |
| The short card the model sees                                                                                                                      | `RULES_OVERVIEW` in `llm/translate.ts`                                                                        | the exact-string assertion in `llm.test.ts`              |
| A term that must survive in English                                                                                                                | `translation-terms.ts`                                                                                        | `translation-terms.test.ts`                              |
| What counts as a bad draft (calque, magnitude, gloss, Title Case, doubled word, garbled word, decimal point, `$` figure, English headline, length) | `translation-draft-check.ts`, `vi-syllable.ts`, `vi-lexicon.ts` (regenerate with `scripts/gen-vi-lexicon.ts`) | `translation-draft-check.test.ts`, `vi-syllable.test.ts` |

| How TL;DR VI bullets relate to the EN ones | `tldrPrompt` in `llm/tldr.ts` | `llm.test.ts` |
| Which model translates | `wrangler.toml` chains, locked by `schedule.test.ts` | probe first |

Before a new check ships, count what it would send back for repair: `pnpm exec tsx scripts/vi-audit.ts --days 7` from `apps/web` (read-only D1).

A `VI_STYLE` example must state only facts that are in the bad line. Do not add an AI-safety clause, a hedge, or a word such as `vừa` or `rõ rệt` that the source did not have.

Add a translate model only after a streaming `json_object` probe returns usable Vietnamese JSON. Record the model id, the HTTP status, and that the body was usable. A non-streaming 200 is not enough. Load `ANYROUTER_LOCAL_API_KEY` from `.env.local` (never the production `ANYROUTER_API_KEY`) without printing it. Do not add an id that 404s or returns an unusable body.

## Compare models

`scripts/translation-eval.ts` runs the production generate → review → repair path and a blind back-translation:

```bash
cd apps/web
pnpm exec tsx scripts/translation-eval.ts run --fixture scripts/fixtures/translation-eval-bullets.json --out /tmp/base.json            # stored prod VI
pnpm exec tsx scripts/translation-eval.ts run --fixture scripts/fixtures/translation-eval-bullets.json --generate --model google/gemma-4-31b --out /tmp/gemma.json
pnpm exec tsx scripts/translation-eval.ts compare /tmp/base.json /tmp/gemma.json
```

The summary reports accept rate, reviewer fidelity and naturalness, term preservation, back-translation recall, the VI/EN length ratio, generator p50/p95, and billed USD.

To test a card or a model against the current one, use the arms over `scripts/fixtures/vi-natural/items.json` (36 stories, frozen batches):

```bash
pnpm exec tsx scripts/translation-eval.ts gen --arm X --model <id> --out scripts/fixtures/vi-natural/arm-X.json   # the checked-out card
pnpm exec tsx scripts/translation-eval.ts metrics --arm P=fixture --arm A=scripts/fixtures/vi-natural/arm-A.json --arm X=...
pnpm exec tsx scripts/translation-eval.ts judge --pair A=... --pair X=... --judge openai/gpt-5.6-luna --out judge-AX-luna.json
pnpm exec tsx scripts/translation-eval.ts verdict judge-AX-luna.json judge-AX-<second judge>.json
```

Every request counts against `fixtures/vi-natural/calls.json` and stops at its cap or the first 429. A card ships only when both judges prefer it on at least 65% of the 36 stories with no more lost facts.

A local failure is not a prod failure: from a bench host outside Google's supported regions some `google/*` ids return 400 or flip between 200 and 404. Check `pnpm --filter @aidr/web agent audit` for the prod route before dropping an id, and report an unreachable model as unavailable with its status, not as a score.

Do not rewrite stored production translations or write production D1 unless the user asks. The next backfill and repair pass pick up prompt changes for rows that fail the gate.

## Verify

```bash
pnpm --filter @aidr/web exec vitest run worker/__tests__/llm.test.ts worker/__tests__/translation-terms.test.ts worker/__tests__/translation-draft-check.test.ts worker/__tests__/vi-syllable.test.ts
pnpm exec biome check apps/web/worker/llm apps/web/worker/translation-terms.ts apps/web/worker/translation-draft-check.ts apps/web/worker/vi-syllable.ts
```

Run `schedule.test.ts` as well when the model chain changes. Do not run the full `@aidr/web` suite. Do not `wrangler deploy`. A push to `master` deploys.

## Score a translation

Run it in a session that did not write the translations, before you call today's Vietnamese edition good and after a change to `VI_STYLE`, the glossary or the draft gate. It reads `GET /api/public?lang=vi` and read-only D1, makes no LLM call, writes nothing, and reuses the worker's own gate checks.

```bash
pnpm --filter @aidr/web exec tsx scripts/review/vi.ts [--fixture <json>] [--json <out>]
```

It prints the automatic rows, each failure led by the story or bullet and the first 8 characters of its item id (the `aidr.today/<id>` permalink). You score two rows by opening the English item beside each Vietnamese one. A story that is clean to the gate can still swap who did what.

| Row         | Points | Ask                                                                                                                    |
| ----------- | ------ | ---------------------------------------------------------------------------------------------------------------------- |
| `vi_native` | 1      | Read each title and bullet aloud. It sounds like a Vietnamese tech journalist, not English syntax in Vietnamese words. |
| `vi_facts`  | 1.5    | Who did what, every name, number and hedge is kept, and nothing is added.                                              |

Half a point when the defect is in one spot. Report each lost point with its item id and the fix, for example `be38b11f: write "inference engine", not "khung suy diễn" (vi_calque_gloss, vi_keep_terms)`.

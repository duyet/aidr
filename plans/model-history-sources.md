# Model release history: sources checked (2026-12-13)

Status (2026-12-14, ecb98a80): DONE. Epoch AI chosen (39ae07b0, migration 0101); live `/api/models?before=2021-06-01` returns Epoch rows with the CC BY credit. A backfill rerun is owner-run and only needed after a future `lines.ts` edit.

Goal: backfill a few years of model releases so the Model releases timeline
(web /models, iOS Models) is a real history, not a 14-day window.

| Source                                                                                                                      | What it gives                                                                                                                                         | Licence                                                                                       | Coverage and dates                                                                                                                                        | Verdict                                                                               |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Epoch AI "AI models" (`https://epoch.ai/data/all_ai_models.csv`, also `notable_ai_models.csv`, `large_scale_ai_models.csv`) | One row per model: name, organization, publication date, domain, accessibility, open weights, base model, notability, frontier flag, parameters, link | CC BY 4.0 (the page's schema.org `license` is `https://creativecommons.org/licenses/by/4.0/`) | Checked: 3,738 rows, 2,885 since 2020, newest 2026-12-11 (`dateModified` 2026-12-11, updated daily); 3,725 rows have a full YYYY-MM-DD date, 13 have none | **Chosen** for history                                                                |
| OpenRouter `/api/v1/models`                                                                                                 | `created` timestamp per API listing                                                                                                                   | Public API, already ingested                                                                  | Only models OpenRouter lists today; `created` is the listing date, from 2023                                                                              | Keep for recent API models (existing `openrouter` source)                             |
| Hugging Face Hub API (`/api/models?author=…&expand[]=createdAt`)                                                            | Repo `createdAt`                                                                                                                                      | Public API, already ingested                                                                  | `createdAt` is repo creation, not release: every pre-2022 repo reads 2022-03-02 (checked `openai-community/gpt2`, `gpt2-xl`, `gpt2-medium`)               | Keep for recent open weights (existing `hfmodels`, `hftrending`); useless for history |
| LifeArchitect models table                                                                                                  | Curated LLM table                                                                                                                                     | Not checked (no open licence known)                                                           | Not checked                                                                                                                                               | Not used                                                                              |
| Wikipedia "List of large language models"                                                                                   | Table of LLMs                                                                                                                                         | CC BY-SA (share-alike)                                                                        | Not checked                                                                                                                                               | Not used: LLM-only, share-alike, HTML scraping                                        |

## Decision

Epoch AI for 2020 to now, the existing listing pipeline (Hugging Face,
OpenRouter) for new releases. Epoch is the only checked source with an open
licence, day-precision dates back to 2020, organization, accessibility,
base model and notability in one stable CSV URL. CC BY needs credit, so the
API returns `credit` and both apps show "History from Epoch AI · CC BY 4.0".

## Filter (measured on the 2026-12-11 CSV)

- 2020+, a language, multimodal, vision, video, image, speech or audio domain, usable (open weights, API, hosted): 1,752 rows.
- Of those, notable (Epoch notability criteria or frontier): 467.
- Kept by `epochReleaseFacts` (notable, or an upstream company-lab release; a fine-tune of another lab only when notable; no quantized builds; a link): 1,370 rows, of which 204 flagship, 1,321 upstream, 102 keyed to their Hugging Face repo. By year: 2020 34, 2021 62, 2022 77, 2023 221, 2024 378, 2025 386, 2026 212.

## Run after deploy

```bash
pnpm --filter @aidr/web agent backfill-models --since 2020-01-01
```

Needs NEWS_ADMIN_TOKEN; idempotent, safe to rerun (rerun it after an edit to
`worker/model-releases/lines.ts` so the flagship flag reaches old rows).

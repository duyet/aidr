---

name: aidr-content-review
description: Use when reviewing an AI;DR edition or dispatching a content review.
---

# aidr-content-review

Review the edition. Do not search the repo for where a summary is stored.

1. Read the edition with the MCP tool `get_day_edition`, `date` and `lang` `en`, then `lang` `vi`.
2. Read one story with `get_story` and its 8-character id.
3. A wrong English card is `propose_fix`, kind `summary_fix`, field `en.summary`. Vietnamese title is field `vi.title`. Vietnamese summary is field `vi.summary`. The server rejects text that fails the pipeline checks.
4. Ranking is `propose_fix`, kind `rank_feedback`, relation `above`, `below`, or `missed`. That row is recorded and does not change `rank_score`.
5. `apply_fix` only when the run message says this run may apply that kind.

A local coding agent starts a review only with the kick script. It does not read the workflow to figure out the inputs. The script shells `gh` and does not start the model.

```bash
pnpm --filter @aidr/web exec tsx scripts/review-kick.ts --date 2026-12-15
pnpm --filter @aidr/web exec tsx scripts/review-kick.ts --days 3
pnpm --filter @aidr/web exec tsx scripts/review-kick.ts --date 2026-12-01 --days 2
pnpm --filter @aidr/web exec tsx scripts/review-kick.ts --apply --date 2026-12-15
```

`--date` is `YYYY-MM-DD`. `--days` is an integer from 1 to 14: that many ICT days ending on `--date`, or ending today in Asia/Ho_Chi_Minh when `--date` is omitted. One flag is required. `--apply` sets mode `apply`; otherwise the mode is `propose`. A bad date or days exits 1.

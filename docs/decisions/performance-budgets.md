# Performance budgets for public surfaces

Refs #147. The latency, bundle and cost budgets live in the scripts that enforce them, so this file holds only what the scripts cannot say.

## Live latency

`apps/web/scripts/check-live-budget.ts` fetches each public surface 20 times and compares p50 and p95 of total time, body size and a marker string with its budget (`pnpm --filter @aidr/web run check:live-budget`, or `-- --report` to print only). Each surface runs two ways: **edge**, the plain URL, normally a Cloudflare cache hit, and **cold**, the same URL with a unique `_budget=` query, which reaches the Worker and D1 and is the worst case a crawler or agent can cause. Budgets sit at roughly 3 to 5 times the worst p95 measured on 2026-09-30, so runner noise does not page anyone but an uncached path, an N+1 read or a media fan-out does. The subscribe page's browser metrics are in [subscribe-preview-performance-budget.md](subscribe-preview-performance-budget.md).

`.github/workflows/live-budget.yml` runs daily at 06:17 UTC and on dispatch, never on pull requests. A failure is a signal to look at the live surface, not a merge gate. The same workflow runs `apps/web/scripts/cf-benchmark.ts` for cost and cache budgets and keeps one issue, "perf: cost or latency budget broken", open while a budget is broken.

## Client bundle

`apps/web/scripts/check-bundle-budget.ts` sums, per page, the gzip JS and CSS that the SSR HTML preloads and fails over budget. It runs in `validate:deploy-artifact`. The budgets have no headroom on purpose: a branch that adds preloaded JS raises the number in the script and says why in its commit. `apps/web/scripts/perf-web.ts` is the local Lighthouse and SSR CPU tracker. Compare its runs with each other on the same host, because a shared host moves them a lot. Only the preloaded JS numbers are deterministic.

## Approved exceptions

These have no latency budget. Call and fetch counts bound them instead, and tests enforce those on every run.

- **Media enrichment wall time.** At most 3 video probes, photo albums limited to the Telegram maximum, and no posting while planning (`call-caps.test.ts`).
- **LLM workflow latency** (scoring, translation, TL;DR, review, translation QA, JEV panel, dedupe, topics). Model calls per run are capped by batch size, attempt limits and per-run caps (`call-caps.test.ts`), and hostile input and output are covered in `prompt-injection.test.ts`.

Revisit when a wall-time measurement exists for either path.

## Not covered here

- Browser metrics for the story page (LCP, CLS). Use `pnpm --filter @aidr/web run perf:lighthouse`.
- Multi-region latency. All samples came from one client.

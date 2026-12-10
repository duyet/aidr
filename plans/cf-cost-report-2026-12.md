# Cloudflare cost and performance, 2026-12-10

Read-only measurements of production. Every figure is marked **measured** (Cloudflare analytics, D1, the live site) or **estimate**. Windows: 30 days = 2026-11-10 to 12-09, 7 days = 12-03 to 12-09.

## Short answer

- aidr costs about **$4 to $5 a month** on Cloudflare beyond the shared $5 plan fee (estimate). Money is not the problem.
- No rewrite, Rust or other. CPU is $1.91 of that (estimate), so even a free runtime would save about $2.
- The biggest user-facing problem is **feed thumbnails**: since about 12-04 most are not resized, so readers download the full publisher image for a 48 px box. The cause is most likely the Images Free quota (5,000 unique transformations a month). It needs your decision.

## Production is not on the AI;DR account

The task named account `18bb51be…` (AI;DR). Production runs on `7df185a1…`: the `aidr.today` zone, today's `aidr` deploy, master's `wrangler.toml` and `deploy-web.yml` are all there (measured). The move to AI;DR lives only on the unmerged branch `chore/new-cf-account` (2026-10-28).

The AI;DR account still holds a copy from that day: Workers `aidr` and `aidr-email`, D1 `aidr` (72 MB), R2 `aidr-og`, KV `aidr-HTML_CACHE` and a probe workflow. It had **no Worker invocations in 30 days** (measured), so it runs no second pipeline. Delete it or finish the move. Nothing was changed.

## Usage and cost

aidr only. Other Workers share account `7df185a1…` and already use more than the included Workers requests, CPU and D1 writes, so aidr's use is priced at the margin. List prices, from the Cloudflare docs on 2026-12-10.

| Item | 30 days (measured) | Cost per month (estimate) |
|---|---|---|
| Workers requests, cache hits included (they bill) | 3.91M (1.64M ran the Worker) | $1.17 |
| Workers CPU | 95.4M ms | $1.91 |
| D1 rows read | 1.24B | $0 (account is inside 25B) |
| D1 rows written | 1.05M | $1.05 |
| D1 storage | 145 MB | $0.11 |
| R2 `aidr-og` | 2.1 GB, 18K writes, 89K reads | under $0.15 |
| Durable Object (ingest alarm) | 13K requests, 16 KB | $0 |
| Workflow `news-ingest` | 1,380 runs; CPU is inside the CPU row | $0 (under the step allowance) |
| Images binding | 44,940 calls, 0 billable | $0 (Free plan) |
| Workers Logs | 5% sample | $0 expected |
| Email Sending | 67 delivered | not priced |

Cache: 57% of requests were Workers Cache hits over 30 days, 65% over 7 days (measured). KV is not bound by aidr. Analytics Engine `aidr_usage` is on.

### What could not be read

- **The invoice and plan**: the subscriptions API returns `10000 Authentication error` on both accounts. The token needs **Billing: Read**. Paid is inferred from p99 CPU of 340 ms with no CPU-limit errors.
- **Zone analytics** (paths, bandwidth): needs **Zone Analytics: Read**.

### LLM spend

`llm_calls` holds 7 days (5,330 calls), and `cost_usd` is NULL on every row (measured), so the call log cannot answer this. The gateway's `aidr` key records 28,316 requests this month and **$0.03** of usage. Spend on your own upstream keys (TypeSafe Jev, OpenAI) is not visible. If `gpt-5.6-luna` TL;DR runs are billed at the `wrangler.toml` figure of about $0.005 a run, that is about $1 a month (estimate).

Waste that costs time rather than money (measured, 7 days): `gemma-latest` succeeded on 188 of 1,139 translate calls at 27 s average, and `glm-latest` on 0 of 31 cluster calls. Gemma-first is your 11-07 directive, so the chain is unchanged.

## Where CPU goes

7 days of sampled invocation logs (5%, 19,691 events), measured.

| Route | Share of CPU | p50 | p99 |
|---|---|---|---|
| Story page SSR | 49% | 59 ms | 232 ms |
| Home SSR | 17% | 192 ms | 707 ms |
| `/api/feed` | 5% | 36 ms | 304 ms |
| Day page | 5% | 158 ms | 560 ms |
| Thumbnails | 5% | 15 ms | 84 ms |
| `/sign-in` | 5% | 36 ms | 147 ms |
| OG images | 4% | 8 ms | 1,357 ms |
| Ingest workflow | 5% | 2.4 s per invocation | 5.5 s |

All fetches: p50 24 ms, p90 118 ms, p99 340 ms. Verified bots (AI, search, previews) are about 30% of fetch CPU.

**Only a cache HIT saves CPU.** A stale or R2 serve renders again in `waitUntil` on the same invocation (measured, 2 days):

| Page | HIT | STALE | R2 | MISS | HIT share of Worker-served |
|---|---|---|---|---|---|
| Home | 2 ms | 217 ms | 196 ms | 232 ms | 6% |
| Story | 1 ms | 63 ms | none | 56 ms | 4% |

## Rewrite, including Rust

Not justified.

- CPU is $1.91 a month (estimate). A rewrite cannot save more than that.
- 66% of CPU is React SSR of story and home pages. Rust would mean rewriting the UI, not a hot loop. Image rendering already runs as WASM, and story share cards already render in GitHub Actions.
- Time spent waiting on D1, publishers and LLMs is not CPU. A different language does not change it.
- The cheaper levers are fewer renders (cache) and smaller pages. The home HTML is 677 KB and the feed JSON 530 KB uncompressed (measured).

## Changed in this pass

Committed, **not deployed**. Production effect is unmeasured until the next deploy.

| Change | Before (measured) | After |
|---|---|---|
| GET/HEAD on `aidr.today:8443` and other ports get a 301 to the canonical URL | 10.6% of fetches and 12.5% of fetch CPU | cheap redirect. Real saving is lower, because crawlers then fetch the canonical page (estimate). Billed requests rise slightly |
| A thumbnail that loads but will not resize stays 6 hours at the edge, not 5 minutes | the whole source downloaded again every 5 minutes per location | at most once per 6 hours per location |
| Previous source-streak query filters with `instr`, so D1 uses the order index | 7,580 rows, 155 ms | 1 row, 0.2 ms (measured on production D1) |
| `verify-aidr` run queries use the indexed expression | 4,423 rows, 11 ms | 49 rows, 0.2 ms (measured), same results |

No migration was needed. No ranking, prompt or model change. Local SQLite already used the index for the old streak query, so the new test case cannot reproduce D1's plan. The proof is the D1 `rows_read`.

## Baseline

`pnpm --filter @aidr/web run bench:cf -- --samples 7 --usage`, from one client, before any deploy (measured).

| Surface | TTFB p50 | TTFB p95 | Bytes | Note |
|---|---|---|---|---|
| Home `/` | 134 ms | 373 ms | 677 KB | |
| Home `?lang=en` | 149 ms | 236 ms | 668 KB | |
| Story | 356 ms | 1,258 ms | 63 KB | |
| Story `?lang=en` | 278 ms | 835 ms | 63 KB | |
| `/api/feed` | 125 ms | 358 ms | 530 KB | total p50 729 ms |
| `/api/public` | 98 ms | 471 ms | 30 KB | |
| OG image | 271 ms | 528 ms | 58 KB | |
| Thumbnail | 215 ms | 720 ms | 622 KB | 302 to the publisher: not resized |

Usage per day, 7-day average: 192K requests, 3.17M CPU ms, 46M D1 rows read, 37K written, 0 errors, 65% cache hits, **32% of thumbnails resized**.

## Improving over time

`.github/workflows/live-budget.yml` now also runs `apps/web/scripts/cf-benchmark.ts` daily. A broken budget opens one issue, updates it daily and closes it on a clean run. It needs no new secret.

- **It will open an issue on its first run** because of the thumbnail share.
- The CI `CLOUDFLARE_API_TOKEN` is assumed to be the local one that `sync-env` uploads. If it cannot read analytics, the issue says "usage unreadable".
- The issue is public and shows aidr's own request, CPU and row counts.

There is no automatic migration or automatic code change. Indexes and queries still go through review: the issue names the number that moved.

## Next steps

1. **Thumbnails (your call).**
   - Free: resize only recent stories. About 3,300 distinct images were published in 30 days (measured), under the 5,000 quota if crawlers of old pages stop spending it. Old stories keep the publisher image, as they do today.
   - Paid: Images Paid, $0.50 per 1,000 unique transformations, about $2 to $12 a month (estimate).
   - Free, more work: pre-render thumbnails to R2 in CI, like the story share cards.
2. **Cache policy for SSR.** Skip the stale re-render when no ingest ran since the copy was stored, or keep settled stories fresh longer. This is the main CPU and latency lever. Read `plans/architect-edge-cache.md` first.
3. **Smaller home HTML and feed JSON.** This is what readers feel.
4. **`/sign-in` for verified bots.** AI crawlers fetch it despite `robots.txt`. A cheap 403 would save about 3% of CPU (estimate).
5. **`workflow_runs` is never pruned**: 34 MB of the 145 MB database.
6. **`/null`**: headless clients request it as an image (0.5% of CPU). No source was found in the app code.
7. **AI;DR account**: delete the stale copy or finish the move.

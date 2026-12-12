# Performance budgets for public surfaces

Refs #147. Live latency budgets for the public agent and SEO responses, the `/subscribe` preview, and a story page with media. They come from a live run against production on 2026-09-30 (deployed master, 20 samples per row, one client, sequential requests, no warm-up).

The subscribe page's browser metrics (LCP, INP, CLS, request counts) stay in [subscribe-preview-performance-budget.md](subscribe-preview-performance-budget.md). This file covers server response time and size only.

## How the numbers were taken

`apps/web/scripts/check-live-budget.ts` fetches each URL 20 times and reports p50 and p95 of total time (request to full body). It runs each surface two ways:

- **edge**: the plain URL, normally a Cloudflare cache hit.
- **cold**: the same URL plus a unique `_budget=` query string. That is a new cache key, so the request reaches the Worker and D1. This is the worst case a crawler or agent can cause.

Run it with `pnpm --filter @aidr/web run check:live-budget -- --report` (print only) or without `--report` to fail over budget. `--origin` and `--story` override the target.

## Measurements

Two cold runs are shown because the cold path is noisy: the first run used `curl -w '%{time_total}'`, the second the script (Node `fetch`). Edge numbers were stable across runs.

| Surface | Path | Edge p50 / p95 (ms) | Cold p50 / p95, curl run (ms) | Cold p50 / p95, script run (ms) | Body |
| --- | --- | --- | --- | --- | --- |
| Subscribe preview | `/api/subscribe/preview?lang=en` | 59 / 68 (script run 1); 78 / 127 (run 2) | 849 / 2811 | 350 / 458 | 9.1 KB |
| llms.txt | `/llms.txt` | 61 / 70; 139 / 216 | 193 / 335 | 91 / 207 | 8.1 KB |
| Story Markdown | `/api/story/<id>.md?lang=en` | 60 / 95; 54 / 93 | 241 / 335 | 130 / 260 | 4.4 KB |
| Sitemap index | `/sitemap.xml` | 56 / 61; 51 / 56 | 241 / 319 | 126 / 204 | 0.7 KB |
| Public digest | `/api/public?lang=en` | 57 / 63; 53 / 62 | 359 / 473 | 254 / 367 | 15.9 KB |
| Story page with media | `/<id>?lang=en` | 65 / 77; 56 / 61 | 446 / 5208 | 158 / 242 | 55 KB |

The story used was `15523a41` (three images in its media manifest). Edge responses from `/api/public`, `llms.txt`, story Markdown and the story page all returned `cf-cache-status: HIT` for 19 or 20 of 20 samples; the first sample of a cold URL is the only `MISS`.

## Budgets

Set at roughly 3 to 5 times the worst measured p95, so network noise on a GitHub runner does not page anyone, but a real regression (an uncached path, an N+1 read, a media fan-out) does. Tighten them after a few scheduled runs show the runner's own spread.

| Surface | Edge p50 | Edge p95 | Cold p50 | Cold p95 | Max body |
| --- | --- | --- | --- | --- | --- |
| Subscribe preview | 300 ms | 1000 ms | 1500 ms | 5000 ms | 60 KB |
| llms.txt | 300 ms | 1000 ms | 500 ms | 1000 ms | 20 KB |
| Story Markdown | 300 ms | 1000 ms | 500 ms | 1000 ms | 30 KB |
| Sitemap index | 300 ms | 1000 ms | 500 ms | 1000 ms | 10 KB |
| Public digest | 300 ms | 1000 ms | 700 ms | 1500 ms | 250 KB |
| Story page with media | 400 ms | 1200 ms | 1000 ms | 8000 ms | 400 KB |

The subscribe preview body budget matches the 60 KB limit in the subscribe preview doc. The cold p95 for the preview and the story page is wide on purpose: the curl run saw 2.8 s and 5.2 s tails on a cold path, and the script run did not. That tail is the number to reduce, not to normalize.

The check also fails if a response is not `200` or the body lacks a marker string (for example `aidr-story-markdown`), so an error page cannot pass on speed.

## When it runs

`.github/workflows/live-budget.yml` runs daily at 06:17 UTC and on manual dispatch (`workflow_dispatch`, with optional `origin` and `story` inputs). It never runs on pull requests. A failure is a signal to look at the live surface, not a merge gate.

## Cost and cache budgets

The same workflow then runs `apps/web/scripts/cf-benchmark.ts`: TTFB, size and cache status for the home page, a story, the feed, the public digest, the OG image and a feed thumbnail, whether the 8 newest pictured stories get a resized thumbnail, and 7-day averages from Cloudflare analytics (requests, CPU ms, errors, D1 rows, Workers Cache hit share). The budgets and their values are in the script. A broken budget opens one issue, "perf: cost or latency budget broken", updates it daily and closes it on a clean run. It does not fail the job.

`pnpm --filter @aidr/web run bench:cf -- --json bench.json` records a run to compare with the next one.

## Client bundle (web, first visit)

`apps/web/scripts/check-bundle-budget.ts` (`pnpm --filter @aidr/web run check:bundle-budget`) sums, per page, the JS and CSS that the SSR HTML preloads, gzip level 9, from TanStack Start's own manifest in `dist/server`. It needs no browser or server, so it runs in `validate:deploy-artifact` (the Validate workflow) and fails over budget. The budgets are in the script.

`apps/web/scripts/perf-web.ts` (`pnpm --filter @aidr/web run perf:web -- --dist DIR`) is the local tracker: production build on `wrangler dev`, a seeded local D1 (40 clones of `scripts/fixtures/story-profile/story.json` and a TL;DR snapshot, no images), Lighthouse 12 on mobile with simulated throttling and third-party analytics blocked, median of 3 runs, and SSR CPU from the V8 profiler over 40 cache-bypassed renders. Compare runs of it with each other, on the same host, before and after.

Measured 2026-12-11, `perf/web-slim` against master `1239e0b1`:

| Page | Preloaded JS gzip | JS files | LCP (ms), before → after | TBT (ms), before → after | CLS | SSR CPU (ms) |
| --- | --- | --- | --- | --- | --- | --- |
| Home `/?lang=en` | 355,069 → 335,387 (-5.5%) | 64 → 60 | 3,411 / 3,419 / 3,783 → 2,753 / 3,138 / 3,423 | 989 / 475 / 391 → 510 / 362 / 337 | 0 → 0 | 22.7 → 22.2 |
| Story | 343,031 → 322,782 (-5.9%) | 60 → 59 | 3,075 / 3,214 / 2,758 → 3,186 / 3,154 / 3,522 | 505 / 390 / 336 → 1,074 / 420 / 326 | 0 → 0.011 | 15.7 → 13.2 |
| `/ios` | 334,284 → 291,173 (-12.9%) | 55 → 47 | 5,141 / 5,267 / 5,213 → 4,933 / 4,933 / 4,822 | 325 / 125 / 113 → 103 / 128 / 112 | 0 → 0 | 12.3 → 11.8 |

In the LCP and TBT columns the first value is the 3-run median from `perf-web.ts`, the next two are single Lighthouse runs taken before, after, before, after. The first alternating pair per page is left out: its "before" run started cold and read TBT 0. On this evidence home LCP and TBT went down, `/ios` LCP went down slightly with TBT unchanged, and story shows no change. Only the preloaded JS numbers are deterministic.

CSS is 26,438 B gzip on every page, unchanged. The host was shared and loaded, so Lighthouse and CPU numbers move a lot between runs. Lighthouse's unthrottled (observed) LCP equals FCP on these pages; the simulated LCP counts module download and evaluation before that paint, which is why less preloaded JS lowers it.

What moved: the story dialog, the Customize drawer body and the calendar panel load on `import()` and are fetched after the first paint (`src/lib/lazy-panel.ts`), the source catalog no longer ships to the client (`/* @__PURE__ */` on `SOURCE_REGISTRY`), route heads import `weeklyTitle` without the weekly paper, and lucide icons share one chunk. The JS a page loads by the end of the Lighthouse trace is about the same as before (home 358.3 KB → 358.5 KB), because the deferred panels still arrive after paint, and total requests rose by 4 to 9. SSR HTML is byte-identical once asset hashes, preload lists and per-request timestamps are normalized, and screenshots of the closed and opened panels match pixel for pixel when opened after the preload. A panel opened before its chunk arrives (in the first seconds after paint, on a slow link) shows its frame first and fills in when the chunk lands.

Re-measured 2026-12-11 when `perf/web-slim` merged onto master `54e7fec0`, which had grown since the table above (redesigned /ios page, /changelog and other features). Preloaded JS gzip, master → merged: home 413,192 → 392,081, story 401,148 → 379,491, `/ios` 394,391 → 348,717; files 69 → 62, 65 → 61, 60 → 48; CSS 27,036 B on both. The budgets are the merged values. LCP, TBT and CPU were not re-run.

Re-measured 2026-12-11 after Papers and Model releases merged (`d1ac899b`). The `/changelog` head imported the feed URL and description from modules that load every changelog entry, so the whole changelog sat in the entry chunk of every page; both constants moved to light modules, and the paper card and the papers server fn load on demand. Preloaded JS gzip, master → fixed: home 398,429 → 341,883, story 385,304 → 328,890, `/ios` 354,561 → 297,412. Files went 62 → 65 (home), 61 → 64, 48 → 51 against the old budgets: `dialog` split out of `ImageZoom` once the changelog page left the root, `display-title` split out of `tldr-fallback` because `lib/paper` imports it, and `lib/paper` is its own small chunk for the Papers chip and route heads. CSS grew 27,036 → 27,271 B from the Tailwind classes of the new pages, which a global sheet cannot defer. The file and CSS budgets were raised by those amounts; the JS budgets were not.

The budgets have no headroom on purpose. A branch that adds preloaded JS (for example a change to `ios.tsx` or the root layout) fails `check:bundle-budget`; that branch raises the number in the script and says why in its commit.

## Approved exceptions

These have no latency budget yet. They are bounded by call and fetch counts
instead, which tests enforce on every run.

- **Media enrichment wall time.** No time budget. The number of fetches and
  probes per run is capped: at most 3 video probes, photo albums limited to
  the Telegram maximum, no posting while planning. Asserted in
  `apps/web/worker/__tests__/call-caps.test.ts`.
- **LLM workflow latency** (scoring, translation, TL;DR, review, translation
  QA, JEV panel, dedupe, topics). No latency budget. Model calls per run are
  capped by batch size, attempt limits and per-run caps (for example 6 calls
  for translation QA, one call for dedupe and for topic mapping). Asserted in
  `apps/web/worker/__tests__/call-caps.test.ts`; hostile input and output are
  covered in `apps/web/worker/__tests__/prompt-injection.test.ts`.

Revisit when a wall-time measurement exists for either path.

## Not covered here

- Media enrichment cost inside an ingest run (fetch and probe counts are capped in `call-caps.test.ts`; wall time per run is not measured here).
- Browser metrics for the story page (LCP, CLS). Use `pnpm --filter @aidr/web run perf:lighthouse`.
- Multi-region latency. All samples came from one client.

Re-measured 2026-12-12 with the topic picker (#1325). Home preloaded JS gzip is 346,753 of 393,000 (the picker loads on demand), so the JS budgets stay. CSS grew 27,271 → 27,334 B from the classes of the first-visit topic prompt and the picker chips, which a global sheet cannot defer. The CSS budget was raised 27,275 → 27,375 for all three pages.

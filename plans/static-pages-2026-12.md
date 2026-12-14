# Static pages for aidr.today, 2026-12

Status (2026-12-14, ecb98a80): PARTIAL. Unit 1 (settled stories, capture and carry) is merged and runs in `deploy`; Phase B, later phases and the production checks are open.

Item status (2026-12-14):

- DONE: Unit 1 settled stories: 9b90977d, 1fcdd428, fa01453c, 49a3418f; `scripts/static-pages.ts`; feat/static-pages fully merged.
- PARTIAL: Production checks 1-8: no record after 49a3418f; need live `curl -sI` and Workers Observability.
- OWNER-ONLY: Phase B `/en/{id}` canonical: owner decision 1 (SEO URL change) and 2 (scheduled deploy).
- OWNER-ONLY: Owner decisions 2 and 3: scheduled or editorial deploy; confirm Workers Paid (100k files), else lower `--max-files` to about 19,000.
- OPEN: Later phases (past days, weeks, language-neutral pages): not built; L; overlaps the cache lane.

Goal: serve as much page traffic as possible from Workers Static Assets, which run no Worker and bill no request or CPU, without breaking freshness, SEO or the EN/VI rule.

Owner request: "Build the pages ahead of time as static files ... Do this for AI;DR as well". Branch `feat/static-pages`. Fable's cache work (`perf/cache-revalidate`, `plans/cache-scale-2026-12.md`) owns edge cache headers and keys. This plan owns static generation and the URL scheme.

## URL scheme (decided, for cache keys)

| URL                                   | Served by                                                                                                  | Language from                | Status      |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------- | ----------- |
| `/en/{8hex}`, `/vi/{8hex}`            | static file `en/{id}.html`, `vi/{id}.html`, no Worker                                                      | the path                     | new, unit 1 |
| `/en/{8hex}` with no file yet         | Worker, 307 to `/{id}?lang=en`                                                                             | the path                     | new, unit 1 |
| `/{8hex}?lang=xx` (today's canonical) | Worker. A settled story with a file: the file through `env.ASSETS`, no render. Otherwise a render as today | the query                    | unit 1      |
| bare `/{8hex}`                        | Worker, render as today                                                                                    | cookie, then Accept-Language | unchanged   |

- Static matching reads the path only. The query is ignored (measured locally: `/en/abcd1234?lang=vi` serves the English file). So a language must live in the path, or the Worker must pick the file.
- Cache keys: `/en/{id}` and `/vi/{id}` are distinct paths, so EN and VI never share an entry. The Worker hop keeps the existing `/{id}?lang=xx` key and policy (`public, max-age=60, s-maxage=300, stale-while-revalidate=600` today).
- Phase B (owner decision, below) makes `/en/{id}` canonical. Until then canonical, hreflang, sitemap, RSS, iOS, extension and Telegram links stay `/{id}?lang=xx`, and the static HTML's own canonical still says `/{id}?lang=xx`, so the new paths add no duplicate for search engines.

## Baseline, 2026-12-11 UTC (measured)

Sources: GraphQL `workersInvocationsAdaptive` (exact) and one day of Workers Observability invocation logs (5% head sample, 4,219 fetch events, read with `CF_ANALYTICS_API_TOKEN`).

- 84,224 invocations and 3.09 M CPU-ms (exact). 7-day range 50.5k to 89.8k invocations a day. The sample scales to 84,380, so it is representative.
- By route, share of invocations / share of CPU, from the sample:

| Route                                                | Invocations         | CPU   | CPU p50                        |
| ---------------------------------------------------- | ------------------- | ----- | ------------------------------ |
| Story `/{id}`                                        | 41.6%               | 54.1% | 29 ms with `?lang`, 50 ms bare |
| `/__clerk/*`                                         | 12.3%               | 1.1%  | 3 ms                           |
| `/api/thumb`                                         | 11.8%               | 4.8%  |                                |
| `/api/story`                                         | 10.7%               | 3.4%  |                                |
| Home `/`                                             | 4.3%                | 9.6%  |                                |
| `/api/feed`                                          | 3.0%                | 6.2%  |                                |
| `/api/og`                                            | 2.5%                | 5.9%  |                                |
| Day `/date/*`                                        | 2.2%                | 4.5%  |                                |
| RSS                                                  | 0.6%                | 3.0%  |                                |
| About, privacy, terms, data, release, calendar, week | under 1.5% together |       |                                |

- Story pages by caller: 88% carry `?lang=` (1,546 of 1,755 sampled), and 63% of those are verified bots (search, AI crawlers). 1,501 distinct ids in 1,755 sampled requests, so it is a long tail. 249 of the sampled `?lang=` events took 2 ms or less (Worker-cache hits, 403s): those save nothing.
- Age: of 150 distinct requested ids (not weighted by requests), 118 were past the 72 h settle age (`STORY_SETTLED_AGE_S`), median age 24 days.
- Archive size: 11,817 stories since 2026-08 (`/api/calendar`), about 190 a day, so about 23.6k story pages in two languages, growing about 11k a month.

What this means: settled story pages are the one surface big enough to matter. Static pages like about or privacy are under 1.5% of invocations together: worth doing only because they are cheap to add. Home, today and `/api/feed` change every 30 minutes and are Fable's cache lane, not static files.

## Design

### What becomes static

1. **Unit 1: settled stories** (published more than 72 h ago and in the sitemap), both languages.
2. Later: past days (`/date/{d}?lang=xx` past `isSettledArchiveDate`), past weeks, then the language-neutral pages (about, privacy, terms, brand, data). Same generator, same rules.
3. Never static: home, today, feed, `/api/*`, sign-in, anything that reads a cookie.

### How files are made: capture once, then carry

Measured constraint: every deploy retires the entry chunk (`assets/index-*.js`, 35 to 85 files per deploy in `/asset-history.json`, 32 deploys in 48 h), and every page names it. So a page rendered by build N stops hydrating 48 h after N is replaced (`ASSET_RETENTION_MS`). Re-rendering 23.6k pages per deploy would upload about 1.6 GB per deploy. Rendering them through the live Worker per deploy would cost about 23.6k invocations per deploy, more than it saves.

So a page is captured once and then kept byte for byte:

- **Capture.** In the deploy job, `scripts/static-pages.ts` fetches `https://aidr.today/{id}?lang=xx` for stories that are settled and not yet static, at most `--max` pages a run (default 400). It writes the file only when the response is 200, `Content-Language` and `<html lang>` equal the path language, and the canonical is `https://aidr.today/{id}?lang=xx`. Anything else fails that page, never the deploy. The EN/VI rule is enforced on every file.
- **Strip edge insertions.** The zone inserts three things into HTML at the edge, none of them in the app, into a Worker response and again into a static file: the WebMCP bridge (`/.webmcp/bridge.js`) after `<html>`; the Google tag gateway after `<head>`, which is three scripts (an inline one naming the tag, `<script async src="/hello/">`, an inline `gtag` one) and their newline and tabs; and the Web Analytics beacon (`static.cloudflareinsights.com`) plus a newline before `</body>`. A captured copy drops all of it byte for byte, so a static serve, which the edge inserts into again, never carries it twice. Two fetches of one page only prove the strip is stable over Worker output. The test that matters runs the strip over a static file the edge has inserted into (`stripEdgeInsertions(throughEdge(file)) === file`). Stripping only the `/hello/` tag and the beacon tag left the inline scripts and a newline in the file, so the live `/en/{id}` never matched its manifest sha256 (deploy 21f5c258: 0 carried, 400 carry misses). Owner decision 4 is answered: the edge inserts all three into static HTML. A page that still holds an edge fragment after the strip is neither captured nor carried (`edgeResidue`), so a changed insertion format fails with a named reason in the deploy log instead of a carry that never matches. The 400 files shipped before this fix hold a stray gateway copy: they carry-miss once ("not carried: 400 x edge insertion left in the page"), stay out of that deploy, and are captured clean on the next. Version preview URLs, which would give the raw Worker output, sit behind Cloudflare Access.
- **Carry.** The live site publishes `/static-pages.json` (id, language, sitemap lastmod, sha256, the `/assets/*` the page names, and once for the file the render version, see Render version). Since 2026-12-14 it is version 2, and since the render version it is version 3: each distinct asset list is stored once in `assetSets` and a page names its list by index, because 11,593 pages with their lists inline reached 25.4 MiB, past the Workers 25 MiB asset limit, and failed the deploy. The reader takes versions 2 and 3; it reads version 2, which has no render version, as rendered by older code, so the first deploy after the render version drops those pages. Delete the version 2 branch once the live site serves version 3. The next deploy downloads every page of the live render version from the live site. Those are static asset requests: free, no Worker. It strips edge insertions and keeps a page only if the sha256 matches. Unchanged bytes mean `wrangler deploy` uploads nothing new for them (assets upload by hash).
- **Pin chunks.** Every `/assets/*` file a shipped static page names is carried as long as that page ships (`planAssetCarry` gains a pinned set), so a carried page keeps its CSS and JS. After the carry, a page that names a chunk the deploy still lacks (carry deadline, a 404) is removed from the deploy and the manifest, and the Worker renders it.
- **Client navigation.** A pinned page names only the chunks its own route loads. A link to another route can ask for a lazy chunk that retired more than 48 h ago. TanStack Router's `lazyRouteComponent` reloads the page once when a dynamic import fails ("Failed to fetch dynamically imported module"), which loads the target fresh. The production check below includes it.
- **Drop.** A page rendered by other story page code than the build's is dropped (Render version). A page whose story left the sitemap (rejected, merged) or whose sitemap `lastmod` moved (a correction or translation review) is dropped. The Worker serves it again, and it is captured again once it settles.
- **Distrust a short sitemap.** A sitemap shard answers 200 with fewer URLs on a D1 error. If the sitemap is unreadable, or a run would drop more than 5% of live pages (at least 20), the run keeps every live page and captures nothing. Reads retry 3 times.

### Render version

A carried page never learned that the code which renders it had changed, so a story page UI change reached only newly settled stories. 2026-12-14: `dbfc119d` (thumbnail level with the title, source chips on one row) was live, and a captured page such as `/en/003348b4` still held `class="grid gap-2 rounded-md text-sm"` on `#sources`.

The render version is the first 12 hex of a sha256 over `STORY_RENDER_EPOCH` and the story route (`src/routes/$slug.tsx`) plus every component under `src/components` it reaches by imports, tests excluded (`scripts/story-render-version.ts`, found by walking imports, so nobody maintains a list). `vite.config.ts` defines it as `VITE_AIDR_STORY_RENDER`. One module serves the Worker (through the define), the deploy scripts and the tests.

- **Worker.** Each story render (`STORY_SSR_PATH`, status 200) carries `x-aidr-story-render`, set inside `renderSsr`, so a copy from the HTML cache keeps the header of the code that rendered it.
- **Capture.** The live site runs the previous deploy, so a capture is stamped with what the live response says, never with the build's version. A page whose header is missing or differs from the build's is rejected, and the first such page stops the run's captures: it would render the old code 400 times for nothing. The next deploy captures, with live and build equal.
- **Manifest.** Version 3 has one top-level `render`. Every page the deploy ships is carried at that version or captured at it, so one field is enough, and it costs no bytes per page (the file was 25.4 MiB at 11.6k pages in version 1).
- **Carry.** `planStaticPages` keeps live pages only if the live manifest's `render` equals the build's. The rest are dropped whole, outside the 5% sitemap guard (that guard is for a short sitemap; a new version retires every page on purpose). The Worker renders them, the documented fallback, and capture takes them again, 400 a deploy, newest first.
- **HTML cache.** The same version is in a story's HTML cache key (`__v=3.<render>`, `edgeCacheVersion`; `storyHtmlCacheKeys` builds the same key, so takedowns still purge). Without it, the R2 copy of a settled story (7 days, kept across deploys on purpose) served the old classes: 2026-12-14, `/0de5978e?lang=en` answered `x-aidr-cache: R2` with `class="grid …"` while the Worker rendered `flex flex-wrap`. This is a one-line change to the key the cache lane owns (`plans/cache-scale-2026-12.md`). A new version makes every story's R2 and colo copy cold at once, so the next requests render (see Cost of a new version).
- **Deploy gate.** `assert-deploy-artifact.ts --require-production-build` fails when `dist/server` does not hold the version, so a build with a missing define cannot ship pages nobody can stamp.
- **Limit.** The version covers the story route and `src/components` only. `src/lib` (copy, SEO), the root shell (header, footer), `@aidr/ui` and CSS are not hashed: over the 14 days to 2026-12-14 the hashed files changed in 11 commits on 7 days. Adding the root shell made 31 commits, and adding `src/lib` as well made 103 commits on 13 of 14 days, which would retire every page nearly every day and keep static coverage near one run's 400. A change to those that alters story markup raises `STORY_RENDER_EPOCH`.

#### Cost of a new version

Numbers from Baseline. A `?lang=` story request is one invocation whether it hits a file or renders, so invocations do not change.

- **CPU.** A hop to a file is 1 to 3 ms and a render about 29 ms. Dropping all 13.2k pages returns story CPU to the 12-11 baseline, at most the 0.9 M CPU-ms a day Phase A saves, until pages are captured again. R2 and colo copies going cold is bounded by the day's story requests (41.6% of 84k invocations, 54% of 3.09 M CPU-ms), the same as before any cache.
- **Re-capture.** Bounded already by `--max-captures 400`: 13.2k pages / 400 is 33 deploys, 1 to 7 days at 5 to 30 deploys a day, starting the deploy after the version changes. Each capture is one live render (about 42 ms CPU from the backfill row), so about 0.55 M CPU-ms in all and about 17 s CPU, 400 invocations per deploy. No extra batching: dropping every page at once is only a missing file, and the cost is the capture rate, which is capped.
- **Size.** The manifest holds only shipped pages, so it shrinks to the captured count and stays under 25 MiB (`static-pages.test.ts` keeps 40,000 pages under it).

### Freshness rules

- Static only after 72 h, when ranks, summary and sources stop moving. Today, home and feed are never static.
- **Takedowns are immediate in Phase A.** Reject, restore, re-rate and unmerge already call `purgeStoryHtml`. It now also writes an R2 marker `static-off/{id8}` in `OG_CACHE`. The Worker checks the marker (one R2 `head`, in parallel with the asset fetch) before it serves a file, and renders instead. The marker stays, so that story is rendered from then on. Fable's cache lane owns the same purge function: one purge path, two effects.
- Other edits (a translation review, an enrichment refresh) move the sitemap `lastmod`, and the next deploy drops the file. Deploys ran 5 to 30 times a day this week, so the bound is hours.
- In Phase B no Worker runs for `/en/{id}`, so a takedown waits for a deploy. Owner decision 2 is a prerequisite for Phase B.
- Static HTML has today's cache policy: `public, max-age=0, must-revalidate` plus an ETag for direct hits. The Worker hop sets the story policy it sets today.

### Fallbacks and rollback

- No file → the Worker renders as today. The deploy never fails for static pages. A failed carry ships without them, and the site still works.
- Rollback: `wrangler rollback` to the previous version restores its asset set. To turn static off, run the deploy with `--max 0` and no carry, or revert the commit. The Worker hop only serves a file that exists.

### Carry at scale

At 23.6k pages the carry downloads about 1.6 GB (about 350 MB compressed) per deploy, within a 6-minute step deadline shared with captures. A page not carried in time is not shipped, and the Worker renders it (a lost saving, not an error). Measure the first full-size run. If it is slow, restore `dist/client/{en,vi}` from `actions/cache` keyed by the manifest, and download only the difference.

### Limits

- Workers Paid allows 100,000 files a version (Free 20,000), each up to 25 MiB (Cloudflare limits page). wrangler is 4.173.1 (4.34 or later is needed for the higher count). The account is assumed Paid: p99 CPU 315 to 379 ms with no CPU-limit errors (inferred, not confirmed from billing). 23.6k pages plus about 300 build files fits. At about 11k pages a month the cap is reached in about 6 months. `--max-files` (default 90,000) stops new captures before that. Past days and a rolling cap on the oldest stories come next.

## Expected savings

| Phase                    | Invocations a day                               | CPU-ms a day             | Evidence                                                                                  |
| ------------------------ | ----------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------- |
| A (unit 1, Worker hop)   | 0                                               | about -0.9 M (about 29%) | settled `?lang` story CPU, 66.1k sampled × 20 × 0.79, minus 2 ms hits, a hop at 1 to 3 ms |
| B (`/en/{id}` canonical) | about -24k (about 29%)                          | about -1.0 M             | the same requests then skip the Worker, once crawlers move to the new URLs                |
| Backfill (one-off)       | +23.6k spread over about 6 days at 400 a deploy | +about 1 M once          | one render per page through the live site                                                 |

Phase A cuts CPU, not requests. Phase B is the step the owner asked for (no Worker at all), and it needs a reader-visible URL change.

## Owner decisions

1. **Phase B: `/en/{id}` and `/vi/{id}` as canonical.** Switch canonical, hreflang, sitemap, RSS and home links to the path form. `/{id}?lang=xx` then answers a cached 308 to it, so iOS, extension and Telegram links keep working. SEO cost: one redirect per old URL, and Google re-learns the URLs. A `/en/{id}` miss (stories under 72 h) must then render in place in that language. The 307 back to `/{id}?lang=en` is Phase A only, or the two redirects loop. Alternative with no visible change: a zone URL Rewrite Transform Rule from `/{8hex}` with `lang=en` to `/en/{id}` (dashboard). It needs the same in-place render for a miss, and a production check that rewrites run before asset matching.
2. **A scheduled deploy (daily), or a deploy on editorial change**, so a story settled or edited on a day with no push becomes static or drops. Today the job runs only on master pushes. Optional for Phase A, where the R2 marker covers takedowns. Required for Phase B.
3. **Confirm Workers Paid** (100k files). On Free the cap is 20,000 files and `--max-files` must drop to about 19,000.
4. **Edge HTML injection.** Answered 2026-12-12: the zone inserts all three into static HTML too (seen on `/en/0030f2fc`). Asked: confirm whether the zone's three HTML insertions (WebMCP bridge, Google tag gateway, Web Analytics beacon) also apply to static HTML. If they do not, static pages lose analytics and the bridge, and the strip must keep the tag gateway and beacon instead.

## Unit 1, built on `feat/static-pages`

- `apps/web/src/lib/static-pages.ts`: paths, capture checks, edge-insertion strip, manifest parse, settled selection.
- Worker: `/en|vi/{8hex}` miss → 307 to `/{id}?lang=xx` (before the legacy `/{cat}/{slug}` 308, which would pick the cookie language). Settled `/{id}?lang=xx` → the file through `env.ASSETS` when one exists and no `static-off` marker is set.
- `purgeStoryHtml` writes the `static-off/{id8}` marker.
- `carry-live-assets.ts` pins the static pages' chunks, then drops any page whose chunk it could not carry.
- `apps/web/scripts/static-pages.ts`: carry, drop, capture, manifest, pinned chunks for `carry-live-assets.ts`.
- `public/_headers`: `Content-Language` for `/en/*` and `/vi/*`.
- Deploy: `static-pages.ts` runs between the build checks and `carry-live-assets.ts`.

Verification and evidence: see below.

## Unit 1 evidence (2026-12-12, local)

Prototype first (a bare Worker plus assets in local workerd, wrangler 4.173.1):

- `/en/abcd1234` and `/en/abcd1234?lang=vi` serve the English file with the asset ETag and no Worker header. The query is ignored.
- `env.ASSETS.fetch` for a missing file returns 404 when the build has no `index.html` (aidr's has none). With an `index.html`, `not_found_handling = "single-page-application"` answers every miss with the shell, and the Worker never runs. So a static path must never get an `index.html` beside it.

Real build (`pnpm run build`, then `scripts/static-pages.ts --max-captures 6` against the live site, then `wrangler dev --config dist/server/wrangler.json`):

- The generator read 23,634 story pages from the sitemap and captured 6 (6 shipped, 0 rejected). The `.webmcp` edge loader was stripped from all 6.
- `GET /en/003348b4`: 200, `Cache-Control: public, max-age=0, must-revalidate`, ETag, `Content-Language: en` from `_headers`, and **no `server-timing`**. The Worker stamps `server-timing` on every response it makes, so no Worker ran. Body sha256 equals the manifest's.
- `GET /003348b4?lang=en`: `X-AIDR-Cache: STATIC`, the same bytes, `public, max-age=60, s-maxage=300, stale-while-revalidate=600`, `X-Robots-Tag: index, follow`. Worker time 2 to 6 ms warm (8 requests), against a 342 ms render of the Vietnamese page on the same dev server.
- `GET /003348b4?lang=vi` (no Vietnamese file): a render, never the English file.
- `GET /vi/003348b4` with `Cookie: news_lang=en`: 307 to `/003348b4?lang=vi`.

Checks: vitest on the touched and related files (`static-pages`, `server-static-pages`, `deploy-assets`, `edge-cache`, `server-*`, locale, slug), biome on changed files, `check-types`, one `pnpm run build`. The build and the local dev run were before the takedown marker and post-carry prune; those are covered by unit tests.

### Production check after a deploy

1. The deploy log prints `Static pages: N shipped (... carried, ... captured)`. The first deploy captures up to 400.
2. `curl -sI https://aidr.today/en/{id}` for an id from `/static-pages.json`: ETag present, no `server-timing: total` and no `x-aidr-cache` header.
3. `curl -sI 'https://aidr.today/{id}?lang=en'` on a cache miss: `x-aidr-cache: STATIC`.
4. Workers Observability: no events for path `/en/{id}`. Story CPU per day falls as captures cover the archive. Compare against the 12-11 baseline: 84,224 invocations, 3.09 M CPU-ms.
5. Each edge loader (`.webmcp`, `/hello/`, `cloudflareinsights`) appears once on a static page. If the edge does not inject into static HTML, those pages lose the tag gateway and the beacon (owner decision 4).
6. A second deploy logs 0 carry misses: carried bytes match their sha256. After a render version change the deploy logs `N dropped for older story page code` and, in that run, `captured nothing`; the next logs 400 captured and the rest carried.
   After a version change, `curl -sI -H 'Accept: text/html' 'https://aidr.today/{id}?lang=en'` shows `x-aidr-story-render` equal to the build's, and a settled story that was an `x-aidr-cache: R2` hit shows the new markup.
7. Open a static page whose build is more than 48 h old and follow a link to another route. It must load, after one reload at most.
8. Reject a settled story in admin: its `?lang=` page stops answering `x-aidr-cache: STATIC` at once.

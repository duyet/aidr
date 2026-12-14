# Architect: edge cache and routes (PLAN.md boundary 7)

Status (2026-12-14, ecb98a80): IN FLIGHT. CF cost and caching lane (perf/cf-cost); not audited in the 2026-12-14 sweep.

## Current shape

1. Search params. `normalizedCacheUrl` (`src/lib/edge-cache.ts`) decides per path whether a route reads only `lang`/`locale`. The decision is `readsOnlyLocaleParams`, a function of two regexes and `locale-routing` helpers, defined inside the cache file. A route that gains `validateSearch` is not seen by it.
2. Settled hint. A route sets `x-aidr-edge-fresh` on its Response. Four exits in `edge-cache.ts` (`renderStaged`, the non-storable MISS, `stamp`, and `toClient` via `stamp`) each strip it. `toStored` copies it into the stored copy (Cache API and R2), where it only waits to be stripped again. A new exit that forgets the strip leaks it.

## Target

```ts
// src/lib/edge-cache-routes.ts: the one owner of "which params does this path read"
export function edgeSearchParams(pathname: string): ReadonlySet<string> | null; // null: every non-tracking param

// src/lib/edge-cache.ts
interface Rendered { response: Response; settled: boolean } // hint already removed
function takeSettled(response: Response): Rendered         // the only reader of EDGE_FRESH_HINT_HEADER
```

`cachedSsrResponse` and `cachedLocaleResponse` keep their public signatures (`render: () => Promise<Response>`) and wrap `render` once with `takeSettled`. Everything below that wrap sees a header-free Response plus a boolean, so no exit can leak and nothing stored carries the hint.

## Steps

1. Characterization: a test per route file in `src/routes` that declares `validateSearch` must not be classified locale-only; a new route file fails the test until it is listed. Hint stripped on every exit (existing tests, plus the non-storable and revalidation exits).
2. Move the route classification into `edge-cache-routes.ts` (`edgeSearchParams`); `normalizedCacheUrl` and `briefFresh` import it.
3. Replace the four strips with `takeSettled` at the render boundary.

## Left

The route files do not yet export their own param lists. `validateSearch` bodies are functions, so the table cannot be derived from them without importing route components into the cache module; the test in step 1 is the binding. Routes with `validateSearch` (`/`, `/calendar`, `/weeks`, `/data`, `/subscribe`, `/contribute/new`, `/submit`) still key on the full query minus tracking params.

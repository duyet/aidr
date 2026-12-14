# Story page render profile, 2026-12-10

Status (2026-12-14, ecb98a80): PARTIAL. Harness and lazy imports shipped (edae871a, 51c2db09, efcf4e82); the quiet-host re-measure is open and the lighter renderer is superseded.

Item status (2026-12-14):

- DONE: Harness and OG, admin and MCP lazy imports: `og.$id.tsx:88-89`, `admin.$.ts:21-22`, `-route-tree-imports.test.ts`.
- SUPERSEDED: Lighter story renderer: the plan says do not build it yet; raise the cache HIT share first (cache lane).
- OPEN: Re-measure on a quiet host (`Intl.Segmenter`, `serveThroughCache` 12 ms): needs two vite builds (not done in sweeps).

Where a story page miss spends Worker CPU, measured in workerd, and whether a lighter story renderer is worth building. The harness is `apps/web/scripts/story-render-profile.ts`.

## Method

- Production build (`vite build`) served by `wrangler dev` from `dist/server`. That is the same workerd runtime and the same 230 modules as the deploy.
- The local D1 gets every migration plus 121 clones of one real story (`scripts/fixtures/story-profile/story.json`, public `/api/story` data). Each clone has its own 8-hex prefix, so every request is a cache miss on both the Worker cache and the R2 tier.
- The V8 CPU profiler runs through the inspector at 50 µs sampling. Frames are mapped back to source with the build's source maps and bucketed by the first matching rule (`PHASES` in the script).
- Three tiers per run:
  - **first** is the isolate's first story render, when the lazy chunks load.
  - **early** is the next 10 renders, with code still mostly unoptimised.
  - **warm** is 100 more.
- **app CPU** is sampled CPU minus the D1, Cache API and R2 simulations. Locally those bindings run on the same thread; in production they are RPCs.
- What is not captured:
  - Top-level evaluation of `index.js` runs before `Profiler.start`, so isolate startup is not in "first".
  - Native HTMLRewriter work outside a JS stack lands in "native, no js stack".
- The machine is shared, so runs alternate A/B and the median is reported. One pair, taken during a load spike, read 2-15x high on both sides.

## Premise check

The story component itself is a small part of the cost (about 2.9 ms in Node). The rest is not React render as a whole. It is cold code.

| Tier (app CPU, ms per request, before)                | first | early | warm |
| ----------------------------------------------------- | ----- | ----- | ---- |
| Total                                                 | 148   | 27    | 22   |
| React render (root layout, header, footer, story)     | 47    | 8.4   | 5.6  |
| Router stream transform (`transformStreamWithRouter`) | 9     | 5.8   | 4.0  |
| Module evaluation and other code with no marker       | 35    | 2.3   | 4.2  |
| Cache and telemetry code                              | 19    | 1.0   | 0.6  |
| Router and Start (match, load, head)                  | 12    | 0.9   | 0.5  |
| Dehydration (seroval, ssr-server)                     | 10    | 1.5   | 0.6  |
| HTMLRewriter JS handlers (ssr-head)                   | 0.5   | 0.9   | 1.3  |

- The dehydrated payload is 6.8 KB of a 71 KB page, and serialising it costs about 1.5 ms. Shrinking it would save little, so it is not changed.
- The first render costs 5-7x a later one. Production isolates are long-lived but serve few requests. One HKG isolate had served 22 requests in 27 minutes (`Server-Timing: iso` on `/null`, measured). So most production misses run as first or early renders, and the 59 ms production p50 sits between those two tiers. Cold-path work is what costs money.
- Open: on the first render, `serveThroughCache` shows 11.7 ms of self time that no sub-frame explains. It is probably lazy compilation charged to the caller. It was not investigated further.

## Implemented: OG renderer out of the page render path

`src/routes/api/og.$id.tsx` and `og.date.$date.tsx` imported `@cf-wasm/og` and `day-og-render` at the top of the file. API routes sit in the route tree that every page render loads, so each new isolate evaluated satori, resvg/yoga glue and tiny-inflate on its first story, home or day render. Both handlers now import the renderer when they run. The ingest day card already did the same (`index.js`).

| first-render app CPU (ms) | run 1 | run 2 | median (3 runs) |
| ------------------------- | ----- | ----- | --------------- |
| before                    | 147   | 148   | 148             |
| after                     | 116   | 114   | 116             |

That is **-32 ms (-22%) per new isolate's first page render**, with early and warm unchanged (27/28 and 22/22). OG requests pay the import once per isolate instead, which costs what it did before.

Monthly saving (estimate): 1.64M Worker runs a month. If 5-10% are an isolate's first page render, that is 2.6-5M CPU ms a month.

## Follow-up, 2026-12-11: the rest of the first-render cuts

**The renderer was still in the page render path.** `og.$id.tsx` kept a static import of `og-fonts`, which the build put in the same chunk as the day card renderer. So the router chunk imported that 800 KB chunk (satori, opentype, linebreak, tiny-inflate) and every new isolate still evaluated it. `og-fonts` is now loaded in the handler. Check the built chunks, not only the source: a dynamic `import()` does nothing if anything else imports the same chunk statically.

**Admin and MCP handlers load on demand.** `admin.$.ts` and `mcp.ts` import their handlers inside the handler. The router chunk went from 517 KB to 262 KB.

`src/routes/-route-tree-imports.test.ts` fails if one of these modules is a static import of the route tree again.

This also corrects the section above. The build of commit `ee041b7b` still evaluated satori on the first story render, so its -32 ms did not come from skipping the renderer. HEAD read 152-184 ms in this session's quietest runs, not 116. Do not add the two savings, or compare absolute numbers across the sessions.

### Measured

Base against the final tree, ten alternating runs (`--requests 1`), on a shared host at 1-minute load 6 to 20:

| First render, median of 10 | base   | final  | final lower in |
| -------------------------- | ------ | ------ | -------------- |
| Lazy module evaluation     | 52 ms  | 26 ms  | 9 of 10        |
| Total app CPU              | 233 ms | 250 ms | 6 of 10        |

The `day-og-render` chunk is no longer evaluated (about 16 ms on quiet runs, up to 50 ms under load) and lazy module evaluation is halved. **The change in total first-render CPU is unresolved on this host.** Earlier, partial builds read lower (quietest runs 112-150 ms against 152-184 ms), but those are not the final tree. Early and warm were not measured for the final tree. Re-measure on a quiet host.

The admin and MCP cut alone: the router chunk's evaluation, as a ratio to unchanged story chunks in the same run, went from 0.43 (n=16) to 0.29 (n=5 to 16 per build), about 0.5 ms.

### Tried and reverted (no measured gain)

- **Other API routes** (system, YouTube auth, Clerk webhook, thumb, report, events, story ranking). The router chunk fell further to 233 KB, but its evaluation time did not change against the admin and MCP cut alone.
- **`worker/time.ts`.** The formatter is already built on first use. Computing the audience date from the fixed offset removed about 2.4 ms there, and `storyClock`, the next `Intl` user, picked up about the same.
- **Lazy `Intl.Segmenter` in `seo.ts`: unresolved, the best candidate for a quiet-host run.** The head chunk's evaluation fell from about 6 ms to none, and the first date formatter then cost 2-5 ms more on the quieter runs (far more under load), so ICU setup partly moves to the next `Intl` user. Only descriptions over 200 characters use the segmenter (16 of 341 live EN and VI summaries), so most pages would not build it at all. The net was not clear under load.
- **`@ui-sdk` `definePrimitive`.** About 1.5 ms at import and 3 ms during render. No lever in our code short of loading different components.
- **`serveThroughCache` self time.** 0 in most runs and 12-24 ms in a few, in builds before and after alike. Not investigated further.

## Design (not built): a lighter story renderer

**Idea.** Answer `/{8-hex}?lang=` misses in `server.ts` before `handler.fetch`:

1. Run `getStory` with no router.
2. Render the same component tree with `renderToReadableStream` inside a minimal static router context.
3. Emit the head from `articleHead`, plus a hand-written `$_TSR` bootstrap so the client router hydrates as it does today.

The story entry would load only the story route's modules, not the 517 KB router chunk with every route.

**Expected saving** (from the early tier, which is the closest to production):

- It removes the router stream transform (5.8 ms), dehydration via Start (1.5), and router and Start (0.9). That is about 8 of 27 ms, or 30%.
- React render stays, because markup parity needs the same tree.
- On first render it also skips evaluating the route tree, about 30-50 of 116 ms (estimate).
- Story SSR is about half of Worker CPU, so that is roughly 8-14M CPU ms a month (estimate). That is short of the 20-30M hoped for.

**Risks**

- Hydration parity. The client router expects Start's dehydrated match state (`$_TSR`, loader data, route context with `lang`). Any drift causes a full client re-render, or a mismatch that is only visible in the browser.
- Head and SEO parity. `articleHead`, the root `head()` (robots, icons, iOS banner), JSON-LD, the `withSsrHead` boot script, `Content-Language`/`Vary`/`Cache-Control`, the settled hint, and the 307 canonical redirect and 404 paths all have to match byte for byte, or crawlers see two versions.
- Two render paths to keep in step: every root layout change would need the same change in the light entry.

**Effort.** One to two weeks, including a parity test that diffs light and Start HTML across EN/VI, missing, merged and redirect cases.

**Recommendation.** Do not build it yet.

- Cheaper levers first. The route tree cuts are done or ruled out (see the follow-up above).
- Raise the story cache HIT share, which was 4% of Worker-served story requests in the cost report. Only a HIT saves CPU.
- Re-measure with this harness after each change.

## Rerun

```bash
pnpm --filter @aidr/web exec vite build
cp -r apps/web/dist /tmp/dist-a          # optional: keep a build to compare with
pnpm --filter @aidr/web exec tsx scripts/story-render-profile.ts --requests 100 [--dist /tmp/dist-a] [--out DIR]
```

The script writes `report.json` and three `.cpuprofile` files, which open in Chrome DevTools. It stops the `wrangler dev` it started.

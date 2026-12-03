# Architect: admin surface (PLAN.md boundary 3, unit C3)

Goal: one input layer and one route table that REST (`/api/admin/*`) and MCP (`/api/mcp` operator tools) both use, the auth gate applied once, and a real type for Clerk claims. Users and channels see no change: same responses, same messages sent, same DB writes.

## Current shape

- `src/routes/api/admin.$.ts` (1,149 lines) is one `handle()` with about 60 `segments[0] === ...` branches, plus a `handleMail` sub-router. The gate runs once after `/me`. The surface rules are spread across the branches: body reading, error-to-status mapping, `no-store`.
- `worker/admin/mcp.ts` `callAdminTool` is a second switch over the 12 operator tools. It calls the same handlers with its own argument mapping, for example `args.id as string` and `args as unknown as Parameters<typeof upsertSource>[2]`.
- Both surfaces use `as` to cast raw bodies to handler types that claim more than anything checks. `UpsertSourceInput.name: string` is checked only for truthiness. `UpdateItemInput.importance: number` is not checked at all. `deleteSource(id: string)` gets whatever MCP sends.
- `ClerkPayload` (`worker/admin/clerk.ts`) is `{ sub, iss, exp, nbf?, [key: string]: unknown }`. The admin decision reads `payload.metadata` and `payload.publicMetadata` through casts.

## Two shapes considered

A. **Operation registry plus a path table.** `ADMIN_OPERATIONS` is keyed by tool name, each entry `{ parse(args), run(env, input) }`. A separate REST table maps paths to operations. MCP args are the canonical input, and REST adapters build that record. It was rejected for three reasons:
- REST and MCP feed the day-video handlers differently: path date versus args date, and only REST checks that the body is an object. Merging them into one record changes the order of the checks.
- It still needs two tables, one for operations and one for paths.
- It moves validation out of handlers that already parse `unknown` correctly, which churns about 40 direct handler tests for no type gain.

B. **One route table. Each entry carries its REST handler and, optionally, its MCP tool binding. Handlers are the parse boundary.** (chosen)
- `worker/admin/routes.ts` exports `ADMIN_ROUTES`, each entry `{ method, path: "day-videos/:date/telegram", public?, handle(req), tool?: { name, call(env, args) } }`, and `matchAdminRoute(method, segments)`.
- The entry owns the REST reading: path params, query, body through the shared readers in `worker/admin/input.ts`. It also owns the REST result mapping and the MCP argument mapping, next to each other, so the two surfaces cannot drift apart.
- `admin.$.ts` resolves env, matches, gates every entry except `public` ones (only `/me`), runs `handle`, and sets `no-store`.
- `mcp.ts` finds the tool's entry by name. A test pins that every `AdminMcpToolName` has exactly one entry.
- Handlers take `unknown` for anything that crosses the boundary and parse first. That is already true of triggerIngest, unmerge, undo, check, backfillTags, regenerateTldr, reviseStoryCaption and the day-video handlers. Their types claim no more than they check.

## Target types

- `input.ts`:
  - `readJsonBody(req): Promise<unknown | HandlerError>` and `readOptionalJsonObject(req): Promise<Record<string, unknown> | HandlerError>` are the two body readers both surfaces share.
  - `isRecord(v): v is Record<string, unknown>`.
  - Fields that no check reads today stay `unknown` in the parsed shape. Where a handler relies on JS coercion of such a field, it writes the coercion out (`Number(x)` where `Math.max` coerced, `String(x) in adapters` where `in` coerced), which has the same semantics.
- `ClerkPayload` is `{ sub: string; iss: string; exp: number; nbf?: number; role?: string; name?, first_name?, given_name?, last_name?, family_name?, username?: string }`. `parseClerkClaims(raw)` builds it inside `verifyClerkToken`, before the JWKS fetch, at the place where the sub/iss/exp checks are today. `role` keeps today's precedence: `metadata.role` shadows `publicMetadata.role` whenever it is defined, even when it is not "admin". A non-string role becomes `undefined`, which is equivalent because the only test is `=== "admin"`. The name fields stay because `src/lib/clerk-auth-fn.ts` reads them for `userName`.

## Migration steps (one commit each, biome plus the adjacent vitest files after each)

1. This file.
2. Characterization tests on today's code. REST: every route through the exported `Route` with the handler modules mocked to echo their arguments, plus the edge rows listed below. MCP: all 12 tools with their exact arguments. Clerk: the role-shadowing cases. Edge rows:
   - a 401 comes before a 404
   - `mail/campaigns/x/preview/extra`
   - `mail/preview` and `mail/feedback` win over the generic `mail` branch
   - `tldr/regenerate` with and without a date
   - `sources//x`
   - percent-decoding on translation-reviews and jev-verdicts
   - invalid JSON on `notify/digest/preview-email` and `notify/digest/preview`
   - DELETE on `mail`
3. `ClerkPayload` parsed in `verifyClerkToken`, and `isClerkAdmin` reads `role`.
4. `ADMIN_ROUTES` with the gate applied once. `admin.$.ts` and `callAdminTool` both use it. The casts at the call sites go.
5. The handler params that lied become honest (`unknown` or `Record<string, unknown>`): upsertSource, deleteSource, updateItem, and the day-video body params.

## Left for an owner decision

Each item below can only get an honest type by rejecting input that is accepted today. That changes responses, so it is out of scope for a behavior-identical refactor.

- `pushItems`: `published_at`, `title_vi`, `tags` and the score fields are not checked, yet they reach `toEpochSeconds(number)` and `prepareLoggedTranslationUpsert({ title: string | null })` (`worker/d1-bind.ts`, out of scope). An honest type needs `typeof` checks, which would turn `title_vi: 5` from stored into a 400. The one remaining cast sits on the shared push entry.
- `decideSuggestion`, `decideSubmission`, `decideTranslationKnowledge`: `id` is checked only for truthiness, and it flows into `worker/suggestions.ts`, `worker/submissions.ts` and `worker/translation-knowledge.ts` as a string.
- `reprocessToday`: a non-array, non-string `steps` throws a TypeError today (a 500). Parsing it would answer 400.
- Mail routes (`worker/mail/campaigns.ts`, out of scope): `saveCampaign`, `wrapCampaign`, `upsertTemplate` and the preview draft still cast the body.
- B6 (an audit actor on every mutation) has not landed. It owns the same files. With the table in place, "resolve the actor once after the gate" becomes one line in `admin.$.ts`.

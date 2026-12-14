# Architect: admin surface (PLAN.md boundary 3, unit C3)

Status (2026-12-14, chore/plans-sweep): PARTIAL. Steps 1-5 landed; one cast remains at `src/lib/clerk-auth-fn.ts:43`. A sweep attempt (96805ebe) was reverted (1a17c513).

Item status (2026-12-14):

- DONE: Route table and input layer: `worker/admin/routes.ts:175`, `input.ts`, `handlers/` (13 files), actor resolved at `admin.$.ts:30`.
- OPEN: Last `ClerkPayload` cast: `clerk-auth-fn.ts:43` `as ClerkPayload`. A sweep attempt (96805ebe) was reverted (1a17c513): `parseClerkClaims` requires `iss` and `exp`, which drops display names for cookie sessions and broke plan 032's tests. It needs a name-only claims reader.
- OWNER-ONLY: `pushItems`, `decide*`, `reprocessToday` and mail body casts: honest types would turn today's accepted input into 400s, a product decision.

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

## Migration steps (landed in this order, biome plus the adjacent vitest files after each)

1. This file.
2. Characterization tests, all green on the code as it was before the refactor:
   - `src/routes/-api-admin-routes.test.ts`: 114 REST rows through the exported `Route`, with handler mocks that echo their arguments. It also checks that every route except `GET /me` answers 401 before any handler runs, plus error mapping, the ingest 500, the feedback fallback and the mail 404 default.
   - `worker/__tests__/admin-mcp-tools.test.ts`: all 12 operator tools, checked for the exact arguments each handler gets (`toStrictEqual`), plus an isError result and a thrown ingest trigger.
   - `worker/__tests__/admin-clerk.test.ts`: signs real RS256 tokens to cover role shadowing, the name claims and `nbf`.
3. `ClerkPayload` is parsed inside `verifyClerkToken`, and `isClerkAdmin` reads `role`.
4. Handler params now claim only what the handlers check:
   - `upsertSource` and `deleteSource` take `id: unknown`.
   - `updateItem` takes `Record<string, unknown>` and coerces with `Number(x)` where `Math.max` coerced before. A test pins this.
   - The three day-video handlers take a body of `unknown` and guard it with `isRecord`.
   - The MCP argument and body readers moved to `worker/admin/input.ts`.
5. `ADMIN_ROUTES` in `worker/admin/routes.ts`, with the gate applied once in `admin.$.ts`. `mcp.ts` gets its tool from the same table, and tests check that `/me` is the only public entry, that every entry has a test row, and that each tool runs through exactly one route.

## Left for an owner decision

Each item below can only get an honest type by rejecting input that is accepted today. That changes responses, so it is out of scope for a behavior-identical refactor. Each remaining cast is in `worker/admin/routes.ts`.

- `pushItems` (`pushRawItems`, shared by REST and MCP): `published_at`, `title_vi`, `tags` and the score fields are not checked, yet they reach `toEpochSeconds(number)` and `prepareLoggedTranslationUpsert({ title: string | null })` (`worker/d1-bind.ts`). An honest type needs `typeof` checks, which would turn `title_vi: 5` from stored into a 400.
- `decideSuggestion`, `decideSubmission`, `decideTranslationKnowledge`: `id` is checked only for truthiness, and it flows into `worker/suggestions.ts`, `worker/submissions.ts` and `worker/translation-knowledge.ts` as a string.
- `reprocessToday`: a non-array, non-string `steps` throws a TypeError today (a 500). Parsing it would answer 400.
- Mail (`worker/mail/campaigns.ts`, outside `worker/admin`): `saveCampaign`, `wrapCampaign`, `upsertTemplate` and the `mail/preview` draft still cast the body.
- `src/lib/clerk-auth-fn.ts` still casts `session.sessionClaims as ClerkPayload`. It compiles only if Clerk's `JwtPayload` is comparable to the parsed shape. The honest fix is to export `parseClerkClaims` and call it there, which is outside `worker/admin`.
- B6 (an audit actor on every mutation) has not landed and owns the same files. Resolving the actor once after the gate is now one line in `admin.$.ts`.
- Not done: the PLAN C3 split of `handlers.ts` into `worker/admin/handlers/*.ts`. This kickoff did not ask for it.

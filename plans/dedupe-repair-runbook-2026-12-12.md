# Dedupe repair runbook, 2026-12-12

Status (2026-12-14, ecb98a80): OWNER-ONLY. Code, fixtures and tests are on master; what is left is remote D1 applies and held calls for the owner.

Item status (2026-12-14):

- DONE: Code: `worker/dangling-merges.ts`, `unmerge-793` and `unmerge-797` decisions, `unmerge-decisions-fixtures.test.ts`, `dangling-merges.test.ts`.
- DONE: #728 share cards (issue closed, unmerge applied 12-10) and #797 model check (issue closed).
- OWNER-ONLY: #733 two held calls: rows 5a000d84 and d6956205 need keep-or-merge (issue open).
- OWNER-ONLY: Step 2 (#793/#791): `unmerge --dangling scripts/fixtures/unmerge-793/decisions.json`, then `--apply`; Time Travel bookmark first; remote D1 write.
- OWNER-ONLY: Step 3 (#758): `backfill-tags --apply` after step 2's undo window; fresh dry run first.
- OWNER-ONLY: The 126 rows left after step 2: optional hand labelling; leaving them hidden is safe.
- DONE: Do not apply unmerge-790 and unmerge-749: deliberate no-ops (issues closed).

Issues: #728, #733, #758, #791, #793, #797 (duyet/aidr). Every number below was measured read-only on 2026-12-12 against production D1 `aidr` from `origin/master` `fbb42e14`. Nothing here was applied by this branch: no D1 write, no deploy, no model call.

## Where each issue stands

| Issue                    | State today                                                                                                                                                                                                                          | What is left                                                                                                                                                                                                                                  | Who                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| #728 share cards         | `unmerge-728` and `unmerge-gate-split` applied 2026-12-10 13:47 UTC (batches 1796910426345, 1796910446702). Both dry runs are now all `noop:already-unmerged`. `6cdf64e4`, `d9ae5a9e` and `959ee4f9` have an empty `media_manifest`. | The 41 stories that lead with a 0-1 shared-word member are a hand-check list, not a verdict.                                                                                                                                                  | none (closed)             |
| #733 wrong LLM merges    | applied (above)                                                                                                                                                                                                                      | Two calls: `5a000d84` under `83406123` (Apple TV 4K card inside a HomeView story, still held) and whether `d6956205` (the-decoder, GPT-6 Astra physics 49 of 50) duplicates `b639c583` (marketbrief, same result as 98%). Both rows are live. | owner                     |
| #758 untagged canonicals | `backfill-tags` dry run: tag 14, noMatch 355, recent 9. It includes `caed2b7e` (MIT), restored on 12-10. The 11 canonicals the issue names are all `noMatch`: 9 are Vietnamese vnexpress titles, 2 are HN.                           | Apply `backfill-tags` (step 3). Leave the 11 at `[]` (see below).                                                                                                                                                                             | owner                     |
| #797 model check         | Code on master (`worker/unmerge/check.ts`, `check-run.ts`). Verdicts are stored and current: the dangling dry run has no `needs-model-check` bucket. The 10-16 apply restored 253 of 639 rows.                                       | nothing in code. The rest is #793.                                                                                                                                                                                                            | closed as covered by #793 |
| #791 dangling rows       | 386 rows (203 stories) still point at no item. No new one since 10-21: 0 in the last 2 days.                                                                                                                                         | Health guard (this branch). The 386 rows are #793.                                                                                                                                                                                            | lands with next ship      |
| #793 labels              | Held: 27 stories where the model check found a match, 172 near-duplicate by title, 4 intentional holds.                                                                                                                              | Apply `scripts/fixtures/unmerge-793/decisions.json` (step 2), then decide on the 126 left.                                                                                                                                                    | owner                     |

## What this branch adds

- `worker/dangling-merges.ts`: the `dangling-merge` health alert (#791). It counts merged rows whose `duplicate_of` is no item and that were first fetched in the last 2 days, so the 386 September rows never fire it. A row merged by the upsert long after its first fetch is not counted.
- `scripts/fixtures/unmerge-797/decisions.json`: the 20-entry decisions file from the #797 comment of 2026-10-16, which was the only copy. It holds four stories on purpose (sameAs on one row, distinctFrom on the other, so the planner reports "decisions disagree"). Never drop either half. Without it `--dangling` would publish those stories.
- `scripts/fixtures/unmerge-793/decisions.json`: that file plus 260 new `sameAs` entries (134 stories) read by hand from the dry run: the held story and its candidate describe the same event (same company, same figure or launch). It only re-points. No entry publishes a hidden story, and every unsure story stays held. `worker/__tests__/unmerge-decisions-fixtures.test.ts` keeps it a strict superset of the 797 file.

## Setup

Run from `apps/web` of a master checkout that has this branch merged, with `.env.local` reachable:

```
A="pnpm exec tsx --env-file=/home/duyet/project/aidr/.env.local scripts/aidr-agent.ts"
```

A dry run plans with the local checkout. `--apply` re-plans inside the deployed Worker and writes only what it plans there. Rerun the dry run right before each apply.

## Steps, in order

1. **Bookmark** (last resort rollback, read-only):

   ```
   pnpm exec wrangler d1 time-travel info aidr --json
   ```

   Keep the bookmark. A Time Travel restore throws away every write since, including ingest.

2. **#793 / #791 / #797: dangling restore with the labelled file.**

   ```
   $A unmerge --dangling scripts/fixtures/unmerge-793/decisions.json
   ```

   Expect `pairs` = `{"repoint":207,"skip:needs-decision":126,"skip:twin-busy":53}`, `restoredPublished` 0, `sourceRowsMoved` 64. Writes: 207 `duplicate_of` changes, tags on 41 live stories, `rank_score` on 21, image or manifest on 11, points and comments on 4. Nothing is published and nothing is sent.

   ```
   $A unmerge --dangling scripts/fixtures/unmerge-793/decisions.json --apply
   ```

   Then spot-check: pick 5 of the repointed stories from the plan JSON and open their canonicals on aidr.today. Decide on undo within about 30 minutes: `$A unmerge --undo <batchId>` as a dry run, then `--apply`, newest batch first. Then run the same `--apply` once more: the 53 `twin-busy` pairs re-point after the first batch.

   Check after both: `SELECT count(*) FROM items WHERE status='merged' AND duplicate_of IS NOT NULL AND NOT EXISTS (SELECT 1 FROM items c WHERE c.id = items.duplicate_of)` should read 126, down from 386. Run it with `pnpm exec wrangler d1 execute aidr --remote --command "<sql>"`.

   **Never** run `--dangling` with no decisions file or with a file that lacks the four holds: it would publish `7c83ee87`, `5232a423` and `75e8133a`.

3. **#758: tags.** After the step 2 undo decision, because the unmerge undo guard covers `items.tags`:

   ```
   $A backfill-tags
   $A backfill-tags --apply
   ```

   Expect `{"tag":14,"noMatch":355,"recent":9}` before step 2. Step 2 can change the counts; read the dry run. The 9 `recent` stories wait until they are past the 72 h re-rank window. Undo: `$A unmerge --undo <batchId>`.

   The 11 canonicals the issue names stay `[]`. They are Vietnamese vnexpress headlines and two HN titles that name no entity or theme. Ingest would store them the same way, and "a wrong tag is worse than none" is the rule in `worker/tag-fallback.ts`. If you want them tagged, send the tags by hand through a guarded batch; do not use SQL.

4. **Verify the share cards (#728).** Read-only:

   ```
   pnpm exec tsx --env-file=/home/duyet/project/aidr/.env.local scripts/unmerge-foreign-media.ts
   ```

   Expect `leadingCount` about 41. `270d2009` stays in the list: its three members are the same OpenAI math story, so it is a false positive of the word-overlap bucket.

## The 126 left after step 2

These are 3 months old, hidden, and nobody sees them. Leaving them hidden is safe, and the health guard ignores them. To label more, dump the held stories with their candidates:

```
$A unmerge --dangling scripts/fixtures/unmerge-793/decisions.json > dry.json
jq -r '.plan.canonicals[].pairs[] | select(.outcome.reason=="needs-decision") | [.pair.group, (.outcome.candidates // [] | map(.id + " " + .title) | join(" || "))] | @tsv' dry.json | sort -u
```

For the title of the held story run a read-only `SELECT id, source_id, title FROM items WHERE id IN (...)` on the group ids. Add `{ "mergedId": "<64-hex>", "sameAs": "<64-hex>" }` to re-point, or `distinctFrom` to publish it unless a live row matches. Every id must be 64 hex characters.

## Do not apply

- `unmerge-790` (#792): it republishes `eed67d86`, which is already live as `4228cb91`. Fix the pair with `sameAs` first and hand-read the other 66 restores. #790 is closed.
- `unmerge-749`: 2 restores and 1 hold left; #749 is closed. Apply only with a fresh decision.

## Rollback

```
$A unmerge --undo <batchId>            # dry run
$A unmerge --undo <batchId> --apply    # newest batch first
```

A target changed since the apply becomes a `conflict` and writes nothing. Batch ids print on every apply; list them with `SELECT DISTINCT ts FROM admin_audit WHERE action LIKE 'unmerge.%' ORDER BY ts DESC`. The 12-10 batches are past a safe undo: treat them as final.

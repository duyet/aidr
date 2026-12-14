# Data repair plan, 2026-12-10 (read-only first pass)

Status (2026-12-14, chore/plans-sweep): PARTIAL. 728/733 unmerge applied 2026-12-10; the 791/797 guard and fixtures are on master; the unmerge-790 fixture is fixed on this branch (9f814efd, sweep); remote D1 applies stay owner-only.

Item status (2026-12-14):

- DONE: #728/#733 unmerge-728 and gate-split applied 2026-12-10 13:47 UTC; dry runs are all `noop:already-unmerged`.
- OWNER-ONLY: #758 `backfill-tags --apply`: remote D1 write; current dry run {tag:14, noMatch:355, recent:9}.
- DONE: #791 dangling-merge health check: `worker/dangling-merges.ts` (e152c620), wired in `health.ts` and `owner-alerts.ts`.
- DONE: #797 decisions file: `scripts/fixtures/unmerge-797/decisions.json` (20 entries) and a fixtures test.
- PARTIAL: #793 labels: 260 `sameAs` labels for 134 stories; about 126 stay unlabelled and hidden; 3 intentional holds need the owner.
- OWNER-ONLY: #791/#793/#797 `unmerge --dangling` apply: remote D1 write; Time Travel bookmark first.
- DONE: unmerge-790 fixture: the eed67d86 pair now points at its live story 4228cb91 (9f814efd, sweep). The 790 apply stays OWNER-ONLY (next item).
- OWNER-ONLY: unmerge-790 and unmerge-749 apply: held; need fresh approval and hand-read labels.
- OWNER-ONLY: #728 foreign-media hand check: about 41 leading stories to review by hand.

Issues: #728, #733, #758, #791, #793, #797 (duyet/aidr). The owner approved these repairs. This pass wrote nothing to production: no D1 write, no deploy, no admin mutation, no model call.

## How the numbers were measured

- Measured 2026-12-10 13:37–13:43 UTC on checkout `ca6e164c`. That is `origin/master`: `gh api .../commits/master` returned the same sha, and there is no diff in `worker/unmerge`, `aidr-agent.ts` or `cf-d1.ts`. `/api/health` was ok. It exposes no version, so I could not confirm the deployed Worker is `ca6e164c`. Master pushes deploy through CI.
- Production D1 is `aidr` (`0c8f3efe-…`) on account `7df185a1…` (the AnyRouter account), as `apps/web/wrangler.toml` names it. `CLOUDFLARE_ACCOUNT_ID` in the repo-root `.env.local` matches it.
- Tools: every dry run of `agent unmerge` and `agent backfill-tags` goes through `wranglerSelect` (`scripts/cf-d1.ts`). It accepts a single SELECT only and throws if D1 reports `changed_db` or `rows_written`. The ad-hoc checks used `wrangler d1 execute --remote` with SELECTs only.
- The dry run plans with the local checkout. `--apply` re-plans inside the deployed Worker and writes only what it plans there. So **re-run the dry run right before every apply**, from a master checkout, because each apply changes the plan of the next one.
- Commands run from `apps/web`. Prefix used below:

  ```
  A="pnpm exec tsx --env-file=/home/duyet/project/aidr/.env.local scripts/aidr-agent.ts"
  ```

## Summary of today's counts

| Item                                                  | Dry run today                                                                                                   | Writes if applied                                                    | Human judgement needed                    |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------- |
| #728/#733 `unmerge-728`                               | restore 8, regroup 4, needs-decision 1, merged-elsewhere 11, noop 68                                            | 8 stories published, 7 canonicals changed, 14 foreign assets removed | 1 pair held (`5a000d84`)                  |
| #733 `unmerge-gate-split` (#964)                      | restore 4, regroup 1                                                                                            | 4 stories published, 4 canonicals changed, 4 foreign assets removed  | none                                      |
| #758 `backfill-tags`                                  | tag 13, noMatch 350, recent 9                                                                                   | `items.tags` on 13 stories                                           | 11 unmerge canonicals stay `[]` (noMatch) |
| #791/#797 `--dangling` with `decisions-1016b.json`    | needs-decision 386 (386 rows, 203 stories)                                                                      | **0 writes today**                                                   | all of it (#793)                          |
| #791/#797 `--dangling` **without** the decisions file | restore 3, regroup 3, needs-decision 380                                                                        | would publish 3 unsure stories                                       | **never run this**                        |
| #793 label the held stories                           | 203 stories (386 rows): 200 held by the planner, every one with candidates, plus the 3 intentional unsure holds | none until labelled                                                  | 203 stories                               |
| Related, not approved: `unmerge-749`                  | restore 2, needs-decision 1, merged-elsewhere 4, noop 19                                                        | 2 published, 1 new untagged canonical                                | 1 pair held                               |
| Related, not approved: `unmerge-790` (#792)           | restore 69 (67 published, 2 rejected), regroup 15, needs-decision 27, demoted-canonical 2                       | 40 canonicals changed, 4 new untagged canonicals                     | **known duplicate in it, see below**      |

Cost: none of the approved steps calls a model. The dangling model check is already stored and current: the dry run has no `needs-model-check` bucket. A cluster prompt or gate change before #793 is labelled bumps `CHECK_VERSION` and queues the check again. The last one took about 22 calls and cost under $0.06. It needs `--confirm-llm` and must not run while local evals share the key (#656). D1 reads are cheap: each dry run is 2–27 SELECTs. The foreign-media report is 55 queries and about 647k rows read.

## Rollback

1. **First choice: undo by batch.** Every apply prints `batchId`. Run `$A unmerge --undo <batchId>` as a dry run, then add `--apply`. To undo only some canonicals, add `--canonical <full ids>`. Always undo the newest batch first.
   - Undo restores each target's "before" value through a guarded batch.
   - A target whose guarded values changed since the apply becomes a `conflict` and nothing is written for it. The guarded values are `status`, `duplicate_of`, `points`, `comments`, `tags`, `image_url`, `media_manifest`, `rank_score` and the `item_sources` list. Realistic causes are reader votes or comments on a newly live story, a later unmerge batch on the same rows, or a tag backfill. That is why the undo decision should come within about 30 minutes.
   - Undo leaves alone the rows later jobs wrote (`backfill-translate`, `backfill-en-summary`), so those rows stay in place.
   - `backfill-tags` batches undo the same way.
   - If you lose a batch id, list them with: `SELECT DISTINCT ts FROM admin_audit WHERE action LIKE 'unmerge.%' ORDER BY ts DESC`.
   - Batches already in production: 1792123567327 and 1792123457672 (the 10-16 dangling restore), 1792032398847, 1792006751052 (the 10-15 tag backfill), 1791997351916, and so on.
2. **Last resort: D1 Time Travel.** Record a bookmark right before the first apply:

   ```
   pnpm exec wrangler d1 time-travel info aidr --json
   ```

   Today's reference bookmark, read-only, was `00001dc5-00000127-0000513d-8ab1c9b6b43792303f8593c6921194c3`. Take a fresh one at apply time.
   - `wrangler d1 time-travel restore aidr --bookmark=<b>` overwrites the whole database in place and cancels in-flight queries. That throws away every 30-minute ingest, vote and subscriber write made since the bookmark.
   - The restore itself returns a bookmark, so it can be reverted.
   - Retention is 30 days on Workers Paid and 7 days on Free (Cloudflare D1 Time Travel docs).
   - Use it only if the guarded undo cannot recover.
3. Nothing in these repairs sends anything. The unmerge writes no `notifications`, digest, weekly or tldr rows. Stories younger than `UNMERGE_QUIET_SEC` (8 days) are skipped. Every pair here is from September or October.

## Recommended order

1. Capture a Time Travel bookmark.
2. #728/#733: `unmerge-728`, then spot-check.
3. #733: `unmerge-gate-split`, then spot-check.
4. Decide whether to undo (within about 30 minutes). **Only after that**, run #758 `backfill-tags`. The unmerge guard covers `items.tags`, so a backfill that tags a canonical an unmerge batch just wrote turns that canonical's unmerge undo into a `conflict`. If an unmerge then needs undoing, undo the backfill batch first.
5. #791/#793/#797: no apply until #793 is labelled. When labels exist, run the dangling apply with the merged decisions file. Then re-run `backfill-tags` (dry run) for any new untagged canonicals.
6. Optional, needs separate approval: the related `unmerge-749` and `unmerge-790` fixtures. Both must come before the final `backfill-tags` run, because they create untagged canonicals.

---

## #728: share cards from another story (cluster merge)

- **Today:** the foreign-media report (`scripts/unmerge-foreign-media.ts`) finds 40 published stories that lead with a picture or share card from a merged member sharing only 0–1 headline words. That is the same as 12-03.
  - Pairs by bucket: near-duplicate 3,408 (2,470 stories), 2+ shared words 1,296 (791 stories), 0–1 shared words 242 (172 stories).
  - 236 more stories lead with a member that shares 2+ words; most of these merges are correct.
  - `6cdf64e4` (Bloomberg shopping prices) still carries `c15032ca` "Anjney Midha Launches $4 B300 GPU Nodes" as a merged member. `d9ae5a9e` still carries `527c5f77`.
- **Apply:** this issue has no command of its own. It is repaired by the `unmerge-728` apply under #733.
- **Check after the apply:**
  - `curl -s 'https://aidr.today/6cdf64e4?lang=en' | grep -c 'og/anjney-midha'` should print 0. Grep the asset path, not the word: `c15032ca` becomes a live story of its own, so its title may legitimately show up in a related list.
  - Re-run `pnpm exec tsx --env-file=/home/duyet/project/aidr/.env.local scripts/unmerge-foreign-media.ts`. `6cdf64e4`, `d9ae5a9e`, `270d2009` and `6b6ee068` should leave `leadingCanonicals`. `e64024cc` should leave it after the gate-split apply.
- **Human judgement:** the other roughly 34 leading stories are a hand-check list, not a verdict, because the 0–1 bucket includes correct cross-language merges such as `dec620cb`. Do not add a media-side filter (see the 10-14 and 11-09 comments).

## #733: wrong LLM cluster merges (Laguna era)

### A. `unmerge-728` fixture (the deferred apply from 10-16)

- **Dry run today:** `{"noop:already-unmerged":68,"restore":8,"regroup":4,"skip:merged-elsewhere":11,"skip:needs-decision":1}`. This matches 12-03.
- **What changes:**
  - 8 hidden stories become `published`: `7abdc111`, `7b902477`, `a7013ecd`, `c15032ca`, `4fef3932`, `caed2b7e`, `d9e4f0bc`, `527c5f77`.
  - 4 twins regroup under them: `7d22e78c`, `4ed4af7b`, `5afe04bf`, `806e880d`.
  - 7 canonicals change: `media_manifest` 7, `tags` 5, `rank_score` 4, `image_url` 2.
  - 14 foreign assets are removed and 10 source rows move. There are 6 lossy notes and 0 VI translations. `untaggedCanonicals: []`.
- **Commands:**

  ```
  $A unmerge scripts/fixtures/unmerge-728/pairs.json            # dry run, expect the counts above
  $A unmerge scripts/fixtures/unmerge-728/pairs.json --apply    # rerun if it reports remaining or stale
  ```
- **Reversibility:** `$A unmerge --undo <batchId> [--apply]`.
- **Cost:** no model calls.
- **Risks:**
  - A restored story could turn out to be live elsewhere. The planner's twin check is title and identity only (#797 measured about 15% misses for title rules on the dangling set).
  - Spot-check the 8 titles against aidr.today within ±4 days before deciding to keep the batch.
- **Human judgement:** `83406123` ← `5a000d84` stays held. It is the borderline HomeView / Apple TV case, with candidates `d705decd` and `1f073325`. The apply leaves it untouched. `af4c8dc5` (labelled unclear) is not in the file. The 5 rejected restores from 10-14 are still an owner call.

### B. `unmerge-gate-split` fixture (#964)

- **Dry run today:** `{"restore":4,"regroup":1}`. Every quiet-window hold has aged out.
- **What changes:**
  - 4 stories publish: `b4489111` (from `b0ae928a`), `d6956205` (from `d291fb6e`), `0ac8df09` with twin `522b66da` (from `e64024cc`), and `c07a9af3` (from `d05f7892`).
  - 4 canonicals change. 4 foreign assets are removed.
  - 16 source rows are ambiguous: they stay on the canonical.
  - `untaggedCanonicals: []`.
- **Commands:**

  ```
  $A unmerge scripts/fixtures/unmerge-gate-split/pairs.json
  $A unmerge scripts/fixtures/unmerge-gate-split/pairs.json --apply
  ```
- **Reversibility, cost, risks:** the same as A.

## #758: canonicals left with no tags

- **Dry run today:** `backfill-tags` gives `{"tag":13,"noMatch":350,"recent":9}`. That is 372 published stories with `tags = '[]'`.
- **The 13 it would tag are general untagged stories, not the canonicals this issue lists.** For example `06c25aaf` HSBC, `a766a81a` Yandex bots, `1792b62d` ASML. They belong to #770/#774, the same tool.
- **The issue's own list:**
  - Of the 10 canonicals the issue names, 4 have tags now: `1ecc827b`, `4e724b01`, `5491381d` and `ae84984c`.
  - 6 are `noMatch`: `28cb7568`, `5c95d17b`, `99a754ae`, `99fd7a04`, `eab13fd1` and `f4028e12`.
  - Five more untagged published canonicals appear in `unmerge.canonical` audit rows: `fc2695bb`, `e75ae790`, `20557fb9`, `894be90f` and `84b236f2`. Most of them are vnexpress. They are likely the "5 left from the #733 batches", and all 5 are `noMatch`.
  - **The tool will tag none of these 11.**
- **Commands:** run these after the unmerge applies are accepted.

  ```
  $A backfill-tags            # dry run
  $A backfill-tags --apply    # rerun on remaining or stale
  ```
- **What changes:** only `items.tags` on the `tag` list. Stories younger than 72h (`recent`) wait for a rerun.
- **Reversibility:** `$A unmerge --undo <batchId>`.
- **Cost:** no model calls.
- **Risk:** the fallback tags come from each story's own title and source, the same code ingest uses.
- **Human judgement:** the 11 `noMatch` unmerge canonicals need tags chosen by hand, or a new tagging path. The issue's "re-run the LLM tag step" would be a code change, not this tool. Re-run the dry run after any 749 or 790 apply: `a4fc34b7` (749) and `11e95e72`, `5a91e99e`, `8f7327ee`, `c8680b9d` (790) would become untagged.

## #791: 386 merged rows point at no item

- **Today:** `SELECT count(*) … duplicate_of names no item` gives **386**. That is unchanged since 10-21, and no new dangling rows have appeared.
  - The 10-16 apply (batches 1792123457672 and 1792123567327) already restored the other 253 of the original 639.
  - All 386 are the needs-decision holds of #793.
- **Apply:** none today (see #797). This issue closes when #793 is labelled and applied.
- **Still open from the issue:** a health check for dangling merged rows. It should ship together with the final apply. If it shipped now, it would alert on the 386 known holds.

## #797: model check before the dangling restore

- **Today:** the verdicts are stored and current, and there is no `needs-model-check` bucket. The decisions file from 10-16 is **not in the repo**.
  - Its canonical copy is the `<details>` block of the #797 comment of 2026-10-16 04:03 (also cited as comment 6207802708, 20 entries).
  - I extracted it to `/tmp/claude-1000/s/304450657518/scratchpad/decisions-1016b.json`, but scratch can be wiped, so re-extract it from the issue before use:

    ````
    gh issue view 797 -R duyet/aidr --json comments --jq '.comments[].body' \
      | awk '/<summary>decisions-1016b.json/{f=1} f&&/^```json/{p=1;next} p&&/^```/{exit} p' > decisions-1016b.json
    jq '.decisions|length' decisions-1016b.json   # expect 20
    ````

- **With the file:** `{"skip:needs-decision":386}`, **0 writes**. The 3 restores and 3 regroups the no-file run shows are exactly the held unsure stories `7c83ee87`, `5232a423` and `75e8133a` with their twins. Their holds are intentional `sameAs` + `distinctFrom` disagreements.
- **Never** run `--dangling --apply` without this file. Never "fix" a hold by deleting one of its two entries.
- **Command (only after #793 labels are added to the file):**

  ```
  $A unmerge --dangling decisions.json            # dry run, check restore/repoint counts
  $A unmerge --dangling decisions.json --apply    # one batch per story; rerun on remaining/stale or twin-busy
  ```
- **Reversibility:** `unmerge --undo <batchId>`, newest first.
- **Cost:** 0 model calls while `CHECK_VERSION` is unchanged.

## #793: label the held stories

- **Today:** 203 stories (386 rows) need a decision.
  - 200 stories are held by the planner. Each one lists candidate live stories under `plan.canonicals[].pairs[].outcome.candidates` in the `--dangling` dry-run JSON.
  - The other 3 are the intentional unsure holds `7c83ee87`, `5232a423` and `75e8133a` (6 rows in the decisions file). The owner still has to make a final call on them.
- Every `mergedId`, `sameAs` and `distinctFrom` value must be a full 64-hex id. The planner refuses an id that names no item, so an 8-character prefix fails.
- **This is human work.**
  - Each story needs `{ mergedId, sameAs: <live id> }`, which re-points it, or `{ mergedId, distinctFrom: [<ids>] }`, which publishes it unless another live row matches.
  - The near-duplicate rule cannot tell a re-report from a different story. For example, the Trump trio `1f2684ec`/`a8d8ded2`/`45b51149` against `eae0d654` is a different story.
- **Ready-made suggestions from the #797 hand check:** `372b7a96`→`2f214a85`, `56c24a71`→`82f70974`, `429a8ead`→`a9dbffb0`, `98639453`→`3d7b9aab`, and `2c5cb2d5` (held together with `75e8133a`). These are `sameAs` candidates to confirm, not to apply blindly.
- **After labelling:** append the labels to `decisions-1016b.json`, then run the #797 commands. Expect up to 203 stories to publish or re-point, so spot-check, decide on undo within about 30 minutes, then run the second `--apply`.

---

## Related fixtures, not in the approved list (held)

### `unmerge-749` (title-pass wrong merges, the 3 quiet-window pairs left from 10-14)

- **Dry run:** `{"noop:already-unmerged":19,"skip:merged-elsewhere":4,"restore":2,"skip:needs-decision":1}`.
- It would publish `c4c77d3b` VideoJev (from `a4fc34b7`, which is then left untagged) and `44dc4551` "Show HN: AI agent on a Nokia 110" (from `b856de05`).
- `994d69bf` stays held (candidate `e5bbd114`).
- The fixture marks every pair `distinct: true`. Since #796 the live-row check still runs.

### `unmerge-790` (#792, 113 hand-labelled pairs, never applied)

- **Dry run:** `{"restore":69,"skip:needs-decision":27,"regroup":15,"skip:demoted-canonical":2}`. That is 67 published and 2 rejected (`55668e9d`, `a2f038dd`), 40 canonicals changed, 42 ambiguous source rows, 62 lossy notes, and 4 new untagged canonicals.
- **Do not apply as is.** It republishes `eed67d86` (the-decoder, "Anthropic wants you to know Claude leads a quarter of its research…"), and that story is already live as `4228cb91` (marketbrief, "Claude Leads 26% of Anthropic AI R&D Tasks…"). The #797 hand check flagged it on 10-16.
- Tested fix: in a copy of the fixture, replace `distinct: true` on the `eed67d86` pair with `"sameAs": "4228cb91605c446862d662bbda63d97690b0119a66fd57caf85ebd7515bd21d0"`. The dry run then gives `restore 68, repoint 1` and 66 published (scratch copy `/tmp/claude-1000/s/304450657518/scratchpad/unmerge-790-eed-sameas.json`).
- The other 66 published restores have had no duplicate pass. Hand-read them as #797 did before applying.
- The 27 needs-decision pairs need labels.
- **Same story, not in any fixture:** `2cc5fd8c`/`83022ad6` (under `8506f0dc`) are copies of the live `55cc9777`, and `de0921bb`/`b666cc22` (under `0765deb1`) are copies of the live `3d7b9aab`. They need new pairs with `sameAs`. Leaving them alone is harmless: they are hidden, not duplicated.

## Raw dry-run output (scratch, not durable)

`/tmp/claude-1000/s/304450657518/scratchpad/dry-{728,749,790,790b,gate,dang0,dangB,tags}.json` and `foreign-media.json`.

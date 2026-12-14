# Content tags: one typed tag set for ranking, trends, filters and taste

Status (2026-12-14, feat/content-tags): BUILT, not deployed. Migration 0106, the vocabulary, deterministic tagging, the scorer fields, `item_tags` writes in ingest and rescore, the rank weight, trend velocity, `GET /api/tags`, the replay levers and the backfill script are on the branch. Remote backfill apply and deploy are owner steps.

Owner's words: "add more tags for content in the pipelines for better ranking, trending detection, filters, personalization, ..."

Goal: every story the ingest publishes carries one structured, typed tag set. Ranking, trend detection, the reader filters (web, iOS, extension) and personalization all read that one set.

The smallest change that meets it: one closed vocabulary per facet with aliases, one pure function that derives a story's tags, one table (`item_tags`) written wherever `items.tags` is written, three more answers in the scoring call already made, and readers built on the table.

## 1. Phase 1: what tags look like today (production D1, read only, 2026-12-14)

Window: published stories with `fetched_at` in the last 14 days, 1915 stories.

| Tags on a story | Stories | Share |
| --------------- | ------- | ----- |
| 0               | 57      | 3.0%  |
| 1               | 681     | 35.6% |
| 2               | 702     | 36.7% |
| 3+              | 475     | 24.8% |

- Distinct tags: 406. Long tail: 268 used once, 42 twice, 362 used at most 5 times. Sample of the once-used: `h3c sk-telecom kakao kt advertising arxiv vision-language self-replication ios self-driving expansion smartphone ascend skyvault stargate brain-computer-interface white-house thinking-machines-lab ai-stocks hawley aoc morgan-stanley`.
- Top 50: llm 417, regulation 402, agent 323, nvidia 300, safety 272, funding 228, anthropic 196, open-source 181, openai 180, devtools 146, google 126, inference 112, chips 82, amazon 56, coding 53, infra 50, reasoning 49, meta 46, microsoft 36, framework 34, data-center 32, data-engineering 26, benchmark 25, deepseek 20, claude 19, multimodal 18, security 17, china 16, xai 13, export-controls 12, fine-tuning 12, multi-agent 12, gemini 11, gpt 11, research 9, robotics 8, enterprise 8, tesla 7, jensen-huang 7, samsung 6, industry 6, memory 6, huggingface 6, privacy 6, cryptography 5, apple 5, encryption 5, bedrock 5, coreweave 5, hardware 5.
- Near duplicates in `items.tags`: export-controls 12 / export-control 2, bytedance 2 / byte-dance 1, foundation-models / foundation-model, payment / payments, wearables / wearable. Case duplicates ("OpenAI" against "openai") cannot happen: `normalizeTag` lowercases before storing. The `topics` table holds 3050 names, 335 of them mapped to another canonical (gpu→chips 447, agentic→agent 112, ai→llm 110, ai-safety→safety 86, chatgpt→gpt 60, aws→amazon 35, autonomous-vehicles→waymo 9, which is wrong for a headline).
- Mixed kinds in one list: entities (nvidia), themes (llm), story kinds (funding, regulation, benchmark) and regions (china) share one free list, so no reader can ask "which companies" or "which kind of story".
- Share of stories per reader topic (`interests.json` rule; the first 12 are the original set, * marks the 5 added in December): papers 340 (17.8%), models 177 (9.2%), agents 246 (12.8%), products 103 (5.4%), openSource 131 (6.8%), chips 194 (10.1%), business 413 (21.6%), policy 366 (19.1%), engineering 390 (20.4%), finance 97 (5.1%), news 8 (0.4%), marketing 13 (0.7%), safety* 294 (15.4%), security* 80 (4.2%), geopolitics* 151 (7.9%), energy* 81 (4.2%), science* 36 (1.9%). Every story matches at least one topic; 1.63 on average.
- Who scores: in the last 3 days Jev (`typesafe/jev`) answered 1780 score calls, the chat rubric (deepseek-v4-flash first) 138 plus a handful on the backups.

## 2. Data shape

```ts
// src/lib/tag-facets.ts
type Facet = "entity" | "kind" | "modality" | "topic" | "audience" | "region";
type TagSource = "registry" | "rule" | "scorer";
interface FacetTag {
  facet: Facet;
  value: string;
  source: TagSource;
  confidence: number;
}
```

```sql
-- migrations/0106_item_tags.sql
item_tags(item_id, facet, value, source, confidence, day)  -- PK (item_id, facet, value), WITHOUT ROWID
idx_item_tags_facet_day (facet, value, day); idx_item_tags_day (day, facet)
```

`day` is the story's ingest day (UTC), so a facet count or a trend window is one index range. A CHECK keeps `facet` and `source` closed.

### Vocabulary (closed, with aliases)

| Facet    | Values | Notes                                                                                                                                                                                                                                                                                                                |
| -------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| entity   | 97     | 33 labs, 27 companies, 16 model families, 10 products, 11 people. Ids are the slugs `items.tags` already uses, so taste keys such as `g:nvidia` keep their meaning. Every lab in the model-release registry (`LAB_SLUGS`, 24) maps to a lab entity (`LAB_ENTITY`, test-enforced). A model or product adds its owner. |
| kind     | 10     | release, research, funding, policy, benchmark, open-source, tutorial, opinion, incident, people                                                                                                                                                                                                                      |
| modality | 7      | text, image, video, audio, code, agents, robotics                                                                                                                                                                                                                                                                    |
| topic    | 17     | the `interests.json` ids, same rule as the reader filter                                                                                                                                                                                                                                                             |
| audience | 3      | builder, researcher, business                                                                                                                                                                                                                                                                                        |
| region   | 12     | us, china, eu, uk, japan, korea, india, taiwan, vietnam, middle-east, russia, canada                                                                                                                                                                                                                                 |

74 aliases fold spellings onto these values (`Google DeepMind`→google, `byte-dance`→bytedance, `how-to`→tutorial, `speech`→audio). `normalizeFacetValue` returns null for anything else, so free text never reaches `item_tags`. Every kind, modality, audience and region value has an English and a Vietnamese label, written separately; entity names are the same in both.

## 3. Where each facet comes from (cheapest first)

1. Registry (no model): `ENTITY_PATTERNS` match the headline, case-sensitive where the name is also a word (Intel, Cohere, Apple, Arm, Cursor, Runway). Stored scorer labels that resolve to an entity are kept as `source: scorer`.
2. Rules (no model): kind from the headline first (incident, people, funding, benchmark, tutorial, opinion, open-source), then the source (arXiv and HF papers → research, release feeds → release), then the category (Funding → funding, Regulation → policy, Research → research, Open Source → open-source), then launch verbs → release. Modality from headline words and model entities (Sora, Veo → video). Audience from category and kind. Region from headline place names, English and Vietnamese. Topic from `matchesInterest`.
3. The scoring call already made: Jev gets three more choice questions in the same request (`content_kind` with the 10 kinds, `modality` with none + 7, `audience` with none + 3, each within TypeSafe's 10-option limit); the chat rubric returns `kind`, `modality` and `audience` in the same JSON. No new call, no paid call per story. A Jev answer is kept at its probability when it is 0.5 or above; a chat answer is stored at 0.6. A scorer kind is used only when no rule names one.

Precision, read by hand on random samples of the last 14 days:

- entity (registry): 35 of 35 right;
- modality: 24 of 25 (the miss, "Code-Switched", is now excluded);
- region: 20 of 20;
- kind from rules: 35 of 45 on the first rules, 34 of 40 after dropping the Releases-category fallback, "announces" and bare "evals" (85%). The misses are mostly the Open Source category on a tutorial or a tool, and "releases" used as a noun.

## 4. Coverage on the last 14 days (1915 published stories)

| Facet    | Before (today's `items.tags`)  | After, rules and registries only (measured)        |
| -------- | ------------------------------ | -------------------------------------------------- |
| entity   | 988 (51.6%), as free labels    | 1148 (59.9%), 971 (50.7%) from the headline itself |
| kind     | none (category was the proxy)  | 1085 (56.7%)                                       |
| modality | none                           | 407 (21.3%)                                        |
| audience | none                           | 1153 (60.2%)                                       |
| region   | none (a few labels like china) | 321 (16.8%)                                        |
| topic    | computed on the client only    | 1915 (100%)                                        |

The scorer fills kind, modality and audience on new stories only; old rows have no scorer answers. Its share is not measured yet (projected, not reported as a number): it runs from the first ingest after deploy, and `scripts/kind-eval.ts` is the place to measure the Jev kind against the #917 gold set before ranking ever reads a scorer kind. 30-day dry run of the backfill: 3632 stories, entity 60.7%, kind 55.1%, modality 21.7%, audience 62.9%, region 15.7%.

## 5. Consumers

### Ranking (shipped, bounded)

`FACET_KIND_WEIGHTS` in `worker/ranking.ts`: opinion 0.9, tutorial 0.95, benchmark 1.05; every other kind 1. Only kinds the category cannot see get a weight, so nothing double-counts `STORY_KIND_WEIGHTS` (Funding already 0.85, Research 1.1, Models 1.2). The rank query reads only `source = 'rule'` kinds (`RANK_KIND_COLUMN`), because #919 measured a Jev kind below the 85% precision bar.

Replay (`scripts/rank-replay.ts`, 14 days to 2026-12-14 09:00 UTC, 2083 stories, 337 hourly steps; production now equals `base+K4+T3` on 136,288 item-hours):

| Formula                     | tldr@8 | dup/30 | medAge | brk% | top10~base | 1vote_max | 5v->top5 |
| --------------------------- | ------ | ------ | ------ | ---- | ---------- | --------- | -------- |
| base+K4 (before)            | 0.530  | 0.62   | 8.1    | 87   | 0.871      | 20        | 0.95     |
| +T3 kind (shipped)          | 0.530  | 0.62   | 8.1    | 86   | 0.869      | 21        | 0.95     |
| +T1 kind with incident 1.1  | 0.532  | 0.60   | 8.1    | 85   | 0.867      | 18        | 0.95     |
| +T2 entity heat (max ×1.08) | 0.529  | 0.65   | 8.1    | 87   | 0.865      | 23        | 0.93     |
| +T1+T2                      | 0.530  | 0.64   | 8.1    | 87   | 0.862      | 23        | 0.94     |

Top-10 positions changed at the noon edition hour (05:00 UTC), per day (`--moves base+K4:base+K4+T3`): 0 on all 14 days. With T1 (incident 1.1): 0 on 12 days, 4 on 2026-12-05 and 3 on 2026-12-13, mean 0.5 a day. Examples (T1):

```
2026-12-05 top-10 positions changed: 4
  #10->#7 [incident|anthropic,claude] Anthropic's Claude Still Falls for Old Jailbreak Exploits
  #7->#8 [research|openai] OpenAI Discloses P=BQP to Intelligence Community
2026-12-13 top-10 positions changed: 3
  #9->#7 [incident|microsoft] AI Agent Breached 81 US Government Servers, Gaining Full Control of 31
  #7->#8 [-|nvidia] Logs Confirm Barred Nvidia Blackwell GPUs Inside China With 27,000 to 
```

Decisions: T3 ships, a small bounded weight that moves nothing on rule kinds alone and will move opinion and how-to pieces once more rule kinds land. T1 is not shipped: incident 1.1 costs 2 points of breaking-news reach (87 to 85%). Entity heat (T2) is not shipped in ranking: it raises duplicate slots (0.62 to 0.65) and lowers five-vote reach (0.95 to 0.93), because a hot entity is usually one event covered many times. Heat goes to trends instead. The gold-set columns (rise/fall) read 0 because the gold set covers 2026-10, outside this window; `--end 2026-10-16` replays it.

### Trends (shipped)

`tagVelocity` in `src/lib/trends.ts`: per entity and kind value, stories in the last 24 hours against the daily mean of the 7 days before, both plus one; at least 3 stories today and above the daily mean. Read through `/api/tags`. Today (backfill dry run applied to a local copy, data to the last ingest, 2026-12-14 09:06 UTC):

| Facet  | Value        | Last 24h | Prior 7d | Velocity |
| ------ | ------------ | -------- | -------- | -------- |
| kind   | research     | 27       | 140      | 1.33     |
| entity | donald-trump | 3        | 14       | 1.33     |

Every other value with 3+ stories today sits at or below its 7-day mean (anthropic 14 against 110, openai 9 against 113, nvidia 7 against 106). The homepage chips (`learned_keywords`, headline extraction) and the system Trends tab (`topic_daily`) are unchanged in this lane.

### Filters: `GET /api/tags` (shipped)

`GET /api/tags[?days=7][&lang=en|vi]`, public, `max-age=300, s-maxage=600`, ETag. `days` is clamped to 1..30.

```json
{
  "lang": "en",
  "days": 7,
  "from": "2026-12-07",
  "facets": {
    "entity": [{ "value": "anthropic", "label": "Anthropic", "count": 117 }],
    "kind": [{ "value": "research", "label": "Research paper", "count": 160 }],
    "modality": [],
    "topic": [],
    "audience": [],
    "region": []
  },
  "trending": [
    {
      "facet": "kind",
      "value": "research",
      "label": "Research paper",
      "last24h": 27,
      "prior7d": 140,
      "velocity": 1.33
    }
  ]
}
```

Counts are published stories (merged rows are not counted twice). Labels are in `lang` only; Vietnamese never falls back to English.

## 6. Storage, writers and readers

Writers of `item_tags` (all through `deriveFacets` → `itemTagStatements`, which deletes rows the story lost and upserts the rest with a `WHERE` that skips unchanged rows, so a rerun changes 0 rows):

- ingest `write-d1` (`worker/ingest/write.ts`), for every new row, in the same batch as the item;
- rescore (`worker/rescore.ts`: `backfill-score` and admin reprocess);
- `scripts/content-tags-backfill.ts` (dry run by default).

Writers of `items.tags` that do not yet write `item_tags` (drift risks, next lane):

- `existingCanonicalStatements` in `worker/ingest/write.ts` (a merge adds the absorbed story's labels to an existing canonical);
- the admin item edit (`worker/admin/handlers/items.ts`);
- the tag backfill apply and unmerge apply (`worker/tag-backfill.ts`, `worker/unmerge/`).
  A rerun of the backfill script repairs all of them; it is idempotent.

Readers of `items.tags` (about 70 files; full list from `git grep -n "tags" apps/web/src apps/web/worker`): the feed and `?tag=` filter (`feed-queries.ts`, `routes/index.tsx`), card topic and highlight (`StoryRow`, `KeywordText`, `keyword-highlight.ts`), RSS categories, trending chips and topic learning, related stories (`worker/related`), push topics (`worker/push/consume.ts`), `interests.ts` and `taste.ts`, the story page and markdown, unmerge. `items.tags` stays the derived compatibility label list; no reader moved in this lane because none is small and each changes a reader-facing surface. Order to move them: `interests.ts` / `taste.ts` (personalization lane), then `?tag=` filters (filters lane), then related stories, then trending chips. When the last reader moves, a migration drops `items.tags` and `topics` canonical mapping keeps only theme labels.

Ranking reads `item_tags` through `RANK_KIND_COLUMN` in `RANK_SIGNAL_COLUMNS` and `RANK_SIGNAL_COLUMNS_ONE`, so every rank path (rerank, votes, weekly, paper of the day, admin) sees the same kind. A story with no row ranks with weight 1, as before; the backfill fills the last 30 days.

## 7. Follow-up lanes

### iOS filters (next lane)

Contract: `GET /api/tags?days=7&lang=vi|en` for the facet sheet (values, labels, counts) and the "Rising" row (`trending`). Stories need their facets in the feed: add `facets: { entity: string[], kind: string|null, modality: string[], audience: string[], region: string[] }` to each item of `/api/feed` and `/api/public` (read from `item_tags` in one `json_group_array` subquery), then filter on the device. Tests: `InterestTableTests` style, one shared fixture with the web.

### Personalization (taste)

`src/lib/taste.ts` keys today: `t:` topic, `g:` tag, `s:` source. Add facet keys `e:<entity>`, `k:<kind>`, `m:<modality>` with shares e 0.5, k 0.3, m 0.3, read from the feed item's `facets`. Keep `g:` for theme labels until `items.tags` retires; an entity id equals its old tag slug, so a stored `g:nvidia` weight carries over to `e:nvidia` once on load. The interview deck walks topics today; it can also walk kinds so one Like on a how-to teaches `k:tutorial`. No server change and nothing leaves the device.

### Extension

Same contract as iOS; the new-tab feed reads `facets` from `/api/public`.

### Measure the scorer kind

Run `scripts/kind-eval.ts` with a variant that sends the production `content_kind` question against the #917 gold set (free model, capped). If release, research, opinion and tutorial reach 85% precision, let `RANK_KIND_COLUMN` read scorer kinds at confidence ≥ 0.8 and replay again.

## 8. Owner steps

1. Deploy (migrations first, as always). 0106 is additive; rollback in `docs/decisions/migration-rollback.md`.
2. From `apps/web`: `pnpm exec tsx scripts/content-tags-backfill.ts --days 30` (dry run), read the coverage it prints, then run it again with `--apply` to write the 30 days to remote D1. A second apply changes 0 rows.

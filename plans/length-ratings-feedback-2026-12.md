# Reader length, summary versions, ratings, and one report flow

Status (2026-12-14, chore/plans-sweep): PARTIAL. Server P1-P5 shipped (repairs from reports and the issue-loop intake are on this branch, sweep); web, extension and the iOS kit are done except the analytics events and the MediaReporter swap; I2 waits on feat/ios-phase0; the judge and the flag are owner-only. `SUMMARY_LENGTHS_ENABLED` is off.

Item status (2026-12-14):

- DONE: P1 shared length rule: 244fc75a, `src/lib/summary-length.ts`, fixtures.
- DONE: P2 summary-lengths step: e089bd69, migration 0093, `worker/summary-lengths/`, ALGORITHM 9c, EN+VI `algorithm.ts` entry; flag off (`wrangler.toml:422`).
- DONE: P3 API sends versions: `routes/api/feed.ts`, `story.$id.ts`, contract tests.
- DONE: P4 reader reports table and route: c3ed5317, migration 0094, `worker/reader-reports.ts`, admin `reports` route.
- DONE: P5 repairs from reports: b568f284 (sweep), with an EN and VI `algorithm.ts` entry.
- OWNER-ONLY: P6 offline judge (`scripts/summary-eval.ts`): needs `NEWS_ADMIN_TOKEN` against production; not built.
- DONE: P7 issue-loop intake of reader reports: 53d38733 (sweep).
- DONE: W1 web length pref: beb50293 (sweep).
- DONE: W2 report sheet, Useful? pair and rating events: c58889c9 (sweep), without the free-text field, which waits on owner decision 4.
- DONE: E1 extension length setting and Report link: 2d73d631 (sweep).
- PARTIAL: I1 iOS kit: 201fac8a (sweep) adds the types, the pick and the v2 report body; the analytics events and the `MediaReporter` swap wait on feat/ios-phase0 (`StoryDetail.swift` and `StoryScreen.swift` are in its diff).
- OPEN: I2 iOS app: blocked: overlaps unmerged feat/ios-phase0 (keep/discard is an owner call, see branch-triage). Needs I1.
- OWNER-ONLY: Turn on `SUMMARY_LENGTHS_ENABLED`: after 2 days of rows and a P6 pass; needs a `/changelog` entry and the aidr-release flow.
- OWNER-ONLY: Owner decisions 4-9: approve the reader-report free-text field and its privacy text (decision 4), then `NEWS_ADMIN_TOKEN` as a GitHub secret, hide threshold, dropping old report tables, default length.

Written as: design, 2026-12-12. No app code in this change. Checked against master `edb9020c`, `origin/feat/ios-fb-modes` and `origin/feat/ios-prefs-sync`.

Owner's words: "user can also customize how short of the content, very short and medium ... generate multiple version of that for user to pick. make sure we rating and self adjust the content. adding flow to handle user report and feedback as well."

The smallest change that meets it: one new pipeline step writes two more versions of each published story's summary (very short and medium) in each language, stored beside today's card summary. A reader picks a length once, on the device. Bad versions are caught by deterministic gates at write time, by reader reports in production, and by a weekly offline judge. Reports from the web and the iPhone go to one table, one admin view and one issue-loop source.

## 1. Decisions in short

| #   | Decision                                                                                                                                                                                            | Why                                                                                                                                                                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Three lengths: `very_short` (new), `short` (today's card summary, the default) and `medium` (new). The reader sees "Very short", "Short", "Medium" ("Rất ngắn", "Ngắn", "Vừa").                     | 88% of live English summaries are one sentence with a median of 130 characters (section 2.1). Today's text is already short. "Medium" has to be new text, or the choice changes nothing.            |
| 2   | A new step, `summary-lengths`, runs after `backfill-en-summary` and before `tldr`. One English call and one Vietnamese call for each batch of 4 published stories write both new lengths.           | The English versions exist before the Vietnamese call, so the 125% ratio and the number check can run in Vietnamese. Old stories and report repairs use the same path. One owner for the new state. |
| 3   | A new table, `story_summaries` (migration 0093, the next free number), holds one row for each story, language and generated length. `short` stays in `items.summary_en` and `translations.summary`. | The same shape as `story_explain` (0092). No rewrite of the 5,000 stored summaries.                                                                                                                 |
| 4   | The choice lives on the device: `Prefs.summaryLength` (web `news_prefs`), `ReaderPrefs.summaryLength` (iPhone `aidr.prefs`), `settings.summaryLength` (extension). The server never knows it.       | Same rule as topics in `plans/timeline-modes-2026-12.md` section 5.4. The home page HTML is cached for every reader, so the client has to choose.                                                   |
| 5   | A missing version falls back to `short` in the same language, and never to the other language.                                                                                                      | AGENTS.md rule on language columns.                                                                                                                                                                 |
| 6   | Very short rides the feed. Medium rides only the story endpoint.                                                                                                                                    | Medium in both languages would add about 250 KB to a 509 KB feed (section 4.6).                                                                                                                     |
| 7   | Reader signals are for triage. They never change ranking or which prompt runs. Automatic actions only regenerate once or hide a version.                                                            | Signals are too sparse to rank by. The only edition vote on record is one vote on 2026-10-20 (audit `mailFeedback`).                                                                                |
| 8   | Prompts, limits, the default length and the judge stay human-approved. A prompt change carries its EN and VI `algorithm.ts` entry.                                                                  | CLAUDE.md and the issue loop's triage rule (`.agents/skills/aidr-issue-loop/SKILL.md`, step 2).                                                                                                     |
| 9   | One table, `reader_reports` (migration 0094), takes picture, video, Explain, summary, translation, link and general feedback reports from the iPhone, the web and, through the web, the extension.  | It replaces two narrow tables and gives one admin view and one issue-loop source.                                                                                                                   |

## 2. What exists

### 2.1 Measured on 2026-12-12

| Number                                 | Value                                                                                                                            | How                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Published stories a day                | 101 (12-10), 133 (12-11)                                                                                                         | Live `/api/feed`, items per day                                                      |
| Runs read by the audit                 | 30 runs over 13.5 hours, not 48. The runs endpoint stops at 30.                                                                  | `pnpm --filter @aidr/web agent audit --runs 48`                                      |
| Stories published in those runs        | 53, about 94 a day                                                                                                               | Same audit, `published` per run                                                      |
| Tokens in those runs                   | 503K, about 0.9M a day                                                                                                           | Same audit, `tokens` per run                                                         |
| Tokens a day, all tasks                | 1.97M (12-08), 2.07M (12-10), 1.60M (12-11)                                                                                      | `GET https://aidr.today/api/system/llm`, `llmCallsPerDay`                            |
| Summarize (`backfill-en-summary`)      | 98 to 156 calls a day, 72K to 101K tokens, 14% to 59% of calls failed                                                            | Same                                                                                 |
| Translate                              | 205 to 405 calls a day, 0.66M to 0.95M tokens, 27% to 55% failed. Gemma failed 229 of 274 calls on 12-08, mostly `rate_limited`. | Same, `llmTokensByModel`, and the audit's latest attempts                            |
| English summaries with one sentence    | 266 of 303 (88%)                                                                                                                 | Live feed, a sentence split on `.!?`                                                 |
| English summary length                 | median 130 characters, p90 193                                                                                                   | Same                                                                                 |
| Vietnamese summaries with one sentence | 255 of 312 (82%). Median 138, p90 207.                                                                                           | Same                                                                                 |
| Live feed size                         | 509,028 bytes, cap 1,000,000                                                                                                     | `curl /api/feed`, `FEED_RESPONSE_MAX_BYTES` at `apps/web/src/lib/feed-queries.ts:25` |

The gap between 0.9M a day in runs and 2.0M a day in `llm_calls` is not explained here. A guess: failed attempts (about 45% of translate calls) and calls outside the run chain (suggestion review, paper, weekly, captions) count in `llm_calls` and not in a run's `tokens`. The cost estimates in 4.5 start from the per-task rows, which include failures.

### 2.2 Code

| Area                            | State                                                                                                                                                                                   | Evidence                                                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Card summary limits             | English 200 characters, Vietnamese 230, two sentences, targets 150 to 180 and 170 to 210, Vietnamese at most 125% of English                                                            | `apps/web/worker/summary-budget.ts:17-28`, `:104-111`                                                             |
| English summary                 | Written by `backfill-en-summary` from the stripped and clipped source. Batches of 4, at most 24 a run. Numbers must appear in the source. A rejected item is retried with a `fix` list. | `apps/web/worker/en-summary.ts:29-30`, `:115-139` (`enSummaryIssues`), `:150-178` (`enSummaryPrompt`, `fix`)      |
| English summary storage         | `items.summary_en`, current only while `summary_en_revision = source_revision`                                                                                                          | `apps/web/migrations/0055_items_summary_en.sql:9-10`, `en-summary.ts:37-40` (`enSummarySql`)                      |
| Vietnamese summary              | Written by `translate` and `backfill-translate` from the source, clipped at 2,000 characters                                                                                            | `apps/web/worker/llm/translate.ts:123`, `:136-145`, `:194`                                                        |
| Step order                      | translate, then backfill-translate, then backfill-en-summary, then tldr                                                                                                                 | `apps/web/worker/workflow.ts:269`, `:331`, `:349`, `:390`                                                         |
| Vietnamese draft check          | keep-English terms, calques, magnitudes, versions, length, English echo                                                                                                                 | `apps/web/worker/translation-draft-check.ts`, ALGORITHM.md section 6                                              |
| Re-translate once               | `translation_rechecks`, one row for each item, at most one re-translation                                                                                                               | `apps/web/migrations/0075_translation_rechecks.sql:1-7`                                                           |
| Pattern to copy                 | `story_explain`: one row for each story and language, `input_hash`, `attempts`, `reject_reason`, retry after 6 hours up to 3 tries, served only while a flag is on                      | `apps/web/migrations/0092_explain_related.sql:10-20`, ALGORITHM.md section 10f                                    |
| Feed summary columns            | `summary` and `summary_vi`. A collapsed row sends NULLs and loads detail later.                                                                                                         | `apps/web/src/lib/feed-queries.ts:72-79`                                                                          |
| Web list row                    | The summary is clamped to two lines                                                                                                                                                     | `apps/web/src/components/StoryRow.tsx:379`                                                                        |
| Web prefs                       | `Prefs` in `localStorage` key `news_prefs`. `density: "medium"` is line spacing, so a length pref must not be called density or medium.                                                 | `apps/web/src/lib/prefs.ts:17-35`, `:92`, `:139-142`, `:169`                                                      |
| iPhone prefs                    | `ReaderPrefs` in `aidr.prefs`. fb-modes adds `timeline` and topics to the same struct.                                                                                                  | `apps/ios/AIDRKit/Sources/AIDRKit/ReaderPrefs.swift:59`, `:117`                                                   |
| iPhone summary                  | `Item.summary` and `Item.summaryVi`. `StoryDetail.summary` is the one place that picks the text.                                                                                        | `apps/ios/AIDRKit/Sources/AIDRKit/Models.swift:185-186`, `StoryDetail.swift:140-145`                              |
| Extension summary               | `summaryRows` is the one place that picks the text. Settings mirror the web Customize panel.                                                                                            | `apps/extension/js/display-story.js:57-68`, `apps/extension/js/settings.js:45-75`                                 |
| Clients' story fetch            | The iPhone loads `/api/feed?days=3` and `/api/story/:id`. The extension has `feedUrl` and `storyUrl`.                                                                                   | `ContentClient.swift:129`, `:131`; `apps/extension/js/api.js:26-30`                                               |
| Story votes                     | Signed-in, one row for each reader and story, folded into `rank_score`. About the story, not its summary.                                                                               | `apps/web/migrations/0049_item_votes.sql`, `apps/web/worker/votes.ts`                                             |
| Reads                           | Aggregate opens and outbound clicks for each story, day and channel. No reader id. Opens move a story at most x1.03 within a day.                                                       | `apps/web/migrations/0065_item_reads.sql`, `apps/web/worker/reads.ts:13-30`                                       |
| "Is the summary enough?" events | `source_click` (web) and `read_original` (iPhone)                                                                                                                                       | `apps/web/src/lib/analytics/events.ts:327-333`, `:476-481`                                                        |
| Email vote                      | "Was today's edition useful?", one row for each subscriber and edition                                                                                                                  | `apps/web/migrations/0054_email_feedback.sql`                                                                     |
| Media reports                   | iPhone only. `{item_id, kind: image                                                                                                                                                     | video, url}`, one row for each story, URL and IP hash, 30 a day per IP hash. Reports change nothing on their own. | `apps/web/worker/media-reports.ts:17-22`, `:84-92`, `apps/web/migrations/0087_media_reports.sql`, ALGORITHM.md "Media reports" |
| Explain reports                 | iPhone only. Ids and labels only. Any other key, answer text included, is a 400 (privacy rule C6).                                                                                      | `apps/web/worker/explain-reports.ts:1-34`, `0092_explain_related.sql:45-55`                                       |
| Report route                    | One `POST /api/report`. The iPhone's custom header forces a preflight no browser passes, so the web cannot post today.                                                                  | `apps/web/src/routes/api/report.ts:14-50`                                                                         |
| iPhone report UI                | "Report picture or video" in the story's more menu                                                                                                                                      | `apps/ios/AIDR/Story/StoryActions.swift:157-176`, `apps/ios/AIDR/Story/StoryScreen.swift:481`, `:569`             |
| Suggestions                     | Signed-in web readers suggest a title or summary edit. A judge rates it, and a rating of 0.6 or more applies it. Accepted Vietnamese edits can teach glossary rules.                    | `apps/web/worker/suggestions.ts:36-41`, `apps/web/src/components/SuggestTranslation.tsx`, ALGORITHM.md section 13 |
| Submissions and email intake    | Story links from signed-in readers and from `submit@aidr.today`                                                                                                                         | `apps/web/worker/submissions.ts`, ALGORITHM.md section 13                                                         |
| Admin and MCP                   | `GET media-reports`, `suggestions`, `submissions`, and their `decide` routes. MCP `list_media_reports`.                                                                                 | `apps/web/worker/admin/routes.ts:640`, `:811`, `:841`, `:849`, `:863`; `apps/web/worker/mcp/admin-tools.ts:181`   |
| TestFlight feedback             | Intake files `[testflight-feedback <submission>]` issues. Triage labels `auto-fix` or `needs-owner`. Prompts, ranking and D1 writes always go to `needs-owner`.                         | `.agents/skills/aidr-issue-loop/scripts/issue-loop.mjs:178-203`, `:683-690`; SKILL.md step 2                      |
| Migration numbers               | Master has `0091_push_device_topics.sql` and `0092_explain_related.sql`. `feat/ios-prefs-sync` still has `0091_user_prefs.sql` and must renumber before it lands.                       | `ls apps/web/migrations`, `git ls-tree origin/feat/ios-prefs-sync apps/web/migrations`                            |

## 3. Reader length preference

### 3.1 The three lengths

| Id                | English                                                  | Vietnamese                                   | Sentences | Shown where                                                                                                         |
| ----------------- | -------------------------------------------------------- | -------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------- |
| `very_short`      | "Very short", target 60 to 90 characters, never over 100 | "Rất ngắn", target 70 to 105, never over 120 | 1         | List rows, story dialog, story page, iPhone Brief and story screen                                                  |
| `short` (default) | "Short", today's card: 150 to 180, never over 200        | "Ngắn", 170 to 210, never over 230           | 1 or 2    | Everywhere, as today                                                                                                |
| `medium`          | "Medium", target 280 to 380, never over 420              | "Vừa", target 320 to 440, never over 480     | 2 to 4    | Story dialog, story page, iPhone story screen. List rows show `short`, because a two-line clamp cannot hold medium. |

Each language has its own text, written and checked in that language. A Vietnamese reader with no Vietnamese `medium` sees the Vietnamese `short`, never the English `medium`.

### 3.2 The shared rule

One module, `apps/web/src/lib/summary-length.ts`, imported by the Worker and the web app. The extension and the iPhone keep small copies, held to it by tests that read the same JSON fixture.

```ts
export const SUMMARY_LENGTHS = ["very_short", "short", "medium"] as const;
export type SummaryLength = (typeof SUMMARY_LENGTHS)[number];
export type GeneratedLength = Exclude<SummaryLength, "short">;

export interface SummaryLimit {
  target: readonly [number, number];
  max: number;
  maxSentences: number;
}
/** short reads EN_SUMMARY_MAX_CHARS and VI_SUMMARY_MAX_CHARS from summary-budget.ts, so one number has one home. */
export const SUMMARY_LIMITS: Record<Lang, Record<SummaryLength, SummaryLimit>>;

/** One language's versions of one story. Never holds the other language. */
export interface SummaryVersions {
  very_short: string | null;
  short: string | null;
  medium: string | null;
}

/** The text to show and the length it really is. Falls back to short in the same language. Null when short is missing too. */
export function pickSummary(
  versions: SummaryVersions,
  wanted: SummaryLength
): { text: string; length: SummaryLength } | null;
```

Defaults: `short` on every surface. An unknown stored value reads as `short`.

### 3.3 Each surface

| Surface   | Stored in                                                                                                                                                                                                                                                                         | Control                                                                                                                                    | Picks with                                                            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Web       | `Prefs.summaryLength` in `news_prefs` (`prefs.ts:169`), parsed in `parsePrefs`. The home HTML is cached and rendered with default prefs, so the server renders `short` and the client swaps after hydration, the way `PrefsContext` (`prefs.ts:391-403`) applies the other prefs. | A three-way segmented control in the Customize panel (`apps/web/src/components/PrefsPanel.tsx`), named "Summary length" / "Độ dài tóm tắt" | `pickSummary` in `StoryRow`, `StoryDetail` and `StoryPage`            |
| iPhone    | `ReaderPrefs.summaryLength: ReaderSummaryLength` in `aidr.prefs`. prefs-sync sends every `ReaderPrefs` key, so a signed-in reader's choice follows them with no extra work.                                                                                                       | A row in Settings, Display (`apps/ios/AIDR/Settings/DisplaySettingsScreen.swift`)                                                          | `StoryDetail.summary(item, lang:, length:)` (`StoryDetail.swift:140`) |
| Extension | `settings.summaryLength` beside `density` (`settings.js:56`)                                                                                                                                                                                                                      | The options panel (`apps/extension/js/settings-panel.js`)                                                                                  | `summaryRows(story, settings)` (`display-story.js:57`)                |

Older clients ignore the new JSON keys. The iPhone `Item` decoder already uses `decodeIfPresent` (`Models.swift:213-214`), so an old app keeps working with a new server and a new app works with an old server.

The bilingual view (EN and VI side by side) shows the same length in both columns, each from its own language.

## 4. Versions per story

### 4.1 The step

`summary-lengths`, new files `apps/web/worker/summary-lengths/{prompt,parse,step}.ts`. It runs after `backfill-en-summary` (`workflow.ts:349`) and before `tldr` (`:390`).

- **Targets.** Published stories from the last 48 hours that have a current `short` in that language and need a row: no row, a changed `input_hash`, or `body` NULL with `attempts < 3` and a row older than 6 hours. Then up to 8 stories a run from the last 7 days, by `rank_score`, for old stories (4.7). Then repairs (5.3).
- **English call.** Batches of 4, on the chain `backfill-en-summary` uses. Input: the title, the stripped and clipped source (`sentSource`, capped at 1,200 characters for this call) and the stored `short`. Output: `{"results":[{"i":0,"very_short":"...","medium":"..."}]}`.
- **Vietnamese call.** Batches of 4, on `ANYROUTER_TRANSLATE_MODEL`, after the English call. Input: the Vietnamese title and `short`, the English `very_short` and `medium` as the source, the keep list from `translation-terms.ts`, `VI_STYLE` and the glossary. Output: the same shape. A story with no Vietnamese `short` gets no Vietnamese call.
- **Untrusted text.** Titles and text are fenced (`fenceUntrusted`) as in `enSummaryPrompt`.
- **Budget.** At most 6 calls a run inside a 120 s budget. No new model variable.
- **Dry run.** Step `summary-lengths-preview` builds and parses the first 8 stories, writes nothing, and lists `<id>/<lang>/<length>=<verdict>` on the step line (`agent run --steps summary-lengths-preview --wait`).
- **Dark.** The step writes rows whatever the flag says. The API serves them only while `SUMMARY_LENGTHS_ENABLED = "1"`, as with `EXPLAIN_ENABLED`. `GET /api/feed` sends `features.summaryLengths`, so the clients hide the control while it is off.

### 4.2 Data shape

```sql
-- 0093_story_summaries.sql
CREATE TABLE IF NOT EXISTS story_summaries (
  item_id TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'vi')),
  length TEXT NOT NULL CHECK (length IN ('very_short', 'medium')),
  body TEXT,                         -- NULL when the answer was tried and rejected
  input_hash TEXT NOT NULL,          -- prompt version, lang, title, short, source_revision (VI: plus the EN versions)
  prompt_version INTEGER NOT NULL,   -- SUMMARY_LENGTHS_PROMPT_VERSION when written
  model TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  reject_reason TEXT,
  repaired_at INTEGER,               -- set when a report-driven rewrite ran (at most once)
  hidden_at INTEGER,                 -- set when reports kept coming after the rewrite; readers then get short
  created_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, lang, length)
);
```

Additive. Old Worker code never reads it, so a rollback leaves the schema alone. Add one line to `docs/decisions/migration-rollback.md`.

| Type                                                                                                   | File                                       | Shape                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SummaryLength`, `GeneratedLength`, `SummaryLimit`, `SUMMARY_LIMITS`, `SummaryVersions`, `pickSummary` | `apps/web/src/lib/summary-length.ts` (new) | 3.2                                                                                                                                                     |
| `StorySummaryRow`                                                                                      | `apps/web/worker/summary-lengths/step.ts`  | the D1 row                                                                                                                                              |
| `SummaryLengthsAnswer`                                                                                 | `apps/web/worker/summary-lengths/parse.ts` | `{ i, very_short: string, medium: string }`, parsed from model JSON                                                                                     |
| `LengthVerdict`                                                                                        | same                                       | `{ ok: true, text } \| { ok: false, reason: LengthRejectReason }`, one for each length, so one bad length never rejects the other                       |
| `FeedItem` additions                                                                                   | `apps/web/src/lib/types.ts`                | `summary_very_short`, `summary_very_short_vi` (feed and story), `summary_medium`, `summary_medium_vi` (story only), `summary_lengths_v: number \| null` |
| `ReaderSummaryLength`                                                                                  | `AIDRKit/ReaderPrefs.swift`                | `veryShort, short, medium`, raw values matching the web ids                                                                                             |

The flat names match `summary` and `summary_vi`, the convention in `feed-queries.ts:72-74`. `summary_lengths_v` is the prompt version, so a rating or report can name the version the reader saw.

### 4.3 Validation at the boundary

`parseSummaryLengths` checks each length on its own. A failure stores `body = NULL`, the reason and `attempts + 1`. The next try sends the reasons as the `fix` list, as `enSummaryPrompt` does today.

| Check           | English                                                                          | Vietnamese                                                                                                            |
| --------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `length`        | `SUMMARY_LIMITS.en`: very short at most 100, medium at most 420, sentence counts | `SUMMARY_LIMITS.vi`: 120 and 480                                                                                      |
| `ratio`         | none                                                                             | at most 125% of the English text of the same length (`viEnRatioIssues`)                                               |
| `numbers`       | every number is in the source (the check inside `enSummaryIssues`)               | every number is in the English versions or the Vietnamese `short`. Magnitude words are checked as in the draft check. |
| `not_shorter`   | `very_short` is shorter than `short`                                             | same                                                                                                                  |
| `no_more_facts` | `medium` is at least 1.4 times as long as `short`                                | same                                                                                                                  |
| `repeat`        | not the headline again (`repeatsHeadline`)                                       | same                                                                                                                  |
| `teaser`        | `TEASER_PATTERNS` (`en-summary.ts:86-104`)                                       | same                                                                                                                  |
| `language`      | no Vietnamese diacritics                                                         | `looksVietnamese`, keep-English terms, `CALQUES`, the version check from `translation-draft-check.ts`                 |
| `unfinished`    | ends with a full stop                                                            | same                                                                                                                  |

`no_more_facts` is how the step says a story has nothing more to tell. The reader then sees `short` under "Medium", which is honest.

### 4.4 The prompt

The English prompt reuses the rules of `enSummaryPrompt` (only facts in the text, names and hedges kept, no hype, no "This article") and adds two lines. Very short: the single most important fact in one sentence, 60 to 90 characters. Medium: the main fact, then the details a reader needs next (who, numbers, when, why it matters), 280 to 380 characters, never padded. The Vietnamese prompt is the translate card's rules applied to the two English texts. This is a new prompt, so the unit that adds it also adds an EN and VI entry to `apps/web/src/content/releases/algorithm.ts` and a section 9c to `apps/web/ALGORITHM.md`.

### 4.5 Cost

These are estimates from the measured rows in 2.1. Assume 120 stories a day and batches of 4.

|                                                                      | Calls a day                   | Tokens a day     | Share of 2.0M                                    |
| -------------------------------------------------------------------- | ----------------------------- | ---------------- | ------------------------------------------------ |
| English call: about 1.65K in and 460 out                             | 30                            | about 63K        |                                                  |
| Vietnamese call: about 1.4K in and 660 out                           | 30                            | about 63K        |                                                  |
| **Recommended (B)**, first tries                                     | **60**                        | **about 126K**   | **about 6%**                                     |
| B at the measured failure rates (up to 59% summarize, 55% translate) | up to 95                      | up to about 200K | up to 10%                                        |
| Old-story fill, once, 7 days of stories (about 840)                  | about 420 over 2 days, then 0 | about 900K once  |                                                  |
| Report repairs, capped at 20 a day                                   | up to 20                      | up to about 50K  | up to 2.5%                                       |
| Alternative A (the same fields inside today's calls)                 | 0 more                        | about 95K        | about 5%                                         |
| Very short from the first sentence of `short`, no model              | 0                             | 0                | 0, but equal to `short` for 88% of stories (2.1) |

The Vietnamese call reads the English versions instead of the 2,000-character source. That is what keeps it at the size of the English call. The weekly judge in 5.4 runs from a script, not the Worker. It costs about 120 calls a week.

### 4.6 What the API sends

- `feed-queries.ts:72-79`: `SUMMARY_COLUMNS` gains `vs.body AS summary_very_short`, `vsv.body AS summary_very_short_vi` and `summary_lengths_v`, from `LEFT JOIN story_summaries vs ON vs.item_id = i.id AND vs.lang = 'en' AND vs.length = 'very_short' AND vs.hidden_at IS NULL` (and `vsv` for `vi`). The `hidden_at` test sits in the `ON`, never in `WHERE`, or every story with no row would leave the feed. `COLLAPSED_COLUMNS` gains NULLs in the same positions. The bound pass at `:300-310` clips the new fields like `summary`.
- About 230 bytes for each story in both languages: about 72 KB on today's 312-story feed, from 509 KB to about 581 KB, under the 1 MB cap. Add a test that a full feed stays under `FEED_RESPONSE_MAX_BYTES`.
- `/api/story/:id` and the web detail query (`apps/web/src/lib/story-queries.ts:210`) add all four fields. Medium in the feed would add about 250 KB, so it stays out of it.
- `/api/public`, RSS, email, Telegram, Facebook and share cards keep `short`. They are one post for everyone.

### 4.7 Old stories

- Stories from the last 7 days are filled at up to 8 a run, best ranked first, so they are done in about 2 days.
- Older stories have no rows and readers see `short`. No backfill past 7 days: the archive is read rarely and the fill would cost about 4M tokens a month of stories.
- A story whose `short` changes (a new `source_revision`, or an English rewrite) gets a new `input_hash` and is written again.

## 5. Rating and self-adjustment

### 5.1 Signals

| Signal                   | Exists                                                                  | Tells which version?                                                                                                  | Use                                                                                    |
| ------------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Length switches          | new, enum-only event `summary_length_set { to, from, surface }`         | the length                                                                                                            | Weekly share of each length. Proposes the default.                                     |
| "Is the summary enough?" | `source_click` (web, `events.ts:327`), `read_original` (iPhone, `:476`) | add `len` and `v` dimensions                                                                                          | Outbound rate by length and prompt version, in the weekly report                       |
| Explicit rating          | new, enum-only event `summary_rate { item_id, len, v, vote: up          | down }` from a small "Useful?" pair under the summary in the story dialog, the story page and the iPhone story screen | yes                                                                                    | Aggregate up share by length and prompt version. A down vote opens the report sheet with "Summary" chosen. |
| Reports                  | `reader_reports` (section 6) with `length` and `prompt_version`         | yes                                                                                                                   | Repairs (5.3) and triage                                                               |
| Opens                    | `item_reads`                                                            | no, story only                                                                                                        | Not used. It already orders the day, and reusing it would count the same reader twice. |
| Story votes              | `item_votes`                                                            | no, story only                                                                                                        | Not used. A vote is about the story, not its text.                                     |
| Edition vote             | `email_feedback`                                                        | no, edition only                                                                                                      | Not used. One vote on record.                                                          |
| Likes on the iPhone      | on the device only (`StoryLikes.swift:6-26`)                            | no                                                                                                                    | Not used                                                                               |
| Offline judge            | new, weekly (5.4)                                                       | yes                                                                                                                   | The gate for prompt changes, and the weekly report                                     |

The rating is an analytics event, not a D1 table. It needs no reader id, a client sends it with the pipeline it already has, and the question it answers ("is prompt version 3 better than 2 for medium?") is an aggregate. A down vote that should reach one story goes through a report.

### 5.2 What runs on its own and what a person approves

| Action                                                                            | Who                                                                                        | Bound                                                                                                                                                                   |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Retry a rejected version with its `fix` list                                      | Worker, every run                                                                          | 3 tries, 6 hours apart                                                                                                                                                  |
| Rewrite a reported version once, with the report reasons as `fix`                 | Worker, `summary-lengths` step                                                             | 2 distinct reporters on the same story, language and length within 48 hours. Once for each row (`repaired_at`). 20 a day.                                               |
| Re-translate a reported Vietnamese `short`                                        | Worker: insert the item into the existing `translation_rechecks` queue                     | Same threshold. Still once for each item, by that table's rule.                                                                                                         |
| Rewrite a reported English `short`                                                | Worker: set `summary_en_revision = NULL` so `backfill-en-summary` writes it again          | Same threshold, once (a `reader_reports` status marks it)                                                                                                               |
| Hide a version                                                                    | Worker sets `hidden_at`, and readers get `short`                                           | 2 more distinct reporters after the rewrite                                                                                                                             |
| Escalate                                                                          | Worker sets the group's status to `escalated`, and the issue loop files it (6.6)           | After a hide, a broken link, or any report on `short` after its rewrite                                                                                                 |
| Rewrite a version the judge failed (`faithful = 0` or a number not in the source) | `summary-eval.ts` calls `POST /api/admin/summaries/regenerate`                             | The same bounds as a report rewrite: once for each row (`repaired_at`), inside the 20-a-day cap. A rewrite that the next judge pass also fails is hidden (`hidden_at`). |
| Weekly report                                                                     | script, from herdr-desk                                                                    | Writes only through the admin regenerate route, never to D1 directly                                                                                                    |
| Change a prompt, a limit, the default length, a threshold or the judge            | Owner, by PR                                                                               | Prompt and limit PRs carry the `algorithm.ts` entry and pass the frozen eval set (5.4)                                                                                  |
| Hide a picture on reports                                                         | Not in v1. Media reports still change nothing on their own (ALGORITHM.md "Media reports"). | Owner decision 6                                                                                                                                                        |

### 5.3 Why the loop cannot game itself

- Reports and ratings never touch `rank_score`, the day order, the edition, a post or which prompt runs. They can only cause one rewrite or hide a version, and the fallback is the same-language `short` that passed today's gates.
- Distinct reporters are counted by hash: a signed-in reader's user hash, else the IP hash. One person cannot trigger a rewrite alone. A ring of IPs can cost at most one model call for each row and 20 a day in all.
- A rewrite passes the same deterministic gates as the first write. A report cannot make the model write something the gates reject.
- The judge model is from another family than the summary writers (`deepseek/deepseek-v4-flash`, `google/gemma-latest`). Use `openai/gpt-5.6-luna`: in the 7 days of `/api/system/llm` it failed 10 of 102 calls. `ANYROUTER_REVIEW_MODEL` (`z-ai/glm-4.6`, `wrangler.toml:326`) made no call in those 7 days, and `z-ai/glm-latest` failed all 27, so neither is measured as a judge. Luna also writes the TL;DR and Explain, not the summaries. The judge prompt and the eval set do not change in the same PR as a writer prompt. The eval script refuses that diff.
- The frozen eval set has human labels. A prompt is judged on it, not on live reports, so a prompt cannot win by drawing fewer complaints from fewer readers.
- The default length changes only when the owner reads the weekly report. Readers who touch the control are a self-selected group.

### 5.4 Offline judge, eval set and weekly report

- `apps/web/scripts/summary-eval.ts`, read-only, shaped like `scripts/vi-audit.ts` and `scripts/media-rating-eval.ts`. It reads stories and versions through the admin API with `NEWS_ADMIN_TOKEN` and calls the judge through AnyRouter.
- **Sample.** 60 published stories from the last 7 days, spread over categories and source languages. One judge call for each story and language covers all three lengths: about 120 calls a week.
- **Scores** for each version: `faithful` (0 or 1, and the phrase when 0), `main_fact` (0 or 1), `length_fit` (computed), `adds_over_headline` (0 or 1), Vietnamese `natural` (1 to 5). The deterministic gates run again too.
- **Frozen set.** `apps/web/scripts/fixtures/summary-eval-set.json`: 40 stories with a human label for each length (faithful, main fact present). Built once from the first weekly sample and checked by the owner or a rater. `summary-eval.ts --set frozen --prompt <file>` writes versions with a candidate prompt and judges them. That is the check a prompt PR runs.
- **Self-adjust.** Reports will be rare, for the same reason ratings are. The judge sample is the signal that exists every week. So the script sends each failed version to the regenerate route, and the next week's pass checks the rewrite (5.2).
- **Regression rule.** A candidate fails when any version has a number not in its source, when `faithful` falls by more than 2 points out of 100, or when `main_fact` falls by more than 5.
- **Weekly report.** The script writes a markdown table by length, language and prompt version: judge scores, up share from `summary_rate`, outbound rate, switch share, reports for each 100 stories, rows hidden. The issue loop files or updates `[summary-report YYYY-Www]` with `needs-owner`. The report holds no reader text.

## 6. Report and feedback flow

### 6.1 What a reader can report

| Target             | Reasons                                                          | From                                                       | Note allowed                |
| ------------------ | ---------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------- |
| `summary`          | `wrong_fact`, `wrong_number`, `unclear`, `too_long`, `too_short` | story dialog, story page, iPhone story screen, a down vote | no                          |
| `translation`      | `bad_translation`, `wrong_fact`, `english_left`                  | same, Vietnamese only                                      | no                          |
| `picture`, `video` | `wrong_picture`, `broken`, `offensive`                           | same, and a long press on media on the iPhone              | no                          |
| `link`             | `broken`, `paywall`, `wrong_page`                                | same                                                       | no                          |
| `explain`          | `wrong` (with `explain_kind`, `provenance`)                      | the Explain sheet                                          | no (C6)                     |
| `feedback`         | `bug`, `idea`, `other`                                           | web footer "Feedback", iPhone Settings, About              | yes, 500 characters at most |

The words are written in English and Vietnamese, each on its own. Example labels: "The summary is wrong" / "Tóm tắt sai", "The translation reads badly" / "Bản dịch đọc không ổn", "Wrong picture" / "Ảnh không đúng", "The link is broken" / "Đường dẫn hỏng", "Something else" / "Vấn đề khác". Run them through aidr-unslop before they ship.

### 6.2 Storage

```sql
-- 0094_reader_reports.sql
CREATE TABLE IF NOT EXISTS reader_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT,                    -- NULL for general feedback
  lang TEXT CHECK (lang IN ('en', 'vi')),
  target TEXT NOT NULL CHECK (target IN ('summary','translation','picture','video','link','explain','feedback')),
  reason TEXT NOT NULL,            -- checked against the table in 6.1 in code
  length TEXT CHECK (length IN ('very_short','short','medium')),
  prompt_version INTEGER,
  media_url TEXT,
  explain_kind TEXT,
  provenance TEXT,
  note TEXT,                       -- feedback only, 500 characters, nulled after 90 days
  client TEXT NOT NULL CHECK (client IN ('web','ios','extension')),
  app_version TEXT,
  reporter TEXT NOT NULL,          -- 'u:' + sha256(user id) when signed in, else the IP hash
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','acted','escalated','filed','dismissed')),
  issue INTEGER,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reader_reports_once
  ON reader_reports (COALESCE(item_id,''), target, COALESCE(lang,''), COALESCE(length,''), COALESCE(media_url,''), COALESCE(explain_kind,''), reporter)
  WHERE target != 'feedback';
CREATE INDEX IF NOT EXISTS idx_reader_reports_reporter ON reader_reports (reporter, created_at);
CREATE INDEX IF NOT EXISTS idx_reader_reports_item ON reader_reports (item_id, target, created_at);
INSERT INTO reader_reports (item_id, target, reason, media_url, client, app_version, reporter, created_at)
  SELECT item_id,
         CASE kind WHEN 'image' THEN 'picture' ELSE 'video' END,
         CASE kind WHEN 'image' THEN 'wrong_picture' ELSE 'broken' END,
         media_url, 'ios', app_version, ip_hash, created_at FROM media_reports;
INSERT INTO reader_reports (item_id, lang, target, reason, explain_kind, provenance, client, app_version, reporter, created_at)
  SELECT item_id, lang, 'explain', 'wrong', kind, provenance, 'ios', app_version, ip_hash, created_at FROM explain_reports;
```

`media_reports` and `explain_reports` stay as they are after the copy. Nothing writes to them or reads them. Dropping them deletes data, so that is owner decision 7.

### 6.3 The route

- `POST /api/report` stays the one route. `report.ts` calls one `decideReaderReport` in a new `apps/web/worker/reader-reports.ts`. That file replaces `media-reports.ts` and `explain-reports.ts` and moves their tests.
- **Body.** `{ v: 2, target, reason, item_id?, lang?, length?, prompt_version?, media_url?, explain_kind?, provenance?, note? }`. Any other key is a 400. The two old bodies (`{item_id, kind: image|video, url}` and `{item_id, kind: "explain", ...}`) still parse, because installed iPhone builds send them.
- **Clients.** The iPhone, by its client header as today. The web, by `Sec-Fetch-Site: same-origin` and an `Origin` of the site. No CORS is added, so no other site can post. The extension opens `https://aidr.today/story/<id>?report=1`, which opens the web sheet, so it needs no endpoint of its own.
- **Limits.** 30 reports a day for each reporter, 3 notes a day, a 2 KB body. A story must be published. A repeat is a no-op (the unique index). The raw IP is never stored. These are the same rules as `media-reports.ts:20-22` and `:84-92`.
- **Privacy.** A note is the reader's own words. It is not an answer or a prompt, so C6 still holds for Explain. A note is never sent to a model and never copied into a public GitHub issue. It is nulled after 90 days and rows are deleted after 365, in the run that prunes old rows today. Add one paragraph to `apps/web/src/routes/privacy.tsx` and one row to `apps/ios/AppStore/privacy.md`. A note on the iPhone may change the App Store label to "User Content, Other", which the owner checks (decision 4).

### 6.4 Reader-facing flow

- **Web.** A "Report a problem" / "Báo lỗi" text button at the foot of `StoryDetail` and `StoryPage`. It opens a sheet with the targets in 6.1 as a radio list and reasons as chips. It sends with the length and prompt version on screen. A note box shows only for "Something else", which becomes `feedback`. A footer "Feedback" link opens the same sheet with no story. The existing "Suggest a better translation" stays for signed-in readers, and the sheet links to it from "The translation reads badly".
- **iPhone.** "Report picture or video" (`StoryActions.swift:172-176`) becomes "Report a problem" with the same sheet. The long press on a picture keeps its direct path. The Explain report posts the v2 body. Settings, About gets "Send feedback".
- **After sending.** "Thanks. We'll look at it." / "Cảm ơn bạn. Chúng tôi sẽ xem lại." No promise of a fix and no reply.

### 6.5 Admin triage

- `GET /api/admin/reports?days=7&target=&status=` groups rows by story, target, language and length. Each group has a reporter count, reasons, the newest three notes and the version's `hidden_at` and `repaired_at`. It replaces `GET media-reports` (`routes.ts:640`).
- `POST /api/admin/reports/decide { ids, status: acted|dismissed }`.
- `POST /api/admin/summaries/regenerate { item_id, lang, length }` clears the row's `input_hash`, so the next run writes it again.
- MCP: `list_reader_reports` replaces `list_media_reports` (`admin-tools.ts:181`). Add `decide_reader_reports` and `regenerate_summary`. No skill calls `list_media_reports`. Two agent-facing texts name it: `apps/web/src/lib/llms-txt.ts:82` and `apps/web/src/lib/agent-discovery.ts:63`, `:512`. P4 changes both in the same commit.

### 6.6 From a report to a fix

| Case                                    | Path                                                                                                                                                                                                                                                                                                     |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wrong summary or bad translation        | Automatic rewrite (5.2). Escalated only when reports continue.                                                                                                                                                                                                                                           |
| Escalated group                         | Issue-loop intake files `[reader-report <id8> <target>]` with labels `source:reader` and `area:content`, and triage gives it `needs-owner`, because prompts and D1 writes are owner work (SKILL.md step 2). The owner or an agent with the admin token can then regenerate, dismiss or open a prompt PR. |
| Broken link on a story in today's TL;DR | Filed at the first report. Two reports for any other story. Usually a publisher problem, so `needs-owner`. When a bad redirect or a canonical URL bug in our code is the cause, the triage step labels it `auto-fix`.                                                                                    |
| General feedback                        | One weekly `[reader-feedback YYYY-Www]` issue with counts by reason and a link to the admin route. The notes stay in D1. When the owner reads a note that names a bug, they file an issue for it with the normal loop.                                                                                   |
| TestFlight feedback                     | Unchanged. It stays in its own intake (`issue-loop.mjs:178-203`).                                                                                                                                                                                                                                        |

Intake reads `GET /api/admin/reports?status=escalated` and marks each group `filed` with its issue number through the decide route. That is an admin API write, not a D1 write from the loop. The loop needs `NEWS_ADMIN_TOKEN` where it runs: herdr-desk has it in `.env.local`, and `issue-intake.yml` needs it as a GitHub secret (owner decision 5).

## 7. Alternatives

|                                    | B. A separate step writes both lengths (recommended)                 | A. Extra fields in today's summary and translate calls                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Calls a day                        | +60                                                                  | +0                                                                                                                                               |
| Tokens a day                       | about +126K (6%)                                                     | about +95K (5%)                                                                                                                                  |
| Effect on today's summary          | None. Today's card text and gates do not change.                     | Larger answers from calls that already fail 14% to 59% of the time. One parse covers three texts.                                                |
| Vietnamese checks                  | The English versions exist first, so the ratio and number checks run | Translate runs before `backfill-en-summary` (`workflow.ts:269` before `:349`), so the Vietnamese versions cannot be checked against English ones |
| Old stories and report repairs     | The same step                                                        | Needs a second write path anyway, which is B                                                                                                     |
| Prompt versioning and model choice | Its own version and chain                                            | Tied to the summary and translate prompts. Every change touches the core text.                                                                   |
| State owners                       | `story_summaries` has one writer                                     | Two writers (`translate`, `backfill-en-summary`) for one table                                                                                   |

Choose B. It costs about 30K tokens a day more than A, buys one owner for the new rows, leaves today's card text alone, and is the only shape that can check Vietnamese against English and repair on reports.

Rejected without a column:

- **Very short from the first sentence.** It is free, but 88% of summaries are one sentence, so it would equal `short`.
- **Write a version on demand when a reader asks.** Pages are cached for everyone, a call takes 3 to 8 s, and a request-time model call is an abuse path.
- **Several candidates for one length, shown for the reader to pick ("A or B?").** This is the other reading of "multiple versions for user to pick" (owner decision 2). It doubles the writes and asks readers to grade. Candidates belong in the frozen eval set.

Report flow, two shapes:

|                             | R1. One `reader_reports` table (recommended) | R2. Keep `media_reports` and `explain_reports`, add `summary_reports` and `feedback` |
| --------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------ |
| Tables                      | 1 new, 2 frozen                              | 2 new, 2 kept                                                                        |
| Admin view and issue source | one                                          | four, merged in code                                                                 |
| Old iPhone builds           | parsed into v2                               | unchanged                                                                            |
| Migration                   | copies rows                                  | additive only                                                                        |
| Risk                        | one parser for seven targets                 | four parsers with the same rate-limit code                                           |

## 8. Implementation units

Each unit is a branch with no PR, landed with `pnpm ship`. Each agent owns its files and runs its check. iOS units push, start `ios.yml`, report the run id and stop. Migration numbers are the next free number when the unit lands. Today that is 0093, then 0094. `feat/ios-prefs-sync` must move off 0091 first.

### Pipeline and backend

| #   | Unit                                                                                                                                                                                                                                     | Size | Files owned                                                                                                                                                                                                                                                                                                                                                                                                                                       | Verify                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Migration |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| P1  | Shared length rule. `SummaryLength`, `SUMMARY_LIMITS` (short reads `summary-budget.ts`), `pickSummary`, a JSON fixture of cases the extension and iPhone tests read.                                                                     | S    | `apps/web/src/lib/summary-length.ts`, `summary-length.test.ts`, `apps/web/src/lib/fixtures/summary-length-cases.json`                                                                                                                                                                                                                                                                                                                             | `pnpm --filter @aidr/web test -- summary-length`, `pnpm --filter @aidr/web check-types`, `pnpm exec biome lint apps/web/src/lib/summary-length.ts`                                                                                                                                                                                                                                                                                                                                      | none      |
| P2  | The `summary-lengths` step, its preview step, prompt, parser, table and docs. Dark behind `SUMMARY_LENGTHS_ENABLED`. Needs P1.                                                                                                           | M    | `apps/web/migrations/0093_story_summaries.sql`, `docs/decisions/migration-rollback.md` (one line), `apps/web/worker/summary-lengths/{prompt,parse,step}.ts` and tests, `apps/web/worker/workflow.ts` (one call), `apps/web/worker/ingest/mode.ts` (step names), `apps/web/worker/types.ts` (flag), `apps/web/wrangler.toml` (flag var, off), `apps/web/ALGORITHM.md` (section 9c), `apps/web/src/content/releases/algorithm.ts` (EN and VI entry) | `pnpm --filter @aidr/web test -- summary-lengths migration algorithm`, `check-types`, `biome lint apps/web/worker/summary-lengths`. Cases: a number not in the source rejects only that length; a Vietnamese medium over 125% of the English is rejected; a medium under 1.4 times short gets `no_more_facts`; a story with no Vietnamese short makes no Vietnamese call; a replay converges. After landing: `pnpm --filter @aidr/web agent run --steps summary-lengths-preview --wait` | 0093      |
| P3  | The API sends the versions. Feed columns (`LEFT JOIN`, `hidden_at` in the `ON`), story columns, the byte-cap test, `features.summaryLengths`. Needs P2.                                                                                  | S    | `apps/web/src/lib/feed-queries.ts`, `apps/web/src/lib/story-queries.ts`, `apps/web/src/lib/types.ts`, `apps/web/src/routes/api/feed.ts`, `apps/web/src/routes/api/story.$id.ts`, their tests                                                                                                                                                                                                                                                      | `pnpm --filter @aidr/web test -- feed-queries story-queries`, `check-types`. Cases: a hidden row is not sent and its story still is; a story with no rows is still in the feed; with the flag off no new key is sent; 312 stories with full versions stay under 1 MB                                                                                                                                                                                                                    | none      |
| P4  | One report table and route. `reader-reports.ts` with v2 and the two old bodies, web same-origin, the admin routes, MCP tools, ALGORITHM "Media reports" rewritten as "Reader reports", the privacy paragraph.                            | M    | `apps/web/migrations/0094_reader_reports.sql`, `apps/web/worker/reader-reports.ts` (new) and tests, delete `apps/web/worker/media-reports.ts` and `explain-reports.ts` and move their tests, `apps/web/src/routes/api/report.ts`, `apps/web/worker/admin/routes.ts`, `apps/web/worker/mcp/admin-tools.ts`, `apps/web/src/lib/llms-txt.ts`, `apps/web/src/lib/agent-discovery.ts`, `apps/web/ALGORITHM.md`, `apps/web/src/routes/privacy.tsx`      | `pnpm --filter @aidr/web test -- reader-reports report admin migration`, `check-types`, `biome lint apps/web/worker`. Cases: the copy migration maps an `image` row to `picture` and a `video` row to `video`; an old media body and an old Explain body still give 204; a cross-site browser post is refused; a note on a non-feedback target is a 400; a 4th note in a day is a 429; the copy migration keeps every old row                                                           | 0094      |
| P5  | Repairs from reports. Thresholds, a once-only rewrite with `fix`, `translation_rechecks` for Vietnamese `short`, `summary_en_revision` reset for English `short`, hide, escalate, a 20-a-day cap, note and row pruning. Needs P2 and P4. | M    | `apps/web/worker/summary-lengths/repair.ts` (new) and test, `apps/web/worker/summary-lengths/step.ts` (calls it), the prune call site, `apps/web/ALGORITHM.md`, `algorithm.ts` (EN and VI entry: reports can rewrite a summary)                                                                                                                                                                                                                   | `pnpm --filter @aidr/web test -- summary-lengths reader-reports`, `check-types`. Cases: one reporter does nothing; two rewrite once; two more after the rewrite hide; the 21st repair in a day waits; nothing touches `rank_score`                                                                                                                                                                                                                                                      | none      |
| P6  | Offline judge, the frozen set, the weekly report and judge-driven rewrites through the admin route. Needs P5 (`repaired_at`, the cap, the regenerate route).                                                                             | M    | `apps/web/scripts/summary-eval.ts` and test, `apps/web/scripts/fixtures/summary-eval-set.json` (empty shell, filled after the first sample), `package.json` script entry                                                                                                                                                                                                                                                                          | `pnpm --filter @aidr/web test -- summary-eval`. Cases: a `faithful = 0` version calls regenerate once; a row with `repaired_at` is not sent again; `--dry-run` sends nothing. Then one `--dry-run` on 5 stories against production                                                                                                                                                                                                                                                      | none      |
| P7  | Issue-loop intake for escalated reports, the weekly feedback issue and the weekly summary report.                                                                                                                                        | S    | `.agents/skills/aidr-issue-loop/scripts/issue-loop.mjs`, `issue-loop.test.mjs`, `SKILL.md` (the owners table), `.github/workflows/issue-intake.yml` (secret name only)                                                                                                                                                                                                                                                                            | `node --test .agents/skills/aidr-issue-loop/scripts/issue-loop.test.mjs`, `DRY_RUN=1 node .agents/skills/aidr-issue-loop/scripts/issue-loop.mjs intake`                                                                                                                                                                                                                                                                                                                                 | none      |

### Web and extension

| #   | Unit                                                                                                                                                                                                                              | Size | Files owned                                                                                                                                                                | Verify                                                                                                                                                                                                                                                                                                            | Migration |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| W1  | Length pref and rendering. `Prefs.summaryLength`, the Customize control, `pickSummary` in rows, the dialog and the story page. The detail fetch carries medium. Hidden while `features.summaryLengths` is false. Needs P1 and P3. | M    | `apps/web/src/lib/prefs.ts` and test, `apps/web/src/components/PrefsPanel.tsx` and test, `StoryRow.tsx`, `StoryDetail.tsx`, `story-page/StoryPage.tsx`, their tests        | `pnpm --filter @aidr/web test -- prefs PrefsPanel StoryRow StoryDetail`, plus a hydration test: the server HTML holds `short` and a saved `very_short` swaps in after hydration with no hydration warning. `check-types`, `biome lint`. After landing: `verify-aidr drive` on `/` and one story page in EN and VI | none      |
| W2  | Report sheet, "Useful?" pair, footer feedback, `?report=1`. Events `summary_length_set`, `summary_rate`, and `len` and `v` on `source_click`. Needs P4 and W1.                                                                    | M    | `apps/web/src/components/report/ReportSheet.tsx` (new) and test, `StoryDetail.tsx`, `StoryPage.tsx`, the footer component, `apps/web/src/lib/analytics/events.ts` and test | `pnpm --filter @aidr/web test -- report events`, `check-types`. After landing: `verify-aidr drive` sends one report of each target on a test story, then `GET /api/admin/reports?days=1` shows them                                                                                                               | none      |
| E1  | Extension: `settings.summaryLength`, the options control, `summaryRows` picks with the fixture cases, a "Report" link to `?report=1`. Needs P3 and W2.                                                                            | S    | `apps/extension/js/settings.js`, `settings-panel.js`, `display-story.js`, `story-dialog.js`, `_locales/*/messages.json`, their tests                                       | `node --test apps/extension/js`                                                                                                                                                                                                                                                                                   | none      |

### iPhone

| #   | Unit                                                                                                                                                                                                                                                                                                                                    | Size | Files owned                                                                                                                                                                                                                                                                                           | Verify                                                                                                                         | Migration |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------- |
| I1  | Kit: `ReaderSummaryLength`, `ReaderPrefs.summaryLength`, the four `Item` fields and `summaryLengthsV`, `StoryDetail.summary(item, lang:, length:)` with the fixture cases, `ReaderReport` (v2 body) replacing `MediaReporter`, the two new events in `AnalyticsEvent.swift`. Needs P3, P4, W2 (the event list is held equal by a test). | M    | `apps/ios/AIDRKit/Sources/AIDRKit/ReaderPrefs.swift`, `Models.swift`, `StoryDetail.swift`, `MediaReport.swift` (renamed `ReaderReport.swift`), `AnalyticsEvent.swift`, their tests                                                                                                                    | `gh workflow run ios.yml --ref <branch>`, unit tests green                                                                     | none      |
| I2  | App: the length row in Settings, Display, the "Useful?" pair, "Report a problem" with the sheet, "Send feedback" in About, the privacy row, DESIGN.md. Needs I1.                                                                                                                                                                        | M    | `apps/ios/AIDR/Settings/DisplaySettingsScreen.swift`, `AboutSettingsScreen.swift`, `apps/ios/AIDR/Story/StoryActions.swift`, `StoryScreen.swift`, a new `apps/ios/AIDR/Story/ReportSheet.swift`, `apps/ios/AIDRUITests/StoryJourneyTests.swift`, `apps/ios/DESIGN.md`, `apps/ios/AppStore/privacy.md` | `ios.yml` journeys with EN and VI screenshots of the sheet and the setting. Then `verify-aidr-ios drive` from the main session | none      |

### Order and what waits

1. P1. Then P2 and P4 at the same time, since they share no file.
2. P3 after P2. P5 after P2 and P4. P6 after P5. P7 after P4 and P6.
3. W1 after P3. W2 after W1 and P4. E1 after W2.
4. I1 and I2 wait for `feat/ios-fb-modes` to land. It changes `ReaderPrefs.swift` and the Settings screens, and I1 would conflict. I1 also waits for `feat/ios-prefs-sync` if the owner wants the length synced at launch. That works with no extra code once prefs-sync lands, because it sends every `ReaderPrefs` key.
5. W2 edits `events.ts`, and modes units U2 and U5 do too. Land W2 after U5, or rebase on it.
6. Turn `SUMMARY_LENGTHS_ENABLED` on after P2 has written rows for 2 days and a P6 sample passes the regression rule on them. Then add a `/changelog` entry in English and run the aidr-release flow.

Done when:

- A reader who picks "Medium" sees a longer summary in their own language on the web, the iPhone and the extension, and `short` where none exists.
- No stored version has a number missing from its source (P6 sample).
- Two reports on one version rewrite it once, and two more hide it.
- A report from the web, the iPhone and the extension reaches `GET /api/admin/reports`, and an escalated group becomes an issue.
- The tokens a day in `/api/system/llm` rise by no more than 10% in the week after launch.

## 9. Owner decisions

| #   | Choice                                                                                                                 | Recommended                                                                            |
| --- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | Lengths: three (very short, short, medium), or two (very short, and today's text called "medium")                      | Three. Today's median is 130 characters, so calling it "medium" leaves nothing longer. |
| 2   | "Multiple versions for user to pick": lengths the reader picks, or several candidates for one length the reader grades | Lengths. Candidates live in the eval set.                                              |
| 3   | Pipeline shape: B (a separate step) or A (fields in today's calls)                                                     | B                                                                                      |
| 4   | Free-text feedback on the web and the iPhone, with a privacy text change and maybe an App Store label change           | Yes, 500 characters, 3 a day, kept 90 days, never in a public issue                    |
| 5   | `NEWS_ADMIN_TOKEN` as a GitHub secret for `issue-intake.yml`, or intake of reader reports only from herdr-desk         | herdr-desk only at first, no new secret                                                |
| 6   | Hide a picture automatically after 3 reporters                                                                         | Not in v1. Reports go to triage.                                                       |
| 7   | Drop `media_reports` and `explain_reports` after the copy                                                              | After 30 days, by a later migration the owner approves                                 |
| 8   | Change the default length                                                                                              | Only from the weekly report, by the owner                                              |
| 9   | Report thresholds: 2 reporters to rewrite, 2 more to hide, 20 repairs a day                                            | As written. Revisit after 4 weekly reports.                                            |

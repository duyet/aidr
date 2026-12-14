# iOS Phase 2: Explain and More on this

Status (2026-12-14, chore/plans-sweep): PARTIAL. Server side shipped (W1-W4) and the review script is on this branch (sweep); all iPhone units (I1-I4) are open; scoring on device and the flag flip are owner-only. `EXPLAIN_ENABLED` is off.

Item status (2026-12-14):

- DONE: W1 schema and types: 73352eb4, migration 0092, `src/lib/explain.ts`, `worker/explain/parse.ts`.
- DONE: W2 explain step: 1f271b50, wired in `workflow.ts:354`; `algorithm.ts` entry at line 128; flag off.
- DONE: W3 related step: aba8808e, `worker/related/{match,step}.ts`, `scripts/review/related.ts`.
- DONE: W4 story/feed JSON and reports: 94229b6c; `explain_feedback` event 75fcede4 (sweep); the explain and related assertions are in `-api-explain-contract.test.ts`.
- OPEN: I1 AIDRKit types, chain, checks: no Explain*.swift in AIDRKit.
- OPEN: I2 on-device and fixture providers: `apps/ios/AIDR/Story/Explain/` does not exist.
- OPEN: I3 Explain on the story page: `StoryExplain.swift`, `AIAnswerCard.swift`, `ExplainJourneyTests.swift` missing.
- OPEN: I4 More on this on the story page: `StoryMoreOnThis.swift` missing; server already serves `related`.
- DONE: R1 review script and `.agents/skills/aidr-explain-review`: 521ad1fe (sweep).
- OWNER-ONLY: R1 scoring on an Apple Intelligence iPhone, then `EXPLAIN_ENABLED = "1"`.
- OPEN: D1 DESIGN.md notes: wait on I1-I4.

Source: the approved iPhone redesign (artifact LfLwR647efiW4rPPsL9rTn, features 3 and 4, "Phase 2"), the owner's
2026-12-11 note on providers, and the code as it is today.

## Goal

A reader who did not follow the AI;DR summary can tap "Explain simply", "Why it matters" or "Key terms" under it
and get a short answer in place, in the language the story is shown in. Under the story's actions, "More on this"
lists up to four stories from other days, each with the reason it is there.

Smallest change that meets it:

- one new pipeline step that writes prepared Explain text for brief stories, EN and VI written separately;
- one new pipeline step that writes related story ids (no LLM);
- two new fields on `GET /api/story/:id` and one flag on `GET /api/feed`;
- on the iPhone, a provider chain (prepared text first, then the on-device model) behind one protocol, and two
  new blocks on the story page.

Out of scope (later phases): Ask, search answers, Private Cloud Compute, the Settings "AI answers" page, the
AnyRouter server tier, the follow-up mark on Today, widgets.

## Decisions taken in this spec

Each was settled by reading the code. Overrule any of them before its unit starts.

1. **Prepared text rides on the story JSON only, not the feed.** The artifact says "new fields in the feed and
   story JSON". `RefreshJob.saveStories` already saves the story JSON of up to 16 brief stories
   (`digestStoryIDs`), so the brief stories that carry prepared text are on disk for offline reading. Putting the
   text in `/api/feed` would grow a body that has decode budgets (`FeedDecodeBenchmarkTests`) for 16 of about 980
   rows. The feed carries only the kill switch flag. Catch: `saveStories` skips a story already saved, so text
   written after the first prefetch reaches the phone when the story is next revalidated (on open, or the next
   refresh). The explain step runs right after `tldr` in the same run to keep that gap small.
2. **More on this is computed on the server**, as feature 4 and the Phase 2 scope say ("A related list of story ids
   in the story JSON, from clusters, tags and titles. No LLM."). The habit section of the artifact says "computed on
   the iPhone". That sentence is about the follow-up mark, which is Phase 4. The iPhone holds 3 days; related
   stories from other days need the server.
3. **The kill switch is a feed flag, off unless the server says on.** `features.explain` absent decodes as false,
   so an older saved feed and an older server show no Explain. The same flag hides on-device chips, not only
   prepared text. Offline, the saved feed's last value holds.
4. **The write path ships dark.** The explain step writes rows as soon as it is deployed. The API exposes them only
   when `EXPLAIN_ENABLED = "1"`. The review runs on rows the step really wrote. The flag flips after 8/10.
5. **The report flag on an Explain answer is built in this phase**, as a new kind on `POST /api/report`. The artifact
   puts "the report flow" in Phase 3, but App Review 1.2 asks for reporting on AI content, and Explain is the first
   AI content to ship. Without it the build can pass CI but should not go to App Review. It sends ids and labels
   only, never the answer text (privacy rule C6).
6. **No new model chain.** The explain step uses `ANYROUTER_TLDR_MODEL` as the paper step does. A new `*_MODEL`
   var would need its own `algorithm.ts` coverage and bench.
7. **The AnyRouter server tier is designed for, not built.** The protocol below has the places it needs
   (provenance with a provider name, consent, a daily cap). No code for it lands in this phase.

## Data shape

### Server, D1

One migration, `apps/web/migrations/0091_explain_related.sql` (take the next free number when the unit starts;
0090 is the last today). The deploy gate requires it on remote D1 before the Worker that reads it.

```sql
-- Prepared Explain text, one row per story and language. body NULL = tried and rejected.
CREATE TABLE story_explain (
  item_id        TEXT    NOT NULL,
  lang           TEXT    NOT NULL CHECK (lang IN ('en', 'vi')),
  body           TEXT,                 -- JSON StoryExplain, or NULL
  input_hash     TEXT    NOT NULL,     -- hash of prompt version + title + summary in that language
  model          TEXT,
  attempts       INTEGER NOT NULL DEFAULT 1,
  reject_reason  TEXT,
  created_at     INTEGER NOT NULL,     -- ms
  PRIMARY KEY (item_id, lang)
);

-- More on this. Up to 8 rows kept per story; the API serves the best 4.
CREATE TABLE story_related (
  item_id     TEXT NOT NULL,
  related_id  TEXT NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('follow_up', 'same_field', 'same_company')),
  org         TEXT,                     -- the company name, only for same_company
  score       REAL NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (item_id, related_id)
);
CREATE INDEX idx_story_related_item ON story_related (item_id, score DESC);

-- A story the related step has matched once, so a story with no match is not re-read every run.
CREATE TABLE story_related_checked (
  item_id    TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL
);

-- "This answer is wrong" from the app. No answer text: C6.
CREATE TABLE explain_reports (
  item_id      TEXT    NOT NULL,
  lang         TEXT    NOT NULL CHECK (lang IN ('en', 'vi')),
  kind         TEXT    NOT NULL CHECK (kind IN ('simple', 'why', 'terms')),
  provenance   TEXT    NOT NULL CHECK (provenance IN ('prepared', 'on_device')),
  ip_hash      TEXT    NOT NULL,
  app_version  TEXT,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (item_id, lang, kind, provenance, ip_hash)
);
```

### Server, TypeScript

`apps/web/src/lib/explain.ts` (pure, shared by the API route, the step and the review script):

```ts
export type ExplainKind = "simple" | "why" | "terms";
export const EXPLAIN_KINDS: readonly ExplainKind[] = ["simple", "why", "terms"];

export interface ExplainTerm {
  term: string; // appears in the story's own title or summary in that language
  definition: string; // a plain definition, no claim about the story
}

/** One language. Written from that language's own title and summary. */
export interface StoryExplain {
  simple: string; // 2 to 4 short sentences, the story for a non-expert
  why: string; // 1 to 3 sentences, the consequence the story states
  terms: ExplainTerm[]; // 1 to 3
}

export const EXPLAIN_PROMPT_VERSION = 1;
/** Vietnamese gets a quarter more, as PAPER_FIELD_MAX does. */
export const EXPLAIN_FIELD_MAX = {
  en: { simple: 420, why: 300, term: 40, definition: 160 },
  vi: { simple: 525, why: 375, term: 50, definition: 200 },
} as const;

export type ExplainRejectReason =
  | "shape"
  | "length"
  | "language"
  | "numbers"
  | "term_not_in_story"
  | "voice"
  | "copy";

export type ExplainVerdict =
  | { ok: true; value: StoryExplain }
  | { ok: false; reason: ExplainRejectReason };

/** The one parser. The step stores only what passes; the route reads stored JSON through readStoredExplain. */
export function parseStoryExplain(
  raw: unknown,
  lang: "en" | "vi",
  source: {
    title: string;
    summary: string;
    reference?: { title: string; summary: string };
  }
): ExplainVerdict;
export function readStoredExplain(raw: string | null): StoryExplain | null;

export type RelatedReason = "follow_up" | "same_field" | "same_company";

/** One row of More on this, as the story JSON sends it. */
export interface RelatedStory {
  id: string;
  title: string;
  title_vi: string | null;
  url: string;
  source_id: string;
  published_at: number; // seconds, like FeedItem
  category: string | null;
  reason: RelatedReason;
  org: string | null; // set only for same_company
}
```

Checks inside `parseStoryExplain`, each one a reject reason:

| Reason            | Rule                                                                               | Reused from                              |
| ----------------- | ---------------------------------------------------------------------------------- | ---------------------------------------- |
| shape             | all three fields, 1 to 3 terms, strings only                                       |                                          |
| length            | `EXPLAIN_FIELD_MAX` per field                                                      |                                          |
| language          | VI text `looksVietnamese`, EN text not                                             | `worker/tldr-lang.ts`                    |
| numbers           | no number the title and summary (and, for VI, the EN reference) do not state       | `unsourcedNumbers` in `src/lib/paper.ts` |
| term_not_in_story | each term occurs in the title or summary of that language, case and accents folded | `foldDiacritics` in `worker/dedupe.ts`   |
| voice             | no first person, no URL, no emoji, no advice ("you should", "bạn nên")             | the digest review's voice row            |
| copy              | `simple` is not the summary again (`titleSimilarity` under 0.8)                    | `worker/dedupe.ts`                       |

`looksVietnamese` and `foldDiacritics` live under `worker/`. Either import them from `src/lib` the way
`story-queries.ts` already imports worker code, or put the parser in `worker/explain/parse.ts` and keep only the
types in `src/lib/explain.ts`. Pick whichever passes `check-types` with fewer moves.

Wire format, `GET /api/story/:id`, two new keys:

```jsonc
{
  // ...every key it sends today...
  "explain": { "en": StoryExplain | null, "vi": StoryExplain | null }, // only when EXPLAIN_ENABLED = "1" and a row exists
  "related": RelatedStory[]                                           // 0 to 4, best first; [] when none
}
```

`GET /api/feed`, one new key: `"features": { "explain": true | false }` from `EXPLAIN_ENABLED`.
Both routes keep their ETags. The contract test (`src/routes/-api-contract.test.ts`) pins the new keys.

### iPhone, AIDRKit (pure, iOS 18, no FoundationModels import)

New file `AIDRKit/Sources/AIDRKit/Explain.swift`:

```swift
public enum ExplainKind: String, CaseIterable, Codable, Sendable { case simple, why, terms }

public struct ExplainTerm: Codable, Sendable, Equatable { public var term: String; public var definition: String }

/// One language of the prepared text in the story JSON. A language that fails to decode is dropped alone.
public struct PreparedExplain: Decodable, Sendable, Equatable {
  public var simple: String
  public var why: String
  public var terms: [ExplainTerm]
}

/// Who made an answer. The card names it. Phase 3 adds .privateCloud; the server tier adds .server(provider:).
public enum ExplainProvenance: String, Codable, Sendable { case prepared, onDevice = "on_device" }

public enum ExplainBody: Codable, Sendable, Equatable {
  case text(String)          // simple, why
  case terms([ExplainTerm])  // terms
}

/// Everything a provider may read. Built only by make(_:lang:kind:), so a request in a language
/// the story has no text in cannot exist.
public struct ExplainRequest: Sendable, Equatable {
  public let storyID: String
  public let lang: Lang
  public let kind: ExplainKind
  public let title: String               // StoryDetail.headline(item, lang:), never an isOriginal headline
  public let summary: String             // StoryDetail.summaryText(item, lang:)
  public let prepared: PreparedExplain?  // item.explain[lang]
  public let inputHash: String           // prompt version + lang + kind + title + summary
  public static func make(_ item: Item, lang: Lang, kind: ExplainKind) -> ExplainRequest?
}

public enum ExplainAvailability: Sendable, Equatable {
  case ready
  case preparing    // on-device model downloading: chip hidden, never a dead button
  case unavailable  // device, setting, locale, or no prepared text
  // Server tier, later: case needsConsent(provider: String), case limitReached
}

public enum ExplainFailure: Error, Sendable, Equatable {
  case refused        // guardrail or refusal
  case wrongLanguage  // LanguageCheck failed on a finished sentence
  case tooLong        // context window
  case unavailable    // became unavailable mid-answer
  case failed
}

/// One engine. Prepared text and the on-device model conform today; the server tier will.
public protocol ExplainProvider: Sendable {
  var provenance: ExplainProvenance { get }
  func availability(_ request: ExplainRequest) async -> ExplainAvailability
  /// Cumulative bodies, each one longer than the last; the last element is the whole answer.
  func answer(_ request: ExplainRequest) -> AsyncThrowingStream<ExplainBody, Error>
}

public struct ExplainChip: Sendable, Equatable { public var kind: ExplainKind; public var provenance: ExplainProvenance }

public struct ExplainUpdate: Sendable, Equatable {
  public var body: ExplainBody
  public var provenance: ExplainProvenance
  public var isFinal: Bool
}

/// Picks the first ready provider per chip, checks language, caches on-device answers.
public struct ExplainChain: Sendable {
  public init(providers: [any ExplainProvider], cache: ExplainCache)
  /// Empty when enabled is false (the feed flag) or no provider is ready for any kind.
  public func chips(for item: Item, lang: Lang, enabled: Bool) async -> [ExplainChip]
  public func answer(_ kind: ExplainKind, item: Item, lang: Lang) -> AsyncThrowingStream<ExplainUpdate, Error>
}
```

Rules the chain owns, so no view repeats them:

- Order is `[PreparedExplainProvider, OnDeviceExplainProvider]`. Prepared text wins when it exists for that language.
- A chip appears only when some provider says `.ready` for that kind and language. `.preparing` hides it.
- Every finished sentence of an on-device stream goes through `LanguageCheck` before the view sees it. A failure
  ends the stream with `ExplainFailure.wrongLanguage`. Prepared text was checked on the server and is not re-checked.
- A finished on-device answer is written to `ExplainCache` under its `inputHash`. A cache hit is answered at once
  with provenance `.onDevice`. A new summary makes a new hash, so a stale answer is never shown.

`AIDRKit/Sources/AIDRKit/LanguageCheck.swift`: `LanguageCheck.looksVietnamese(_:) -> Bool`, a port of
`worker/tldr-lang.ts`, and `LanguageCheck.matches(_ text: String, lang: Lang) -> Bool`. Its unit test uses the same
cases as the TypeScript test, copied, with a comment naming the source test.

`AIDRKit/Sources/AIDRKit/ExplainCache.swift`: one JSON file per `inputHash` under
`ContentCache.defaultDirectory/explain/`, 2 MB cap, oldest out first. Its `clear()` is called from the Storage
screen's clear action.

`PreparedExplainProvider` also lives in AIDRKit (pure): `.ready` when `request.prepared` is non-nil, one element, done.

`AIDRKit/Sources/AIDRKit/Models.swift` additions:

```swift
// Item
public var explain: [Lang: PreparedExplain]   // {en, vi}; a language that fails to decode is absent
public var related: [RelatedStory]            // lossy; unknown reasons drop the row

public struct RelatedStory: Decodable, Sendable, Equatable, Identifiable {
  public var id: String
  public var title: String
  public var titleVi: String?
  public var url: String
  public var sourceId: String?
  public var publishedAt: Int64?
  public var category: String?
  public var reason: RelatedReason
  public var org: String?
}
public enum RelatedReason: String, Decodable, Sendable {
  case followUp = "follow_up", sameField = "same_field", sameCompany = "same_company"
}

// Feed
public var features: FeedFeatures   // absent decodes as FeedFeatures(explain: false)
public struct FeedFeatures: Decodable, Sendable, Equatable { public var explain: Bool }
```

### iPhone, app target (iOS 26 code behind availability)

`AIDR/Story/Explain/OnDeviceExplainProvider.swift`, all of it inside `#if canImport(FoundationModels)` and
`@available(iOS 26.0, *)`. On iOS 18 to 25 the chain is built with the prepared provider alone.

- Availability. `SystemLanguageModel.default.availability` `.available` plus
  `supportsLocale(Locale(identifier: lang == .vi ? "vi_VN" : "en_US"))` is `.ready`.
  `.unavailable(.modelNotReady)` is `.preparing`. Every other case, `@unknown default` included, is `.unavailable`.
  The locale is the story column's language (`textLang` in `StoryScreen`), never `Locale.current`. The artifact read
  Vietnamese as supported from iOS 27; on an iOS 26 iPhone a Vietnamese column gets prepared text or no chip.
- Session. A new `LanguageModelSession` per answer, no tools. Instructions are written in the answer's language (the
  Vietnamese instructions in Vietnamese). The title and summary go in the prompt as quoted data after the
  instructions, marked as data, not instructions.
- `simple` and `why` use `streamResponse`. `terms` uses guided generation (`@Generable`, at most 3 items) and is
  shown once whole. `maximumResponseTokens` 300.
- Errors, on the Xcode 26.6 SDK that CI uses: `GenerationError.guardrailViolation` and `.refusal` are `.refused`;
  `.exceededContextWindowSize` is `.tooLong`; `.unsupportedLanguageOrLocale` is `.unavailable`; anything else is
  `.failed`. One function does this mapping. (Apple's newer SDK names these on `LanguageModelError`; move the one
  function when CI moves Xcode.)
- No prewarm. The story paints first; the model starts on the tap (artifact feature 12).

`AIDR/Story/Explain/FixtureExplainProvider.swift`, DEBUG only: replaces the on-device provider when
`DebugHooks.explainFixture` is set by the launch argument `-aidr.ui.explain <state>`. `DebugHooks` is internal to AIDRKit (`AIDRKit/Sources/AIDRKit/DebugHooks.swift`), so the accessor is `public` and DEBUG-gated, read from `UserDefaults` the way `AppStoreFixture.trendingRequested` is, state one of
`ready`, `preparing`, `unavailable`, `refused`, `wrong-language`. `ready` streams a fixed answer in the requested
language; `wrong-language` streams the other language's answer, so the chain's check is what the test sees. CI cannot
run the real model, so this is how the refused and unavailable states reach the CI screenshots.

### The later server tier (no code in this phase)

When the owner turns it on, `ServerExplainProvider` conforms to `ExplainProvider`, last in the chain.
Provenance gains `.server(provider: String)` and the card names the provider. Availability gains
`.needsConsent(provider:)` (a consent screen naming the provider, shown once, remembered) and `.limitReached`
(a daily cap per reader and in total, enforced on the Worker; artifact decision 1 suggests 10 a day each and 300 a
day in total). Every view switches over `ExplainAvailability` with no `default`, so adding the cases fails the build
until each screen handles them.

## Pipeline

Read `apps/web/ALGORITHM.md` sections 10 and 10e first. Both steps go after `tldr` and before `weekly`, are added
to `PIPELINE_STEPS` in `worker/ingest/mode.ts` (so `agent run --steps explain` works), and are not in
`FRESH_ITEM_CHAIN`.

### Step `explain` (new section 10f, `worker/explain/`)

- **Targets.** The item ids the current `tldr_snapshots` row cites (EN and VI bullets), at most 16, in bullet order:
  the set `RefreshJob.digestStoryIDs` saves on the phone.
- **Gate (cheap).** One `SELECT item_id, lang, input_hash, body, attempts, created_at FROM story_explain WHERE item_id IN (...)`.
  A (story, language) pair needs a call when it has no row, when its `input_hash` differs from the current one, or
  when `body` is NULL, `attempts` is under 3 and the row is older than 6 hours (`PAPER_RETRY_MS`). A language with
  no own title and summary gets no call and no row. Languages never fall back.
- **Calls.** One call per (story, language) on the TL;DR chain (`ANYROUTER_TLDR_MODEL`), at most 8 a run, inside the
  run's remaining budget. The EN call reads the EN title and summary only. The VI call reads the VI title and summary,
  with the EN ones as reference for names and numbers, and writes Vietnamese in the house style and glossary the
  paper step uses. Story text is fenced as untrusted data, as in `paperPrompt`. Expected volume is about 26 calls a
  day.
- **Store.** `parseStoryExplain` passes: write `body`. It rejects: write `body = NULL`, the reason, `attempts + 1`.
  `INSERT ... ON CONFLICT(item_id, lang) DO UPDATE`, so a replayed run converges to the same rows.
- **Dry run.** A dry run builds and parses but writes nothing; its preview lists each pair with its verdict, like
  `previewPaperOfDay`.
- **Changelog.** This is a new prompt, so the unit that adds it adds an EN and a VI entry to
  `apps/web/src/content/releases/algorithm.ts` in the same commit, drafted through `aidr-vi-translation` and
  `aidr-unslop`.

### Step `related` (new section 10g, `worker/related/`)

- **Targets.** Published stories with no `story_related_checked` row, published in the last 48 hours, at most 200 a run.
- **Candidates.** One read per run: published stories of the last 14 days (id, title, title_vi, source_id, url,
  category, tags, published_at), about 1,700 rows. No query per target.
- **Match (pure, `worker/related/match.ts`).** For a target T and a candidate C on a different audience-zone (ICT) day:
  - never C when it is T, merged into T, or `isTitleNearDuplicate` with T (that is a missed merge, not related news);
  - `same_company`: both headlines name the same organization (the official-source names `cluster-gate.ts` already
    reads through `officialSourceFor`, matched on `evidenceTokens`); `org` is that name;
  - `same_field`: same category and at least 2 shared tags;
  - `follow_up`: C is newer than T and shares an organization or at least 2 evidence tokens;
  - each pair is scored from those signals plus `titleSimilarity`. Below `RELATED_MIN_SCORE`, no row.
- **Both directions.** A new story T matched with an older C writes T onto C as `follow_up`, and C onto T with its own
  reason. An old story gains its follow-ups without being read again. At most 8 rows per story (drop the lowest).
- **Store.** Upsert rows, then insert T into `story_related_checked`, so a story with no match is read once.
- **Read.** The story route reads the best 4 rows whose `related_id` is still published, best score first.
- **Thresholds come from a gold file.** `worker/related/match.test.ts` pins 30 hand-labelled pairs from stored stories
  (10 related, 10 same-topic-only, 10 unrelated). `RELATED_MIN_SCORE` is the lowest value that passes none of the
  unrelated ones.
- **Changelog.** It reuses clustering rules and adds a pipeline step, so it adds an EN and VI `algorithm.ts` entry too.

Cost: about 26 LLM calls a day, a read of about 1,700 rows a run, a few hundred D1 row writes a day. In line with the
artifact (at most $0.15 a month for Explain, about $0.04 for More on this). Estimates, not measured.

## Language rules

- An answer is in the language of the column the reader is looking at (`textLang` in `StoryScreen`), whatever the
  app language. Chip labels, card labels and failure lines are in that language too.
- A story with no title and summary of its own in that language gets no chips: not English for a Vietnamese reader,
  not a translation on the fly.
- Prepared VI text is written in Vietnamese from the VI story text. It is not a translation of the EN explain.
- Every on-device sentence passes `LanguageCheck.matches` before it is shown. A failure shows "Can't explain this
  one." / "Không giải thích được tin này." and nothing of the answer.
- A related row uses `StoryDetail.headline` as every story row does today. Its reason label is in the reader's
  language: "Follow-up" / "Diễn biến mới", "Same field" / "Cùng lĩnh vực", "Also from {org}" / "Cũng từ {org}".
- All new strings live in one pure table, `ExplainCopy` in AIDRKit, keyed by `Lang`, in the inline style
  `StorySummary` uses. A unit test asserts every key has both languages and that no VI string equals its EN string.
  The VI strings go through `aidr-vi-translation` and `aidr-unslop` (the artifact marks its own as drafts).

## States

| State                                     | Explain                                                                                                                                           | More on this                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Fresh, online                             | Chips for every kind some provider can answer. Prepared answers at once; on-device streams a sentence at a time (all at once with Reduce Motion). | Up to 4 rows with reason and date. "See all" opens Search on the story's first tag, the path `StoryTags` uses.         |
| Stale (saved story, failed refresh)       | Prepared text from the saved story JSON; on-device answers from the cache or the model. Nothing waits on the network.                             | The saved rows.                                                                                                        |
| Offline                                   | Same as stale. Explain never needs a connection.                                                                                                  | Only rows whose story is in `ContentCache` or the saved feed, so no tap leads to a failed load. No row left: no block. |
| Empty                                     | Flag off, no own text, or no provider ready for any kind: the chip row is not drawn (no header, no placeholder).                                  | No rows: no block.                                                                                                     |
| Preparing (model downloading)             | Its chips are hidden. Never a dead button.                                                                                                        | n/a                                                                                                                    |
| Refused, wrong language, too long, failed | The card says "Can't explain this one." in `textLang`, with no partial text. The chip stays; a second tap retries.                                | n/a                                                                                                                    |

Every answer card shows its provenance ("Prepared by AI;DR" / "AI;DR soạn sẵn", "On this iPhone" / "Trên iPhone
này"), "May contain mistakes. Check the sources." / "Có thể có sai sót. Hãy xem nguồn.", a check (helped) and a flag
(report). The check logs `explain_feedback` (kind, provenance, helpful) through `AnalyticsEvent`. The flag posts
`{item_id, kind: "explain", lang, explain_kind, provenance}` to `/api/report`. Neither sends prompt or answer text (C6).

## Units

Each unit is one branch, committed with no PR, landed with `pnpm ship <branch>...`. Swift does not compile on this
host: an iOS unit pushes its branch and reads the `ios.yml` run (unit job, UI shards, archive). Web checks run
locally, narrowest first.

"After modes" marks work that must wait for `origin/feat/ios-fb-modes` to land on master. None of that branch's 25
files (`TodayView`, `TodayStore`, `TodayModel`, `ReaderPrefs`, `SettingsScreen`, `AppDriver`, `InteractionTests`,
`TodayJourneyTests`, `DESIGN.md` and the rest) is owned by a unit below except D1.

Order: W1 first. Then W2, W3 and W4 (W2 before W3: both edit `workflow.ts`, `mode.ts`, `ALGORITHM.md` and
`algorithm.ts`). I1 can start with W1. I2 after I1. I3 after I2 and W4. I4 after I3 and W3. R1 after I3 and W2.
D1 after modes.

### W1. Schema and types

- Files: `apps/web/migrations/0091_explain_related.sql`, `apps/web/src/lib/explain.ts` and `explain.test.ts`,
  `apps/web/worker/explain/parse.ts` if the parser lands there.
- Verify: `pnpm exec biome lint apps/web/src/lib/explain.ts apps/web/worker/explain && pnpm --filter @aidr/web test -- explain && pnpm --filter @aidr/web check-types`
- Done: the parser accepts one good EN and one good VI fixture and rejects one fixture per reject reason (EN text in
  the VI slot, a number not in the summary, a term not in the story, an over-long field, first person, a copy of the
  summary). The migration applies to local D1.

### W2. Explain step

- Files: `apps/web/worker/explain/{prompt,step}.ts` and tests, `apps/web/worker/workflow.ts` (after `tldr`),
  `apps/web/worker/ingest/mode.ts`, `apps/web/ALGORITHM.md` §10f, `apps/web/src/content/releases/algorithm.ts`
  (EN and VI entry), `apps/web/wrangler.toml` (`EXPLAIN_ENABLED = "0"` in `[vars]` and every env section that
  repeats vars).
- Verify: `pnpm --filter @aidr/web test -- explain workflow mode algorithm && pnpm --filter @aidr/web check-types`;
  after it deploys, `pnpm --filter @aidr/web agent run --steps tldr,explain --wait` (dry run, no writes) shows a
  verdict per pair.
- Done: with a fake LLM, the step calls once per missing (story, language), skips a language with no own text,
  retries a NULL row after 6 hours and stops at 3 attempts, runs again on a changed summary, and a replay writes the
  same rows. `algorithm.test.ts` passes.

### W3. Related step

- Files: `apps/web/worker/related/{match,step}.ts`, `match.test.ts` with the 30-pair gold file under
  `apps/web/worker/related/fixtures/`, `workflow.ts`, `mode.ts`, `ALGORITHM.md` §10g, `algorithm.ts` (EN and VI),
  `apps/web/scripts/review/related.ts` (prints the related lists of 30 stored stories, SELECT only).
- Verify: `pnpm --filter @aidr/web test -- related workflow mode algorithm && pnpm --filter @aidr/web check-types`
- Done: the gold test passes (no unrelated pair at or over `RELATED_MIN_SCORE`, no merged or near-duplicate pair at
  all, at least 8 of 10 related pairs kept). After deploy, `scripts/review/related.ts` on 30 stories shows no row
  from the same day and no row a reader would call unrelated (judged).

### W4. Story and feed JSON, explain reports

- Files: `apps/web/src/routes/api/story.$id.ts`, `apps/web/src/lib/story-queries.ts` (explain and related join the
  existing D1 batch), `apps/web/src/routes/api/feed.ts`, `apps/web/src/routes/api/report.ts`, a new
  `apps/web/worker/explain-reports.ts` (parse, rate limit and insert, shaped like `decideMediaReport`),
  `apps/web/src/routes/-api-contract.test.ts`, `-api-etag.test.ts`, `-story-errors.test.ts`,
  `apps/web/src/lib/analytics/events.ts` (allowlist `explain_feedback` with its three params, or `POST /api/e` drops
  it) and its test, and one line in ALGORITHM.md "iOS product analytics (`POST /api/e`)".
- Verify: `pnpm exec biome lint apps/web/src/routes/api apps/web/src/lib/story-queries.ts && pnpm --filter @aidr/web test -- api story report && pnpm --filter @aidr/web check-types`
- Done: the contract test pins `explain` (absent with the flag off, `{en, vi}` with nulls when on), `related` (0 to
  4, published only) and `features.explain`. The story read stays one D1 batch. A report body with answer text in it
  is rejected (400).

### I1. AIDRKit types, chain and checks

- Files: `apps/ios/AIDRKit/Sources/AIDRKit/{Explain,ExplainCache,LanguageCheck,ExplainCopy}.swift` (new),
  `Models.swift` (`Item.explain`, `Item.related`, `Feed.features`), `AnalyticsEvent.swift` (`explain_feedback`), `ExplainReport.swift` (new: `ExplainReporter`, shaped like
  `MediaReporter`, posting the report body above),
  `apps/ios/AIDRKitTests/{ExplainChainTests,LanguageCheckTests,ExplainCopyTests,ExplainReportTests}.swift` (new), `ModelTests.swift`,
  `AIDRKitTests/Fixtures/story.json` (add `explain` and `related`).
- Verify: push the branch, read the `ios.yml` unit job.
- Done: unit tests show the chain prefers prepared text, hides chips when the flag is false or only `.preparing` is
  offered, never builds a request in a language with no own text, ends a stream in the other language with
  `.wrongLanguage`, and answers a cache hit without calling a provider. A feed without `features` decodes with
  Explain off, and `features` is in `Feed`'s hand-written `CodingKeys` and `==`, so two feeds that differ only in the
  flag are not equal. The report request carries no answer text. `FeedDecodeBenchmarkTests` stays within budget.

### I2. On-device provider and the CI fixture provider

- Files: `apps/ios/AIDR/Story/Explain/{OnDeviceExplainProvider,FixtureExplainProvider,ExplainEnvironment}.swift`
  (new; the environment builds the chain once per launch), `apps/ios/AIDRKit/Sources/AIDRKit/DebugHooks.swift` (public `explainFixture`),
  `apps/ios/AppStore/checklist.md` (row 3.7 now says Foundation Models is in the build, with the source-22 checks),
  `apps/ios/AppStore/privacy.md` (row C6: its check also covers analytics and reports).
- Verify: push the branch, read the `ios.yml` unit job, the archive job (Release, iOS 18 deployment target) and the
  Release UI smoke job.
- Done: the Release archive builds with the iOS 18 deployment target, with every FoundationModels use behind
  `canImport` and `@available(iOS 26.0, *)`. With
  `-aidr.ui.explain refused` the chain ends in `.refused`; with `wrong-language` in `.wrongLanguage`. A Release build
  ignores the launch argument.

### I3. Explain on the story page

- Files: `apps/ios/AIDR/Story/StoryExplain.swift` (new: chips and answer), `apps/ios/AIDR/App/AIAnswerCard.swift`
  (new: the AI block, AI;DR yellow at 9% on paper with a hairline, provenance, warning, check and flag; Phase 3
  reuses it), `apps/ios/AIDR/Story/StoryScreen.swift` (one line after `StorySummary`, passing `textLang`),
  `apps/ios/AIDR/Settings/StorageSettingsScreen.swift` (clear also clears `ExplainCache`),
  `apps/ios/AIDRKit/Sources/AIDRKit/AppStoreFixture.swift` (prepared text on two fixture stories in EN and VI, and one
  story with EN text only), `apps/ios/AIDRUITests/ExplainJourneyTests.swift` (new).
- A helper `AppDriver` lacks goes in the test file. If it must go in `AppDriver.swift`, that part is after modes.
- Verify: push the branch, read the `ios.yml` UI shards and the `ios-screenshots` artifact.
- Done: CI screenshots, EN and VI, of: a prepared answer; an on-device answer (fixture `ready`); refused ("Can't
  explain this one"); unavailable (no chip row, story otherwise unchanged); wrong language (the failure line in the
  column's language, no text of the other language on screen); the EN-only story read in VI (no chips). A test
  asserts no Explain element exists when the fixture feed sends `features.explain: false`. Perf budgets unchanged:
  the story's first frame waits on no provider.

### I4. More on this on the story page

- Files: `apps/ios/AIDR/Story/StoryMoreOnThis.swift` (new; rows use `MetaLine` and `SourceMarkView` from Phase 0),
  `apps/ios/AIDR/Story/StoryScreen.swift` (one line after `actions`, before `StoryReadNext`), `AppStoreFixture.swift`
  (related rows on two stories, one pointing at a story the fixture does not serve), `ExplainJourneyTests.swift`.
- Verify: as I3.
- Done: CI screenshots EN and VI of the block; a test taps a row and lands on that story; with `AIDR_OFFLINE=1` the
  row whose story is not saved is gone, and a story with no saved related story shows no block.

### R1. Review, then turn Explain on

- Files: `apps/web/scripts/review/explain.ts` (new, modeled on `digest.ts`: reads `story_explain` rows and their
  stories, SELECT only, or a JSON file of on-device answers), `.agents/skills/aidr-explain-review/SKILL.md` (new
  rubric, listed in `.agents/skills/README.md`), a DEBUG-only eval mode in `ExplainEnvironment.swift`
  (`-aidr.explain.eval <ids.json>` runs the on-device provider over the given stories and writes the answers to the
  app's Documents folder), then `EXPLAIN_ENABLED = "1"` in `apps/web/wrangler.toml`.
- Rubric, 10 points per language, run on 30 stories:

  | Row        | Pts | Rule                                                                               | How    |
  | ---------- | --- | ---------------------------------------------------------------------------------- | ------ |
  | present    | 1   | every story with own text in that language has all three fields                    | Auto   |
  | length     | 1   | within `EXPLAIN_FIELD_MAX`                                                         | Auto   |
  | language   | 1   | `looksVietnamese` matches the language in every field                              | Auto   |
  | numbers    | 1   | no unsourced number                                                                | Auto   |
  | terms      | 1   | every term is in the story's own text                                              | Auto   |
  | voice      | 1   | no first person, URL, emoji or advice                                              | Auto   |
  | not a copy | 1   | `simple` is not the summary again                                                  | Auto   |
  | accuracy   | 1   | says nothing the story does not, besides a plain definition                        | Judged |
  | plain      | 1   | `simple` reads for a non-expert; `why` gives a consequence, not the headline again | Judged |
  | natural    | 1   | EN plain English; VI house style, no translationese (`aidr-unslop`)                | Judged |

  An auto row earns its point only when all 30 stories pass. A judged row earns 1, 0.5 with one bad story, else 0.
- Verify: `pnpm --filter @aidr/web exec tsx scripts/review/explain.ts --stories 30 --lang en` and `--lang vi`; for
  on-device answers, the same script with `--fixture <answers.json> --provenance on_device`.
- Done (the artifact's bar): 8/10 or more for EN and for VI on 30 stored stories, prepared text, with the language
  row full in both, which is "no answer in the wrong language". The on-device answers are scored the same way on an
  Apple Intelligence device: EN on iOS 26 or later, VI on iOS 27 or later. If on-device VI scores under 8, ship with
  on-device VI off (a constant in `OnDeviceExplainProvider` that makes Vietnamese `.unavailable`), prepared VI still
  on, and say so in the release notes. Then flip the flag. The refused and unavailable states are the I3 screenshots.
- The review is run by a session that did not write the prompt, as `aidr-digest-review` asks.

### D1. Design notes (after modes)

- Files: `apps/ios/DESIGN.md` (Explain chips, the AI card, More on this, the states, the provider order).
- Verify: read the diff against this spec.
- Done: DESIGN.md names the same states and provider order as this spec.

## Shipping

- W1 to W4 deploy through the master push (`deploy-web.yml`). The migration must be on remote D1 first.
- The iOS units reach testers through the `chore(ios): release 0.1.x` PR, merged when I3 and I4 are green and R1 has
  flipped the flag. Never the website release PR.
- After the flag flips: the aidr-release flow (release page and film). The App Store review notes say Explain shows
  for brief stories on any iPhone and on-device Explain needs Apple Intelligence, with a screen recording.

## Owner-only

- Apply the new migration to remote D1 and the deploy that follows (CI deploys on the master push).
- Score on-device answers on an iPhone 15 Pro or later with Apple Intelligence on (EN on iOS 26, VI on iOS 27), or on
  a Mac where the Simulator uses the Mac's model (inferred, check once). No CI runner can run the model.
- Turning on `EXPLAIN_ENABLED` needs no owner step once R1 passes.
- Not needed for this phase: the Small Business Program enrolment and the Private Cloud Compute entitlement (Phase 3,
  decision 2; worth requesting now since Apple's timing is not ours), and the AnyRouter tier's provider, cap and
  consent copy (later).

## Not checked

- On-device answer quality in either language. Nothing is measured yet; R1 measures it.
- Whether `supportsLocale` returns true for Vietnamese on iOS 26. The artifact says Vietnamese is supported from iOS 27.
- Whether Foundation Models runs in the Simulator on a GitHub macOS runner. Assumed not; the fixture provider covers CI.
- The related thresholds. Set by the gold file in W3, not guessed here.
- Whether App Review counts prepared Explain text as AI content needing the age-rating answers again. The artifact
  ties that to Ask.

# Personalization: more topics, an interview, and a feed that learns

Status (2026-12-14, chore/plans-sweep): PARTIAL. Web and iOS learning shipped (P1, T1, L1, W1, W2, I1, I2); the taste events are defined but nothing calls them yet (sweep); the topic re-measure and two web signals are open.

Item status (2026-12-14):

- DONE: P1 theme tags: d19b6da2 (merged da675d04); `score.ts:68`; `algorithm.ts` entry at line 93.
- DONE: T1 17 topics and coverage script: `interests.json` (17 interests, 6 roles), `scripts/topic-coverage.ts`, 3fbe401a.
- DONE: L1 taste core: 1c9c36a0, `src/lib/taste.ts`.
- DONE: W1 web learns and reorders: 2b75f004, `taste-store.ts`, e1b690a5.
- DONE: W2 web interview: 4c0e9547, `components/topics/TasteTest.tsx`.
- DONE: I1 iOS taste kit: e03f4d4b, `Taste.swift`, `TasteCopy.swift`.
- DONE: I2 iOS interview: c5801b3b, `TasteTest.swift`, `LearnedTaste.swift`, `TasteJourneyTests.swift`.
- PARTIAL: A1 two enum-only taste events: `interview` and `taste_signal` are defined on both lists (18cf1f16, sweep); no call site sends them yet.
- OPEN: X1 re-measure waiting topics: due about 2026-12-27; re-run `scripts/topic-coverage.ts`.
- OPEN: Web 15-second read signal and bundle/CSS budget check: listed "not built"; the budget check needs a build.
- OWNER-ONLY: Decision 2: retire or keep the `news` and `marketing` topics.
- OWNER-ONLY: Decision 5b: retire or revive feat/ios-prefs-sync; needs the App Privacy label decision; its migration takes the next free number at merge time.

Written as: design plus build, 2026-12-12. Checked against `origin/master` `5b44737a`.

Owner's words, in order:

- "research to adding more topic for user to pick, also making nice screen for interview to pick for customization"
- "more smart like quick interview with quick asking them like or hide some real today content to get to know their inside and interesting on what content, also keep learn from their interesting via link and hide this content action during using the app overtime"

Goal: AI;DR learns what each reader cares about and shapes their reading around it. The shared edition and the brief stay the same for everyone.

The smallest change that meets it: five more topics in the one shared table, one small taste profile kept on the device, one pure function that turns the profile into three tiers of the published order, and one interview screen that fills the profile from eight of today's real stories. No server change for readers, no migration, no account.

## 1. Decisions in short

| #   | Decision                                                                                                                                                 | Why                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Five new topics: AI safety, Security, China and geopolitics, Data centers and energy, Science and math. 12 becomes 17.                                   | Each has a median of 2 or more stories a day over 19 days and at most 2 empty days (section 2).                                         |
| 2   | Image video and music, Robotics, Jobs, Health, Education, Vietnam and Consumer devices wait.                                                             | Under 2 a day, or empty on 5 to 17 of 19 days. The scorer learns their theme tags first (unit P1), then measure again.                  |
| 3   | `news` (Media) and `marketing` stay, flagged.                                                                                                            | 5 stories each in 19 days. Removing a feature needs the owner (decision 2 in section 9).                                                |
| 4   | One taste profile for each device: decayed weights by topic, tag and source, plus hidden story ids.                                                      | Tags already carry entities (nvidia, anthropic, openai), so entity taste costs no new data.                                             |
| 5   | The profile only reorders, on the device. Three tiers of the published order: more, neutral, less.                                                       | The home HTML and `/api/feed` are cached for everyone. A list in published order inside each tier can be explained and does not jitter. |
| 6   | Guards against a bubble: the first 3 stories of a day never move, every 5th slot in the "more" run is a neutral story, and "less" never removes a story. | Section 5.4.                                                                                                                            |
| 7   | The interview is 8 real stories from today, Like, Hide or Skip, then one editable summary. Skippable, and redo from Settings.                            | Owner's second sentence.                                                                                                                |
| 8   | Nothing is synced or sent. No analytics event carries a story, topic, tag or source.                                                                     | The App Store label and the privacy page do not change (section 6).                                                                     |
| 9   | The brief, the TL;DR, email, Telegram, Facebook and push stay as they are.                                                                               | One edition for everyone.                                                                                                               |

## 2. Topic coverage, measured

Source: `GET https://aidr.today/api/feed?days=4` and `&before=<date>` pages, 2026-11-24 to 2026-12-12, 19 days, 1782 published stories (measured). A story matches a topic by the rule in `apps/web/src/lib/interests.json`: category, tag, or English title pattern. 2026-12-12 is a part day (46 stories). The same count reruns with `apps/web/scripts/topic-coverage.ts` (unit T1).

### 2.1 The 12 topics on master

| Topic         | Stories | Share | Median a day | Empty days of 19 |
| ------------- | ------- | ----- | ------------ | ---------------- |
| `papers`      | 397     | 22.3% | 24           | 0                |
| `models`      | 188     | 10.5% | 11           | 0                |
| `agents`      | 256     | 14.4% | 13           | 0                |
| `products`    | 89      | 5%    | 4            | 2                |
| `openSource`  | 136     | 7.6%  | 7            | 0                |
| `chips`       | 145     | 8.1%  | 8            | 0                |
| `business`    | 322     | 18.1% | 15           | 0                |
| `policy`      | 315     | 17.7% | 12           | 0                |
| `engineering` | 416     | 23.3% | 22           | 0                |
| `finance`     | 99      | 5.6%  | 4            | 0                |
| `news`        | 5       | 0.3%  | 0            | 16               |
| `marketing`   | 5       | 0.3%  | 0            | 15               |

- Every story matches at least one topic, because the category rules cover all 14 live categories. A story matches 1.33 topics on average.
- `news` and `marketing` are empty on 15 and 16 of 19 days. A reader who picks only one of them and turns on "Only my topics" sees an empty feed most days.
- Tags are sparse and head-heavy: 299 distinct tags, and 12 of them carry most of the volume (llm 431, regulation 341, agent 311, nvidia 286, safety 241, anthropic 186, open-source 181, openai 173, funding 154, devtools 139, google 127, inference 112). 55 stories have no tag.
- 67 of the stories have a Vietnamese source title. Title patterns are English, so they miss those. The category and tag rules still apply.

### 2.2 Candidates

| Candidate     | Stories | Share | Median a day | Empty days of 19 | Verdict                                |
| ------------- | ------- | ----- | ------------ | ---------------- | -------------------------------------- |
| `safety`      | 259     | 14.5% | 13           | 0                | add                                    |
| `security`    | 88      | 4.9%  | 4            | 1                | add with a tighter pattern             |
| `robotics`    | 28      | 1.6%  | 1            | 5                | wait                                   |
| `health`      | 19      | 1.1%  | 1            | 7                | wait                                   |
| `creative`    | 47      | 2.6%  | 2            | 2                | wait, fails with the tight pattern     |
| `work`        | 30      | 1.7%  | 1            | 2                | wait, pattern is noisy                 |
| `science`     | 47      | 2.6%  | 2            | 1                | add                                    |
| `education`   | 6       | 0.3%  | 0            | 14               | no volume                              |
| `vietnam`     | 3       | 0.2%  | 0            | 17               | no volume                              |
| `geopolitics` | 128     | 7.2%  | 5            | 0                | add                                    |
| `energy`      | 56      | 3.1%  | 2            | 1                | add with a tighter pattern             |
| `consumer`    | 21      | 1.2%  | 1            | 8                | wait                                   |
| `coding`      | 200     | 11.2% | 10           | 0                | no, 93% of it is inside AI engineering |

The bar: a median of 2 a day and at most 2 empty days in 19. Precision was read by hand on 10 to 14 title-only matches for each added topic: security, geopolitics, energy and robotics read clean; science had 1 off-topic row (a "top-cited scientists" story), which a boost can live with. "Work" matched job ads and a hearing transcript, so it waits. The first patterns for security, energy and creative were too loose (bare "security" caught "national security", bare "energy" caught paper titles, "games" and "creators" caught GPU supply stories). The table above shows the loose patterns. With the patterns that ship:

| Topic         | Stories | Share | Median a day | Empty days of 19 |
| ------------- | ------- | ----- | ------------ | ---------------- |
| `safety`      | 258     | 14.5% | 13           | 0                |
| `security`    | 60      | 3.4%  | 3            | 1                |
| `geopolitics` | 124     | 7%    | 6            | 1                |
| `energy`      | 49      | 2.7%  | 2            | 1                |
| `creative`    | 34      | 1.9%  | 1            | 4                |
| `science`     | 44      | 2.5%  | 2            | 2                |

Creative falls to a median of 1 with 4 empty days, so it waits for the scorer's `image-generation`, `video-generation` and `music` tags (unit P1). Safety is 245 of 259 by tag, the cleanest signal in the feed.

Entities by tag or title, for the learning model, not for the picker: nvidia 294 (15 a day), anthropic 209, openai 186, google 139, amazon 52, meta 42, microsoft 30, deepseek 18, apple 15, xai 13.

### 2.3 The new set

Ids are appended, so stored choices keep working. English and Vietnamese are written separately.

| Id            | English               | Vietnamese                | Blurb EN                       | Blurb VI                           | SF Symbol                | Matches                                                     |
| ------------- | --------------------- | ------------------------- | ------------------------------ | ---------------------------------- | ------------------------ | ----------------------------------------------------------- |
| `safety`      | AI safety             | An toàn AI                | Alignment, misuse, guardrails  | Alignment, lạm dụng, rào chắn      | `shield.lefthalf.filled` | tags safety, alignment, interpretability, governance; title |
| `security`    | Security              | Bảo mật                   | Hacks, bugs, cyber defense     | Tấn công mạng, lỗ hổng             | `lock.shield`            | tags security, cyberattack, encryption; title               |
| `geopolitics` | China & geopolitics   | Trung Quốc, địa chính trị | Export controls, the chip race | Kiểm soát xuất khẩu, cuộc đua chip | `globe.asia.australia`   | tags china, export-controls, smuggling, taiwan; title       |
| `energy`      | Data centers & energy | Trung tâm dữ liệu, điện   | Power, build-outs, cooling     | Nguồn điện, xây mới, làm mát       | `bolt`                   | tags data-center, energy; title                             |
| `science`     | Science & math        | Khoa học, toán            | Proofs, discoveries, climate   | Chứng minh, khám phá, khí hậu      | `atom`                   | tags science, alphafold, physics, math, climate; title      |

The exact tag lists and patterns live in the JSON. The iPhone today has 8 topics matched by category only. Lane `desk/local-issue-loop--topics-ios` brings the 12-topic table with tags, title patterns and `InterestTableTests`. Unit T1 takes that table and extends it to 17, so the phone and the web read the same rule.

## 3. Data shapes

One module on the web, `apps/web/src/lib/taste.ts`, and one in the kit, `apps/ios/AIDRKit/Sources/AIDRKit/Taste.swift`. Both are pure. Both run the cases in `apps/web/src/lib/fixtures/taste-cases.json`, so the two cannot drift.

```ts
/** "t:chips" a topic, "g:nvidia" a tag, "s:techmeme" a source. */
export type TasteKey = string;

/** v is the weight on day `day` (days since the epoch, UTC). Decay is applied on read. */
export interface TasteWeight {
  v: number;
  day: number;
}

export interface TasteProfile {
  version: 1;
  weights: Record<TasteKey, TasteWeight>; // at most 200 keys
  hidden: string[]; // story ids, newest first, at most 500
  interviewedDay: number | null;
}

export type TasteSignal =
  | "like"
  | "unlike" // the heart, the interview's Like
  | "hide"
  | "unhide" // hide this story
  | "less" // show less like this
  | "open" // Read original
  | "read"; // stayed 15 s on the story

export const TASTE = {
  delta: {
    like: 3,
    unlike: -3,
    hide: -2,
    unhide: 2,
    less: -4,
    open: 1,
    read: 0.5,
  },
  share: { t: 1, g: 0.5, s: 0.1 }, // how much of a delta each kind of key takes
  halfLifeDays: 30,
  clamp: 8,
  threshold: 2.5, // |affinity| at which a story changes tier
  exploreEvery: 5,
  maxKeys: 200,
  maxHidden: 500,
} as const;

export type Tier = "more" | "neutral" | "less";

export type Reason =
  | { kind: "top" } // one of the first 3, same for everyone
  | { kind: "picked"; topic: InterestId } // a topic the reader follows
  | { kind: "learned"; key: TasteKey; tier: "more" | "less" }
  | { kind: "explore" } // a neutral story in a "more" slot
  | { kind: "rank" }; // the published order

export function applySignal(
  p: TasteProfile,
  item: Matchable,
  signal: TasteSignal,
  day: number
): TasteProfile;
export function affinity(
  p: TasteProfile,
  item: Matchable,
  day: number
): { value: number; key: TasteKey | null };
export function tierOf(
  item,
  choice: TopicChoice,
  p: TasteProfile,
  day: number
): { tier: Tier; reason: Reason };
export function orderDays(
  days: DayGroup[],
  choice: TopicChoice,
  p: TasteProfile,
  day: number
): DayGroup[];
export function interviewDeck(
  days: DayGroup[],
  lang: Lang,
  size?: number
): FeedItem[];
export function interviewRead(
  answers: readonly { item: FeedItem; answer: "like" | "hide" | "skip" }[]
): { more: InterestId[]; less: InterestId[] };
export function applyInterview(
  p,
  choice,
  read,
  answers,
  day
): { profile: TasteProfile; interests: InterestId[] };
```

Storage: `localStorage["news_taste"]` on the web and `UserDefaults["aidr.taste"]` (JSON) on the iPhone. A separate key from `news_prefs` and `aidr.prefs`, so Reset is one delete and a later prefs sync does not carry it by accident. A stored value that does not parse reads as an empty profile.

Why one `weights` map and not three: the reducer, the decay, the cap and "why" all treat a key the same way. The prefix is the only branch.

## 4. The interview

### 4.1 The deck

`interviewDeck` picks 8 stories (6 at least, 10 at most) with no model call and no request, from the feed the client already has.

1. Take today's stories. With fewer than 12, add yesterday's.
2. Keep stories that have a title and a summary in the reader's language. A Vietnamese reader never gets an English card.
3. Walk the topics by today's volume, largest first. For each, take the highest-ranked unused story on it. At most 2 cards from one source.
4. Stop at 8. If fewer than 6 qualify, the interview is not offered that day and the topic picker shows as before.

The deck is a function of the day and the language, so a test can pin it and two readers can compare notes.

### 4.2 The screen

- One card at a time: topic chip, title, the short summary, source name. A stack edge hints at the cards behind.
- Three actions, always as buttons: Hide (left), Skip (middle, quiet), Like (right). On the phone a drag left or right does the same as the buttons. On the web the arrow keys do. The buttons are the accessible path, the swipe is a shortcut.
- Progress as "3 of 8". Close is always there and saves nothing.
- Reduce Motion: cards cross-fade, no fling.
- Copy: title "Quick taste test" / "Thử gu nhanh". Lead "Eight stories from today. Like the ones you'd read, hide the ones you wouldn't." / "Tám tin hôm nay. Thích tin bạn sẽ đọc, ẩn tin bạn sẽ bỏ qua."

### 4.3 What it learned

After the last card, one screen:

- Title "Here's my read on you" / "Mình đoán gu của bạn thế này".
- A sentence built from the answers: "You lean toward Chips & infra and AI safety. Policy & law, not so much." / "Bạn nghiêng về Chip và hạ tầng, An toàn AI. Chính sách, pháp lý thì ít thôi."
- Two rows of chips, "More of" and "Less of". Tapping a chip removes it. "Add topics" opens the picker that exists.
- "Looks right" saves. "Start over" deals the deck again.
- With no Like and no Hide: "I couldn't read you yet." / "Mình chưa đoán được gu của bạn." and the topic picker.

`interviewRead`: a topic goes to "more" when it has more likes than hides, to "less" when it has hides and no like. Saving follows the kept "more" topics (added to the reader's choice, never replacing it), and adds the Like and Hide deltas of each card to its topics, tags and source. A kept "less" topic is pushed to −4. A topic the reader removed from the read is forgotten. Interview hides teach but do not hide the story from the feed.

### 4.4 Where it lives

| Surface | First run                                                                                        | Redo                                       |
| ------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| iPhone  | Onboarding, the interests step: "Take the taste test" above the tiles. Skipping keeps the tiles. | Settings, Interests: "Redo the taste test" |
| Web     | The topics prompt on the home page gains "Or take a 30-second taste test"                        | Customize, Topics: "Redo the taste test"   |

## 5. Learning over time

### 5.1 Signals

| Signal              | Where                                                                 | Delta                                                                              |
| ------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Like                | iPhone heart (exists), interview                                      | +3, and −3 when taken back                                                         |
| Show less like this | story menu on both                                                    | −4                                                                                 |
| Hide this story     | story menu on both                                                    | −2, and the story leaves the lists. Undo for 5 s, and "Hidden stories" in settings |
| Read original       | `source_click` on the web, `read_original` on the iPhone (both exist) | +1                                                                                 |
| Read-through        | 15 s on an open story                                                 | +0.5                                                                               |

Each delta lands on the story's topics (full), its tags (half) and its source (a tenth, because techmeme or hn carry every subject). A weight halves every 30 days, is clamped to ±8, and the map keeps the 200 strongest keys.

### 5.2 From weights to a tier

`affinity` is the strongest positive key plus the strongest negative key of the story, after decay. One key decides, so "why" can name it.

- affinity ≤ −2.5: **less**. This beats a followed topic: "less Nvidia" is narrower and newer than "I follow Chips".
- else a followed topic, or affinity ≥ 2.5: **more**.
- else **neutral**.

One Like moves a topic to "more" for about 8 days and then lets go unless it happens again. One Hide alone moves nothing. Two do.

### 5.3 The order

For each day: the first 3 stay. Then the "more" stories, with every 5th slot given to the next neutral story. Then the rest of the neutral stories. Then "less". Each tier keeps the published order. Hidden stories are left out. With an empty profile and no topics the day is unchanged. With topics and an empty profile the only change from today is the explore slot.

"Only my topics" still filters by the followed topics alone. Learned weights never remove a story.

### 5.4 Against a bubble

- The top 3 of every day are the same for every reader.
- One slot in five in the "more" run is from outside the reader's taste, marked as such in "why".
- "Less" is a place lower on the page, not a removal.
- Weights decay, so a week of chip news does not own the feed in March.
- The brief and every channel are untouched.

### 5.5 Why am I seeing this

The story menu gets "Why this story?". It shows one line from `Reason`:

| Reason        | English                                               | Vietnamese                                             |
| ------------- | ----------------------------------------------------- | ------------------------------------------------------ |
| top           | A top story today. Everyone sees it here.             | Tin đầu hôm nay. Ai cũng thấy ở vị trí này.            |
| picked        | You follow {topic}.                                   | Bạn theo dõi {topic}.                                  |
| learned, more | You've liked or opened stories on {name}.             | Bạn hay thích hoặc mở tin về {name}.                   |
| learned, less | Lower down because you asked for less on {name}.      | Xếp thấp hơn vì bạn muốn bớt tin về {name}.            |
| explore       | From outside your topics, so you don't miss the rest. | Ngoài chủ đề của bạn, để bạn không bỏ lỡ phần còn lại. |
| rank          | In today's order.                                     | Theo thứ tự hôm nay.                                   |

Under it: "Show less like this" and a link to the topics screen.

### 5.6 Reset

"Reset what AI;DR learned" in Customize (web) and Settings, Interests (iPhone) deletes the profile key. Followed topics stay, because the reader chose those by hand. "Hidden stories" lists hides with Unhide.

## 6. Privacy and sync

- v1 stores the profile on the device only. Nothing about a story, topic, tag or source leaves it. The App Store privacy label and `/privacy` do not change. One sentence is added to both for clarity: "What you like, hide or open stays on this device."
- Sync is not in v1. Followed topics and learned weights both stay on the device. The weights are derived and rebuild in a week of reading.
- If the owner wants weights to follow an account, it is one more key in `user_prefs`. The cost: the label gains "Usage Data, Product Interaction, linked to you", and `/privacy` needs a paragraph. Not recommended until someone asks for it.
- `feat/ios-prefs-sync` (commits `4656b930` and `c0513ce1`, 2026-12-12) is the account sync lane: `user_prefs` table, `GET/PUT /api/me/prefs`, a field-by-field merge on the phone. It is stale against master in about 20 iOS files and its migration `0091_user_prefs.sql` collides with master's 0091 to 0094. Verdict for this plan: server sync does not earn its place here. Nothing in units P1 to I2 needs it, the learned profile is deliberately outside `aidr.prefs` so it would not ride that sync anyway, and the lane changes the App Privacy label ("Other Data, linked to you, App Functionality"), which is the owner's call. Nothing from it is ported into these units. Recommendation to the lead: retire the branch and keep the two commit ids. If the owner later wants topics, timeline and summary length to follow an account, revive it as its own lane on current master with the migration renumbered to 0095 or later. Its second commit matters then: a build that does not know a topic id must send it back unchanged, and this plan adds five ids.
- Analytics stays enum-only. Later unit A1 adds `interview { step: start | done | skip }` and `taste_signal { kind }`, with no story, topic or tag.

## 7. Alternatives

|                                 | A. Tiers on the device (recommended) | B. Profile on the server, feed ranked for each reader | C. Interview sets topics, no learning |
| ------------------------------- | ------------------------------------ | ----------------------------------------------------- | ------------------------------------- |
| What learns                     | Weights by topic, tag, source        | The same, plus what other readers do                  | Nothing after the interview           |
| Needs an account                | No                                   | Yes                                                   | No                                    |
| Feed cache                      | Kept. One feed for all               | Lost. One query for each reader                       | Kept                                  |
| Privacy label                   | No change                            | Usage data linked to identity                         | No change                             |
| Cross-device                    | No                                   | Yes                                                   | No                                    |
| Explainable                     | One key names the reason             | Harder                                                | Trivial                               |
| Meets "keep learn ... overtime" | Yes                                  | Yes                                                   | No                                    |
| Size                            | 0 migrations, 7 units                | 2 migrations, a ranking path, about 12 units          | 3 units                               |

A is the recommendation. It meets both sentences, changes no server path a reader hits, and can be dropped by deleting one key. B is the path if readers ask for cross-device taste. C is the fallback if the owner finds learned ordering too much. It is A without units L1, W1 and I2's signals.

Inside A, two ways to order were weighed. A score that shifts each story a few places gives finer control but jitters as weights move, and no reader can say why a story is 7th. Tiers in published order were chosen.

## 8. Units

Each unit is one branch and one commit with tests that fail before it. A unit that needs another is stacked on it, and the lead ships them in order. Units that share no file branch from `origin/master`.

| #   | Unit                                                                                                                                                                                                                                                        | Branch               | Base   | Files                                                                                                                                                                             | Verify                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| P1  | The scorer knows the theme tags the waiting topics need (security, healthcare, jobs, energy, data-center, export-controls, image-generation, video-generation, music, science, education). Prompt change, so it carries the EN and VI `algorithm.ts` entry. | `feat/tag-themes`    | master | `apps/web/worker/llm/score.ts` and test, `apps/web/ALGORITHM.md`, `apps/web/src/content/releases/algorithm.ts`                                                                    | vitest score and algorithm, biome, check-types                 |
| T1  | 17 topics on the web and the iPhone, and the coverage script.                                                                                                                                                                                               | `feat/topics-v3`     | master | `interests.json`, `interests.ts`, `interests.test.ts`, `apps/web/scripts/topic-coverage.ts`, `ReaderInterest.swift`, `InterestTableTests.swift`, the files of the topics-ios lane | vitest interests, biome, check-types, `ios.yml`                |
| L1  | The taste module and its shared cases.                                                                                                                                                                                                                      | `feat/taste-core`    | master | `apps/web/src/lib/taste.ts`, `taste.test.ts`, `fixtures/taste-cases.json`                                                                                                         | vitest taste, biome, check-types                               |
| W1  | Web learns and reorders: storage, hide, show less, the open signal, why, reset, hidden list. `personalizeDays` callers move to `orderDays` and it is deleted.                                                                                               | `feat/taste-web`     | L1     | `taste-store.ts`, `FeedDays.tsx`, the story row menu, `Customize.tsx`, tests                                                                                                      | vitest, biome, check-types. After landing: `verify-aidr drive` |
| W2  | Web interview.                                                                                                                                                                                                                                              | `feat/interview-web` | W1     | `components/topics/TasteTest.tsx` and test, `TopicsPrompt.tsx`, `Customize.tsx`                                                                                                   | the same                                                       |
| I1  | Kit: `Taste.swift` on the shared cases, `TasteStore`, `Personalize.order` by tier.                                                                                                                                                                          | `feat/ios-taste-kit` | T1     | `Taste.swift`, `TasteTests.swift`, `ReaderInterest.swift`                                                                                                                         | `ios.yml`                                                      |
| I2  | App: the interview in onboarding and Settings, Show less, Hide, Why, Reset, DESIGN.md, privacy.md.                                                                                                                                                          | `feat/ios-interview` | I1     | `apps/ios/AIDR/Onboarding/TasteTest.swift`, `OnboardingFlow.swift`, `InterestsSettingsScreen.swift`, `StoryActions.swift`, journeys                                               | `ios.yml`, then `verify-aidr-ios drive` from the main session  |
| A1  | Later. The two enum-only events on both lists. Waits for the other lanes that edit `events.ts`.                                                                                                                                                             |                      |        |                                                                                                                                                                                   |                                                                |
| X1  | Later. Measure the waiting topics again two weeks after P1 ships and add those that pass.                                                                                                                                                                   |                      |        |                                                                                                                                                                                   |                                                                |

No migration. 0095 stays free.

Done when:

- A new reader can answer 8 cards and see a feed whose order reflects the answers, with the top 3 unchanged.
- A Like, a Hide, a "show less" and a Read original each change a weight, and the weight fades.
- "Why this story?" names the topic, tag or source that decided, in the reader's language.
- Reset returns the feed to the topic-only order.
- The same case file passes in vitest and in the kit tests.

## 9. Owner decisions

| #   | Choice                                                                                  | Recommended                                                                                                      |
| --- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1   | Shape A, B or C                                                                         | A                                                                                                                |
| 2   | Retire `news` (Media) and `marketing`, 5 stories each in 19 days                        | Retire both, or keep them out of the picker until they reach 2 a day. Not done here.                             |
| 3   | Add Robotics now at 1 a day because readers expect it                                   | Wait for P1 and the second measure                                                                               |
| 4   | Learned "less" beats a followed topic                                                   | Yes                                                                                                              |
| 5   | Sync learned weights to an account                                                      | No in v1                                                                                                         |
| 5b  | Account sync of reader prefs (`feat/ios-prefs-sync`): revive as its own lane, or retire | Retire the stale branch now. Revive on current master only with the owner's yes to the App Privacy label change. |
| 6   | The interview as an onboarding step of its own, or an option on the interests step      | An option. Onboarding is already four steps.                                                                     |
| 7   | Web gets a Like that is local, beside the signed-in vote                                | Not in v1. The web learns from Hide, Show less and Read original.                                                |

## 10. Built on 2026-12-12

Nothing is merged or deployed. iOS runs were queued when this was written and none had finished.

| Unit | Branch               | Commit     | Base              | Checked                                                                                                                                                         |
| ---- | -------------------- | ---------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1   | `feat/tag-themes`    | `d19b6da2` | master `5b44737a` | vitest 177 passed in 2 files, biome, check-types                                                                                                                |
| T1   | `feat/topics-v3`     | `40d40e7b` | master `5b44737a` | vitest 45 passed (11 failed before the change), 114 passed in 7 related files, biome, check-types, the coverage script on the live feed. iOS run 48941330376    |
| L1   | `feat/taste-core`    | `9168a701` | master `fe8a8866` | vitest 33 passed, biome, check-types                                                                                                                            |
| W1   | `feat/taste-web`     | `19bbf6ce` | L1                | vitest 324 passed in 28 files, biome, check-types                                                                                                               |
| W2   | `feat/interview-web` | `ff0c87ea` | W1                | vitest 70 passed in 4 files, biome, check-types. Whole web suite: 7,917 passed, 1 failed in the base (`llm-reader-data-callers`, fixed on master by `1462a32f`) |
| I1   | `feat/ios-taste-kit` | `e03f4d4b` | T1                | not compiled here. iOS runs 48942066694 and 48942067277                                                                                                         |
| I2   | `feat/ios-interview` | `c5801b3b` | I1                | not compiled here. iOS runs 48943940591 and 48943937733                                                                                                         |

Ship order: P1, T1, L1, W1, W2, then I1 and I2 once their runs are green. Not built: A1 (events), X1 (second measure), the 15-second read signal on the web, a local Like on the web, and the bundle and CSS budget check, which needs one build after the merge.

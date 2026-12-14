# Paper analyzer redesign

Status (2026-12-14, ecb98a80): IN FLIGHT. Design and prototype; build units 1 and 3+ in progress (branch feat/paper-deck-unit1); unit 2 trend score is on master (f56a3ddc).

Written as: design and a throwaway prototype, written 2026-12-14. Nothing under `apps/` changed. The prototype is in `proto/` next to this file and is not shippable code. Open `proto/index.html` in a browser, no server needed. Its deck is the Universal Brain Model, written by hand from the paper PDF, the repo README, the paperswithcode.co record and the senior author's X post. The five scores on slide 5 were checked against a render of the paper's figure 1.

Goal: one dossier per paper built from many sources, a trending rank linked to new models and techniques, paper search, and each paper explained as a swipeable 7-slide deck with click-to-expand terms, flash cards and the authors' own video. It ships on aidr.today and the iPhone app, in English and Vietnamese.

## 1. What changes for a reader

- Today a reader gets one paper a day, explained from its abstract as six text fields and one diagram.
- After this, `/papers` is a ranked list of the papers people are discussing, with search and filters. Each paper says why it is trending.
- A paper page is a deck of 5 to 7 slides. Each slide has one diagram, one idea line and one takeaway line.
- An underlined term opens a short definition with its own small diagram. The same terms are the flash cards.
- When the authors posted a video, it plays on the page with their name and a link to the post.
- The paper of the day stays. It becomes the top-ranked paper of its window, shown with the same deck.

## 2. Facts the design rests on

All measured on 2026-12-14. The per-paper probe is in `../paper-source-probe/REPORT.md` (10 papers: 9 arXiv and the Universal Brain Model).

| Fact                                                                                                                                                                                                                                                              | Evidence                            | Consequence                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Hugging Face `/api/papers/{id}` covers 9 of 9 arXiv papers: abstract, `ai_summary` and keywords (5 of 9), `githubRepo` and stars, `projectPage`, `mediaUrls` with mp4, gif or png (7 of 9), linked models (3 of 9).                                               | probe                               | The first source for every arXiv paper. Its `mediaUrls` are the main source of author video.                                        |
| paperswithcode.co `/api/v1/papers/{arxiv_id}` covers 10 of 10: `tldr`, `tasks`, `methods` (each with a `trend_score` and its origin paper), `hf_models`, organizations, `/related`. It lists papers with no arXiv id. `x_threads` was null on all 12 rows I read. | probe, curl                         | The source of techniques and of papers outside arXiv. A paper id cannot be an arXiv id only.                                        |
| arXiv `/html/{id}` covers 9 of 9, at 225 KB to 2.1 MB a paper, with sections and figure captions.                                                                                                                                                                 | probe                               | The richest text. Reading it reverses a standing rule (section 14, question 2).                                                     |
| An author's X thread exists for 2 of 10 papers, plus 1 lab account. No source links it. Only a web search for the title on x.com finds it. `api.fxtwitter.com` returns text, counts, the mp4 variants and the whole thread with no key.                           | probe, curl                         | X is a bonus source, found by one Firecrawl search for top papers only, or attached by hand.                                        |
| Project pages embed an mp4 for 8 of 9 papers.                                                                                                                                                                                                                     | probe                               | The second source of author video.                                                                                                  |
| `video.twimg.com` answers 403 when the request carries `Referer: https://aidr.today/...`, and 206 with no Referer. `Origin` does not matter. In headless Chromium, `fetch` with the default referrer policy got 403 and with `no-referrer` got 200.               | curl, browser                       | The web player must send no Referer. The headless build has no H.264, so playback in a `<video>` element is inferred, not measured. |
| intuitivepapers.ai covers 0 of 10 current papers (168 curated explainers, newest from June). paperdigest.org gave 1 title in 9, and its paper pages sit behind a bot check that also stops Firecrawl.                                                             | probe                               | Neither earns a fetch in version 1 (section 14, question 4).                                                                        |
| The Universal Brain Model's Hugging Face repo has no `arxiv:` tag. paperswithcode.co lists its 4 model repos.                                                                                                                                                     | curl                                | `paper_models` needs a second way in, from source links.                                                                            |
| The prototype deck is 407 English words. Kicker, title and idea of all 7 slides are 132 words. Vietnamese is 512 and 182.                                                                                                                                         | counted from `proto/deck.js`        | The gist layer reads in about 35 seconds at 240 words a minute, and the diagrams carry the rest. The whole deck is under 2 minutes. |
| A fixed-height phone card overflowed with the first Vietnamese draft of slide 5. It fits after the header moved into the navigation bar and the copy met the caps in section 8.                                                                                   | `proto/shots/a-phone-vi-slide5.png` | Caps per field and per language are part of the type contract, and a card scrolls when text still overflows.                        |

## 3. Data shapes

One vocabulary, in `apps/web/src/lib/paper.ts` (types and pure rules) and mirrored in `AIDRKit`.

```ts
/** "2612.17246" for an arXiv paper, "x-" + 12 hex of sha256(canonical paper URL) for any other. */
type PaperId = string & { readonly __brand: "PaperId" };
type TermId = string & { readonly __brand: "TermId" }; // kebab case, the same id in EN and VI
type Lang = "en" | "vi";

/** How a source was read. "firecrawl" means the plain fetch failed or cannot parse the format. */
type Via = "fetch" | "firecrawl";

interface SourceMeta {
  url: string;
  fetchedAt: number;
  via: Via;
}

/** One thing one source says about one paper. Stored as rows of paper_sources, one per (paper, kind, url). */
type PaperSource = SourceMeta &
  (
    | { kind: "arxiv"; listedOn: string; categories: string[] }
    | {
        kind: "hf";
        abstract: string;
        aiSummary: string | null;
        keywords: string[];
        upvotes: number;
        githubRepo: string | null;
        githubStars: number;
        projectPage: string | null;
        mediaUrls: string[];
        modelRepos: string[];
      }
    | {
        kind: "pwc";
        pwcId: string;
        tldr: string | null;
        abstract: string | null;
        tasks: TechniqueRef[];
        methods: TechniqueRef[];
        modelRepos: string[];
        orgs: string[];
        related: PaperId[];
        trendingRank: number | null;
      }
    | {
        kind: "fulltext";
        sections: { heading: string; text: string }[];
        captions: string[];
      } // arXiv HTML or a PDF, cut to the evidence caps
    | {
        kind: "repo";
        repo: string;
        stars: number;
        license: string | null;
        readme: string;
      }
    | { kind: "project"; text: string; videoUrls: string[] }
    | {
        kind: "x";
        postId: string;
        handle: string;
        name: string;
        isAuthor: boolean;
        text: string;
        thread: string[];
        likes: number;
        reposts: number;
        views: number;
        video: VideoFile | null;
      }
  );

interface TechniqueRef {
  slug: string;
  name: string;
  kind: "method" | "task";
  trendScore: number | null;
  originPaper: PaperId | null;
}

interface VideoFile {
  mp4Url: string;
  hlsUrl: string | null;
  posterUrl: string;
  durationSec: number;
  width: number;
  height: number;
}

/** The authors' own video. At most one is shown: X by an author, then the project page, then Hugging Face media. */
interface PaperVideo extends VideoFile {
  from: "x" | "project" | "hf";
  creditName: string;
  creditHandle: string | null;
  postUrl: string;
}

/** Everything known about one paper. Built by one pure function, mergeDossier(sources, relations, decks). */
interface PaperDossier {
  id: PaperId;
  arxivId: string | null;
  title: string;
  authors: string[]; // up to 8
  authorCount: number;
  orgs: string[];
  listedOn: string; // YYYY-MM-DD, earliest listing
  paperUrl: string;
  links: { code: string | null; project: string | null; demo: string | null };
  video: PaperVideo | null;
  sources: { kind: PaperSource["kind"]; url: string; via: Via }[]; // shown as "Built from N sources"
  models: PaperModel[]; // existing type, plus releasedOn
  techniques: TechniqueRef[];
  stories: PaperStory[]; // existing type
  trend: Trend;
  deck: { en: Deck | null; vi: Deck | null }; // never falls back across languages
}

/** Inputs of the trend score, all read from D1, no fetch and no LLM. */
interface TrendInputs {
  listedOn: string;
  hfUpvotes: number;
  hfTrendingRank: number | null; // 1 to 100, only while seen in the last 36 h
  githubStars: number;
  xLikes: number; // likes on posts by an author or the lab, summed
  storyCount: number; // published AI;DR stories that link the paper
  storyImportance: number; // the highest importance among them, 0 to 10
  newModelCount: number; // linked model releases from the last 14 days
}
type TrendReason = {
  kind: "upvotes" | "hf_rank" | "x_likes" | "models" | "stories" | "stars";
  value: number;
};
interface Trend {
  score: number;
  rank: number | null;
  reasons: TrendReason[];
} // the two largest terms, localized by the client

/** Text with glossary terms marked. The server marks them, clients never parse markup. */
type RichText = ({ text: string } | { text: string; term: TermId })[];

type Tone = "plain" | "accent" | "good" | "bad";

/** One diagram. Five kinds, each a stack of boxes that CSS grid and SwiftUI stacks draw with no layout engine. */
type Visual = { caption?: string } & (
  | { kind: "compare"; left: Side; right: Side } // before and after, baseline and method
  | { kind: "flow"; stages: FlowNode[][] } // one node a stage draws numbered steps, several draw a fan
  | { kind: "rows"; rows: Row[]; footer?: { text: string; tone: Tone } } // tagged rows: parts, limits, facts, links
  | { kind: "bars"; unit: string; max: number; bars: Bar[] } // the one chart, for comparable numbers
  | {
      kind: "grid";
      cols: number;
      cells: CellState[];
      legend: { state: CellState; label: string }[];
    } // tokens, masks, attention
);
interface Side {
  label: string;
  text: string;
  big?: string;
  tone: Tone;
}
interface FlowNode {
  label: string;
  detail?: string;
  tone?: Tone;
}
interface Row {
  tag: string;
  text: string;
  tone: Tone;
}
interface Bar {
  label: string;
  value: number;
  note?: string;
  highlight?: boolean;
}
type CellState = "on" | "off" | "hot";

type SlideSection =
  "big-picture" | "problem" | "method" | "trick" | "result" | "limits" | "use";

interface Slide {
  section: SlideSection;
  kicker: string; // "The big picture"; the client adds "1 / 7"
  title: string;
  lede: RichText;
  visual: Visual; // required: a slide with no diagram is rejected
  idea: RichText; // "The idea"
  takeaway: { kind: "use" | "matters"; text: RichText }; // "Use it" or "Why it matters"
}

/** One term, explained once. It feeds the popover and the flash card. */
interface GlossaryTerm {
  id: TermId;
  term: string;
  short: string; // the definition, also the back of the flash card
  inPaper: string; // how this paper uses it, the context
  visual: Visual | null; // the small diagram in the popover and on the card
  slide: number; // where it first appears, for the front of the card
}

interface Deck {
  version: 1;
  lang: Lang;
  slides: Slide[]; // 5 to 7, big-picture first, sections in the order above, none twice
  glossary: GlossaryTerm[]; // 6 to 12
  groundedOn: PaperSource["kind"][];
}
```

Why these five visuals. The reference carousel uses three: compare boxes, tagged rows, a numbered flow. Papers add two needs it does not have: a result with numbers (`bars`) and the picture of tokens, patches or a mask (`grid`). The prototype deck uses all five. Every kind is rows and columns of boxes, so neither renderer needs a graph layout, and the term popover reuses the same renderer at a smaller font size.

Not in the shapes on purpose: no free markup, no image from the paper, no node positions, no sixth "custom" kind. A deck the five kinds cannot draw is a worse deck, not a reason for a new kind.

## 4. What the shapes replace

| Today                                                         | Becomes                                                                                                                              | Delete                                                                                                                                               |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PaperExplainer` (tldr, problem, idea, steps, result, limits) | `Deck`. Each field is a slide.                                                                                                       | `PaperExplainer`, `parsePaperExplainer`, `readStoredExplainer`, `PAPER_FIELD_MAX`, the steps caps.                                                   |
| `PaperFigure` (flow, compare) in `paper-figure.ts`            | `Visual`. `flow` loses its edge list (arrows always join one stage to the next). `compare` loses its row table, which `rows` covers. | `paper-figure.ts` and its test, `PaperFigure.tsx`, `PaperDiagram.tsx`, `PaperFigureView.swift`, `PaperDiagram.swift`.                                |
| `PaperOfDay` and table `paper_of_day`                         | `paper_picks(date, paper_id)`, a pointer to a dossier.                                                                               | The table's explainer, abstract, title and author columns; `paperScore`, `paperPrompt`, `generatePaperCopy`, the candidate SQL in `paper-of-day.ts`. |
| `PaperListing`, `PaperCatalog`, `PaperListingSource`          | `PaperCard` (the list projection of a dossier, section 9).                                                                           | Those three types, `loadPaperCatalog` and its two SQL strings.                                                                                       |
| `PaperFacts` in `papers/sources.ts`                           | `PaperSource` of kind `hf`, `arxiv` or `pwc`. The listing upsert stays.                                                              | `PaperFacts` once the three listing parsers return `PaperSource`.                                                                                    |
| `PaperSignals`                                                | `TrendInputs` and `Trend`.                                                                                                           | `PaperSignals`.                                                                                                                                      |
| Routes `papers.index.tsx`, `papers.$date.tsx`                 | `papers.index.tsx` (new list) and `papers.$key.tsx`. A date key resolves to that day's pick, so old links keep working.              | `PaperOfDayView.tsx`. `PaperOfDayCard.tsx` stays and shows slide 1.                                                                                  |
| iOS `PaperScreen`, `PaperRelated`                             | A deck screen and a list screen from the same parts. `PaperPDFScreen` and `PaperActions` stay.                                       | The explainer drawing code in `PaperScreen`.                                                                                                         |

Kept as they are: `paper_stories`, `linkPaperStories`, `isPaperItem`, the Papers topic chip, the Hugging Face and arXiv listing fetches, `unsourcedNumbers`, `looksVietnamese`.

One thing survives on purpose. The App Store build decodes `explainer_en` and `explainer_vi` from `GET /api/papers` (`AIDRKit/PaperOfDay.swift`, both optional). That endpoint keeps its shape, and one pure function `legacyExplainer(deck)` fills the two fields from the deck. Delete the function and the fields when the oldest supported build reads decks. Without it every shipped build shows "not ready" on every new pick.

## 5. Tables (D1)

```sql
-- papers: rebuilt. paper_id now holds a PaperId, so a paper with no arXiv id has a row.
CREATE TABLE papers (
  paper_id TEXT PRIMARY KEY,
  arxiv_id TEXT,
  title TEXT NOT NULL,
  title_vi TEXT,
  authors TEXT NOT NULL DEFAULT '[]',
  author_count INTEGER NOT NULL DEFAULT 0,
  orgs TEXT NOT NULL DEFAULT '[]',
  paper_url TEXT NOT NULL,
  abstract TEXT,                       -- arXiv metadata (CC0) or the listing's abstract; grounding only
  listed_on TEXT NOT NULL,
  hf_listed_on TEXT, arxiv_listed_on TEXT,
  upvotes INTEGER NOT NULL DEFAULT 0,
  trending_at INTEGER, trending_rank INTEGER,
  github_stars INTEGER NOT NULL DEFAULT 0,
  x_likes INTEGER NOT NULL DEFAULT 0,
  trend_score REAL NOT NULL DEFAULT 0,
  trend_rank INTEGER,                  -- 1..N inside the 14-day window, else NULL
  trend_reasons TEXT NOT NULL DEFAULT '[]',
  dossier_at INTEGER,                  -- last source sweep; NULL means never
  dossier_due INTEGER,                 -- next sweep, NULL once frozen
  has_video INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX idx_papers_trend ON papers(trend_rank) WHERE trend_rank IS NOT NULL;
CREATE INDEX idx_papers_listed ON papers(listed_on DESC, upvotes DESC);

CREATE TABLE paper_sources (
  paper_id TEXT NOT NULL, kind TEXT NOT NULL, url TEXT NOT NULL,
  via TEXT NOT NULL, status INTEGER NOT NULL,     -- HTTP status of the last read
  facts TEXT NOT NULL DEFAULT '{}',               -- the PaperSource variant as JSON
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (paper_id, kind, url)
);

CREATE TABLE paper_decks (
  paper_id TEXT NOT NULL, lang TEXT NOT NULL,
  deck TEXT,                                      -- Deck JSON; NULL while it fails
  attempts INTEGER NOT NULL DEFAULT 0, reject_reason TEXT, model TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (paper_id, lang)
);

CREATE TABLE techniques (slug TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, origin_paper TEXT, trend_score REAL);
CREATE TABLE paper_techniques (paper_id TEXT NOT NULL, slug TEXT NOT NULL, PRIMARY KEY (paper_id, slug));

CREATE TABLE paper_picks (date TEXT PRIMARY KEY, paper_id TEXT NOT NULL, created_at INTEGER NOT NULL);

-- paper_models gains where the link came from: 'hf-tag' (today), 'hf-paper', 'pwc', 'x'.
ALTER TABLE paper_models ADD COLUMN via TEXT NOT NULL DEFAULT 'hf-tag';

-- Search. One row per paper that has a page. Diacritics are folded so "mo hinh" finds "mô hình".
CREATE VIRTUAL TABLE papers_fts USING fts5(
  paper_id UNINDEXED, title, title_vi, authors, orgs, techniques, summary, terms,
  tokenize = 'unicode61 remove_diacritics 2'
);
```

`paper_stories` is unchanged. Each migration takes the next number in `apps/web/migrations` and carries a rollback note. The 4 existing `paper_of_day` rows (the feature started on 2026-12-11) become `paper_picks` rows, and their decks are generated once by the backfill tool. No queue table exists: the next paper to work on is always derived from these columns, so a crashed run leaves nothing to clean up.

## 6. The flow

```
listings          fetch            merge          rank          write            read
HF daily  ─┐
HF trending├─► papers ─► paper-dossier ─► mergeDossier ─► paper-trend ─► paper-deck ─► API ─► web, iOS
arXiv RSS  │   (rows)    (paper_sources)   (pure)          (pure)        (EN, then VI)
PwC list  ─┘                 ▲
                             └─ fetch first, Firecrawl second
```

The ingest Workflow runs every 30 minutes and its steps share one subrequest budget, which other steps already run out of at times (ALGORITHM.md, notify and day card). So each paper step has a fixed allowance and does less when it is spent.

| Step                        | Runs                          | Work                                                                                                                                                                                                                     | Subrequests                                                         | LLM tokens                                                                                          |
| --------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `papers` (exists, extended) | every run                     | Hugging Face latest and trending, the first page of paperswithcode.co, the arXiv listing once per announcement day. Upsert rows. Link stories as today.                                                                  | 3, plus 1 on an arXiv day                                           | 0                                                                                                   |
| `paper-trend` (new)         | every run, after `papers`     | One read of the 14-day window (about 600 rows), `trendScore` in code, write only the rows whose score, rank or reasons changed.                                                                                          | 0                                                                   | 0                                                                                                   |
| `paper-dossier` (new)       | every run                     | The 3 highest-ranked papers whose `dossier_at` is NULL or whose `dossier_due` has passed. For each: Hugging Face paper, paperswithcode.co paper and `/related`, arXiv HTML, repo README, project page, fxtwitter thread. | at most 8 a paper, 24 a run. Firecrawl at most 2 a run and 20 a day | 0                                                                                                   |
| `paper-deck` (new)          | every run, one paper          | The highest-ranked paper with a dossier and no English deck gets one. A paper with an English deck and no Vietnamese one gets that instead. Retry a failure after 6 hours, 3 attempts at most.                           | 2 for English (deck, grounding gate), 1 for Vietnamese              | English about 9K in and 3K out, plus about 8K in for the gate. Vietnamese about 6K in and 4.5K out. |
| `paper` (exists, slimmed)   | once per date, from 00:30 UTC | Write `paper_picks`: the highest trend score among papers first listed in the window that have an English deck and were never picked. Same look-back of 4 windows.                                                       | 0                                                                   | 0                                                                                                   |

Budgets in words. A normal run costs 3 listing requests, up to 24 source requests and at most 2 model calls. With a cap of 8 decks a day the model cost is about 185K tokens in and 60K out a day, before retries. The token figures are estimates from the prototype: its English deck JSON is 10.3K characters and its Vietnamese one 10.5K.

### Fetch, then Firecrawl

One function reads every source: `readSource(url, parse)`. It fetches with the existing `fetchWithSafeRedirects` and `SOURCE_USER_AGENT`, then runs the parser. It calls Firecrawl `/v2/scrape` once, with the same parser, only when the source allows it and the fetch returned 403, 429 or 5xx, or the parser found nothing. The row records `via` and the status.

| Source                                                        | Plain fetch     | Firecrawl                                                                          |
| ------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------- |
| Hugging Face, paperswithcode.co, fxtwitter, raw GitHub README | yes             | never (JSON or raw text; a failure is a miss)                                      |
| arXiv HTML, project page                                      | yes             | fallback                                                                           |
| A paper that is a PDF outside arXiv                           | no              | always (a Worker cannot parse a PDF cheaply)                                       |
| An author's X thread                                          | fxtwitter by id | one `/v2/search` for the title on x.com, only for a top-10 paper with no video yet |

Rules that keep it safe: arXiv requests stay 3 seconds apart, so at most 2 arXiv pages a run. A response over 2.5 MB is dropped. Every source text goes into a prompt fenced as untrusted data, as the abstract does today. A dossier is swept at first sight, then 6, 24 and 72 hours later for the counts that move (likes, stars, upvotes), then frozen.

### Merge

`mergeDossier` is pure and has one rule per field. Title and authors come from arXiv, then Hugging Face, then paperswithcode.co. The abstract comes from Hugging Face, then paperswithcode.co. The video is the first of: an X post by an author, the project page, Hugging Face media. Model links are the union of the three `modelRepos` lists and the existing tag links, kept only when `model_releases` holds the repo, as today. Techniques are the paperswithcode.co methods and tasks. Nothing is matched by title.

## 7. Trend score

Pure code, no model call, so it can run on every run and be replayed.

```
signal = 1.0 * ln(1 + hfUpvotes)
       + 0.6 * ln(1 + githubStars / 50)
       + 0.8 * ln(1 + xLikes / 100)
       + 1.5 * min(storyCount, 3) + 0.2 * storyImportance
       + 1.2 * min(newModelCount, 3)
       + rankBonus(hfTrendingRank)        // 2.0 at rank 1, falling in a line to 0 at rank 30
score  = signal * 0.5 ^ (ageDays / 3)     // age from listedOn; a paper leaves the list after 14 days
```

The weights are a first guess, and the doc says so on purpose. Unit 2 replays the formula over 90 days of backfilled catalog before anything reads it. The two largest terms become `reasons`, so every row can say why it ranks ("208 upvotes", "4 new models"). A count the reader cannot explain is not shown.

Links to new models and techniques are data, not ranking guesses. "New model" means a `model_releases` row from the last 14 days linked through `paper_models`. A technique is a paperswithcode.co method or task. `/papers?technique=<slug>` lists its papers, and the index shows the techniques with the most ranked papers this week.

The pick of the day changes its rule from the feed formula over stored stories to the trend score over the catalog. That is a ranking change, so the same PR adds an English and a Vietnamese entry to `src/content/releases/algorithm.ts` and rewrites ALGORITHM.md section 10e.

## 8. Deck and glossary generation

Evidence. One `DeckEvidence` object built from the dossier, capped at 28K characters: title, abstract, the paperswithcode.co `tldr`, the Hugging Face `ai_summary` and keywords, the README (2K), the author thread (3K), the licence and link facts, and from the full text the introduction (2K), method (6K), results (4K), limitations (2K) and figure captions (3K). The full-text part depends on question 2 in section 14.

English call. One `json_object` call returns a `Deck` with plain strings and, for each term, the phrases that mark it. The prompt fixes the section order, names the five visual kinds with one example each, and asks for the visual first on every slide.

Checks in code, in `parseDeck(raw, lang, evidence)`. A deck that fails is rejected whole and the next model in the chain is tried.

- Shape and caps. English caps: kicker 24, title 36, lede 200, idea 110, takeaway 120, caption 110, term definition 140, `inPaper` 110. Vietnamese gets 15% more.
- Visual limits. `flow`: 2 to 5 stages, at most 5 nodes a stage and 12 in all. `rows`: 2 to 5. `bars`: 2 to 6, every value between 0 and `max`. `grid`: at most 64 cells, a whole number of rows, every state in the legend. `compare`: two sides.
- Variety. At least three visual kinds in a deck, and no kind more than three times.
- Numbers. Every number in the deck appears in the evidence (`unsourcedNumbers`, as today).
- Terms. Every marked term exists in the glossary, and every glossary term is marked at least once.
- Grounding gate. The review model rates whether each idea and takeaway line is supported by the evidence, and a deck under 0.6 is rejected. This reuses the gate of ALGORITHM.md section 13. It is the guard for takeaway lines, which are where a model invents advice.

Then the server marks the first match of each term in each field and stores `RichText`.

Vietnamese call. It gets the accepted English deck, the evidence facts and `VI_STYLE`, and rewrites every string the way a Vietnamese tech writer would say it. It may not translate word by word, and it keeps the house English terms (foundation model, token, benchmark, embedding). Checks: the same skeleton as the English deck (slide count, sections, visual kinds, array lengths, term ids, numbers), `looksVietnamese`, and `translationDraftIssues` on each string. A rejected Vietnamese deck is stored as NULL and retried. It never shows English in its place.

A deck is frozen once written. An admin and MCP tool can rebuild one paper's deck or attach a source URL by hand (the owner's example post is exactly that case).

## 9. API

| Route                                      | Returns                                                                                                                                                                                               |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/papers/trending?tab=trending     | new                                                                                                                                                                                                   | picks&technique=&has=deck,video,model&cursor=` | `{ papers: PaperCard[], techniques: TechniqueRef[], next: string | null }`, 30 a page. |
| `GET /api/papers/search?q=`                | `{ papers: PaperCard[], remote: PaperCard[] }`. Local FTS first. When it finds fewer than 3, `remote` holds up to 10 hits of Hugging Face paper search, trimmed on the server and cached for an hour. |
| `GET /api/papers/p/{id}`                   | `PaperDossier` with both decks in separate fields. A remote hit opened for the first time gets a row and the page says the deck is being written.                                                     |
| `GET /api/papers` and `/api/papers/{date}` | Today's shape, frozen, for shipped builds. Explainers come from `legacyExplainer`.                                                                                                                    |

`PaperCard` is `{ id, title, title_vi, authors, orgs, listed_on, trend, has: { deck_en, deck_vi, video }, models: number, stories: number, techniques: string[], slide1: Visual | null }`. Cache headers follow `paper-api.ts`. The iOS cache gains `.paperList(tab, filter)` and `.paper(id)`.

## 10. Screens

Screenshots of every screen named here are in `proto/shots/`.

Web `/papers` (`index-both-en.png`, `index-both-vi.png`).

- Title, one line of purpose, then a search field as wide as the list. `/` focuses it. Results replace the list as the reader types, after 250 ms.
- Three tabs: Trending, New, Paper of the day. ui-sdk `Tabs`.
- A row of filter toggles: Has deck, Author video, Linked to a model, then this week's techniques. ui-sdk `Toggle`. Filters are in the URL.
- A row is the rank in mono, the title, one "why" line from `trend.reasons`, then organization, date and badges: slide count, author video, models, stories, first technique.
- Right column: the paper of the day as a card with slide 1's diagram and idea line, techniques this week, new models that have a paper.
- Under 768 px the right column moves above the list as one card.

Web paper page `/papers/{id}` (`a-desktop-en.png`).

- Breadcrumb with the trend pill and its reasons, the paper's own title, authors, organizations, date, Read the paper.
- The deck. One slide in a landscape card: text on the left, diagram on the right. Previous, next, dots.
- Right column: From the authors (the video), Flash cards, Linked models, Techniques, "Built from N sources" with a link to each.
- Under the deck: related AI;DR stories, then the full glossary as a list.
- Under 768 px the slide is a portrait card and the right column stacks under the deck.

iOS (`a-phone-en.png`, `a-authors-phone-en.png`).

- The list is the Papers timeline that Today's logo menu already offers. It gains the three-way capsule segment (the one Archive uses) and the filter capsules. Rows match the web.
- Search is the system Search tab with a new scope, Stories or Papers (`searchScopes`). No search field on Today, as DESIGN.md rules.
- A paper is pushed on Today's stack. The short name is the navigation title. The deck fills the screen between the bar and two capsules: Author video (quiet) and Flash cards (the signal pill, the screen's one main action).
- The tab bar stays. Cards are paper, not glass. Radius 20 for the card, 12 for the diagram panel.
- After the last slide comes one more page, From the authors: the video, linked models, sources.

## 11. Interaction model

Deck.

- Web: ui-sdk `Carousel` with every slide in the HTML. Arrow keys, swipe, dots and the two buttons move it. The slide index is in the URL hash, so a slide can be linked. With no script, in print and under `prefers-reduced-motion` the same markup stacks top to bottom (variant B's look, CSS only).
- iOS: a horizontal paging `ScrollView` with `scrollTargetBehavior(.viewAligned)`, the next card peeking 22 pt. Each card scrolls vertically when its text does not fit, which is what makes accessibility text sizes work. VoiceOver reads a card as: position, kicker, title, lede, the diagram as its rows in order, idea, takeaway.
- Reading position is kept per paper, on the device.

Term expand.

- A term is underlined in the signal colour, and is a button (44 pt target on iOS).
- Web desktop: ui-sdk `Popover` anchored to the term (`term-both-en.png`). Escape or a click outside closes it. Web under 768 px: ui-sdk `Drawer` from the bottom. iOS: a sheet at the medium detent.
- Content, in this order: the term and its place in the glossary ("3 of 11"), the definition, the small diagram, "In this paper", then two links: its flash-card state and "All terms".
- Opening a term adds it to the reader's cards for this paper. Nothing is sent.

Flash cards (`cards-front-both-vi.png`, `cards-back-both-en.png`).

- Entry: the Flash cards button, with the term count.
- Web: ui-sdk `Dialog`. iOS: a full-screen cover with an explicit Close, as the brief and the taste test use.
- Front: the term, "What is it?", and the slide it came from. Tap, Space or Enter flips it. With Reduce Motion it fades and does not rotate.
- Back: the definition, the small diagram, "In this paper".
- Two buttons, 48 pt high: Again puts the card at the back of the stack, Got it removes it. The session ends on a line that counts what was learned, with Close.
- State is one set of known term ids per paper, in `localStorage` and `UserDefaults`. No streak, no reminder, no account.

Source video.

- Shown only when `video` is set. Poster first, loaded through the image proxy. The file loads on tap, never before.
- The credit line is the poster's name and role, the handle, and a link that opens the original post. The quote under it is the author's own words and shows only in the language it was written in.
- Web: the player sits in a same-origin `iframe` with `referrerpolicy="no-referrer"` so the CDN accepts the request (section 2). A load error swaps the player for "Watch on X". iOS: `AVPlayer` on the HLS URL, which sends no Referer.
- The file is never copied to our storage (question 1).

## 12. Slide design variants

Three variants were built behind one switcher and shot on a desktop frame and a 393 pt iPhone frame.

| Variant          | What it is                                                                                                   | Good                                                                                                                                                                                                         | Bad                                                                                                                                                                                                                                                                                                     | Shots                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| A. Carousel card | One slide at a time in a paper card. Landscape on desktop (text left, diagram right), portrait on the phone. | Matches the owner's reference. One idea on screen. The title leads and the diagram has room. The portrait card is the 4:5 image a social carousel needs. Follows the iOS rules (paper cards, tab bar stays). | A fixed card can overflow: the first Vietnamese slide 5 did. Needs the caps in section 8 and a card that scrolls. Six slides are out of sight, so the dots and the peek must be clear.                                                                                                                  | `a-both-en.png`, `a-desktop-en.png`, `a-phone-en.png`, `a-phone-vi-slide5.png` |
| B. Scroll page   | All slides stacked as a long article, text beside the diagram.                                               | Nothing hidden. Text never overflows. Best for search engines and print. Cheapest to build.                                                                                                                  | Reads like the page we have now, only longer: 7 sections is about 2,400 px on desktop. No sense of progress, nothing to share as a card.                                                                                                                                                                | `b-both-en.png`, `b-both-vi-slide4.png`                                        |
| C. Stories       | Dark full-bleed 9:16 pages, progress bars on top, diagram first, idea in a solid signal block.               | The strongest look on a phone. The idea line cannot be missed.                                                                                                                                               | The diagram comes before the title, so the reader sees boxes before knowing the question. Simple diagrams float in a tall empty panel. On desktop a 352 px column wastes the width and the type is 10.5 px. Dark only, which fights the light, Black, Night and E-ink themes, and it hides the tab bar. | `c-both-en.png`, `c-both-vi-slide6.png`, `term-c-both-vi.png`                  |

My pick is A on both platforms. B survives as A's no-script, print and reduced-motion rendering, from the same markup, so it costs CSS and no second component. C is dropped. Its one good idea, the idea line as the loudest thing on the slide, is already in A as the signal-coloured label.

All seven slides in one view, for judging the content, are in `sheet-en.png` and `sheet-vi.png`.

Two limits of the prototype. Its states are URL parameters (`variant`, `lang`, `slide`, `term`, `cards`, `view`, `only`), and the screenshots were taken from those URLs, so no click or swipe was driven by a test. And `proto/deck.js` was written before the type names in section 3 settled: its `use` is `takeaway`, a bar's `sub` is `note`, and the grid letters v, m and a are `on`, `off` and `hot`.

## 13. Units, in landing order

Riskiest unknown first. Each unit ends in a check, and the next one starts only when that check passes.

| #   | Unit                                                                                                                                                                                        | Unknown it settles                                                                                                                     | Check                                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Deck generation as a script, no Worker. `Deck`, `Visual`, `GlossaryTerm` types, `parseDeck`, the two prompts, run from `scripts/` on 10 real papers with the local key.                     | Can the model chain write a deck that passes the checks and that a reader trusts, in both languages? This decides everything after it. | At least 8 of 10 English decks and 7 of 10 Vietnamese decks pass `parseDeck` within 2 attempts. The owner reads 3 decks in each language against the prototype and finds no wrong claim. Record tokens and seconds per deck. |
| 2   | `trendScore` as a pure function with a replay script over the 90-day catalog.                                                                                                               | Do the guessed weights rank sensibly?                                                                                                  | The script prints the top 10 for 7 sample days. The owner accepts them, or the weights change and the replay reruns. Unit tests pin the formula.                                                                             |
| 3   | Dossier fetch: `PaperSource` parsers, `readSource` with the Firecrawl fallback, `mergeDossier`, tables `paper_sources` and the `papers` rebuild. Run from the admin dry-run path first.     | Subrequest and CPU cost of a real sweep, arXiv HTML parsing inside a Worker, how often Firecrawl is needed.                            | A dry run on 10 papers stays under 8 subrequests a paper and writes nothing. Parser tests run on the probe's saved responses. A second run changes no row.                                                                   |
| 4   | Web renderer: the five visuals, the slide card, the deck, on a fixture of unit 1's decks, behind `/papers/{id}`.                                                                            | Variant A in real components at every width and text size.                                                                             | `verify-aidr drive` screenshots of all 7 slides, English and Vietnamese, at 393, 768 and 1280 px, with no clipped text. Keyboard and screen-reader tests on the carousel.                                                    |
| 5   | Steps `paper-trend`, `paper-dossier`, `paper-deck` in the ingest Workflow, `paper_decks`, `paper_picks`, the slimmed `paper` step, `legacyExplainer`, the changelog entry and ALGORITHM.md. | The steps inside the shared budget.                                                                                                    | `agent audit` dry run shows the three steps inside their allowances. A replayed run writes nothing new. The 0.1.33 decoder test still decodes `/api/papers`.                                                                 |
| 6   | Term popover and flash cards on the web.                                                                                                                                                    | None large.                                                                                                                            | Driven by `verify-aidr`: open a term, flip a card, finish a session, reload and find the state kept.                                                                                                                         |
| 7   | Index: `/api/papers/trending`, the new `/papers`, filters, techniques, then `papers_fts` and `/api/papers/search`.                                                                          | FTS5 on D1 (not yet used in this repo), the size of the Hugging Face search response (one query returned 758 KB today).                | The FTS migration applies on local D1 and a query with no diacritics finds a Vietnamese title. The remote search is trimmed to 10 rows and under 20 KB.                                                                      |
| 8   | Author video: the no-Referer player on the web, the poster proxy, the error fallback.                                                                                                       | Playback through the referrer workaround in real browsers.                                                                             | The owner's example post plays in Chrome, Safari and Firefox on production, and a blocked URL shows the link.                                                                                                                |
| 9   | iOS: `Deck` in AIDRKit, the five visuals in SwiftUI, the deck screen, term sheet, flash cards, list segment and filters, the Search scope, `AVPlayer`.                                      | Dynamic Type and VoiceOver on a paged deck.                                                                                            | `verify-aidr-ios` CI screenshots in light and dark, at default size and AX5, in both languages.                                                                                                                              |
| 10  | Delete the old explainer, figure and catalog code listed in section 4, in the same wave as its last caller.                                                                                 | None.                                                                                                                                  | `pnpm run validate` passes and a search for the deleted names finds nothing.                                                                                                                                                 |

Units 1 and 2 need no deploy and can start now. Units 4 and 9 can be built in parallel from the same fixture once unit 1 passes.

## 14. Questions only the owner can answer

1. **The authors' video.** Three ways: play it from X's own CDN with no Referer (works today, can break when X changes it, and we store nothing), copy it to R2 (reliable, but we then host the authors' video, about 14 MB for 85 seconds at 720p), or link out only. I designed for the first with a link as the fallback. Is hosting a copy ever acceptable?
2. **Reading the full paper.** `docs/decisions/paper-of-the-day.md` says "we read no full text and copy no figure". The prototype deck needed the full text: the 0.5 s patches, the 75% mask and every limit on slide 6 are not in the abstract. May the deck be written from the full text, with nothing quoted, no figure copied and no full text stored? If not, decks are built from the abstract, the README, the summaries of Hugging Face and paperswithcode.co and the author thread, and method and limits slides get thinner.
3. **Volume and model.** How many decks a day (I assumed 8, about 185K tokens in and 60K out), and may decks use a stronger chain than `ANYROUTER_TLDR_MODEL`? Unit 1 measures the quality gap.
4. **Two named sources add nothing today.** intuitivepapers.ai covered 0 of 10 current papers and paperdigest.org 1 title in 9 behind a bot check. I left both out of version 1. Keep them out, or do you want them for another reason?
5. **Finding author threads.** It takes one Firecrawl search per paper, and found a real author post for 2 of 10. I capped it at top-10 papers with no video, at most 20 Firecrawl calls a day. Is that spend fine, or should threads be attached by hand only?
6. **The pick of the day's rule.** It moves from the feed formula over stored stories to the trend score over the whole catalog, so a paper with no AI;DR story can be the pick. Confirm.
7. **Posting decks as image carousels.** The portrait card is the format of your reference post. Should each pick also go to X, Facebook and Telegram as 7 images? It is not in this plan.

## 15. Not doing

- No figure or image taken from a paper. Diagrams are drawn from typed data only.
- No sixth visual kind, no free-form SVG from the model.
- No accounts, sync, streaks or reminders for flash cards.
- No cross-paper term library yet. Term ids are stable across papers so one can be built later from `paper_decks`.
- No upvote velocity. It needs daily snapshots, and the replay in unit 2 will show whether the age decay is enough.
- No Semantic Scholar (429 without a key) and no alphaxiv (its API is a 404).

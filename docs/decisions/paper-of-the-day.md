# Paper of the day

Status: shipped on branch `feat/paper-of-the-day` (web and API). The iOS
screen is a later step; this file is its contract.

Goal (owner): "research and adding feature AI paper of the day. make it as a
topic user can pick, showing paper + explain or viz summary of paper".

The pick, the explainer gate and the cost are in
[`apps/web/ALGORITHM.md` §10e](../../apps/web/ALGORITHM.md#10e-paper-of-the-day-llm).
This file keeps what that section does not: what other products do, the
licensing reasons behind each choice, and the API contract.

## How other paper-of-the-day products pick and explain

Checked 2026-12-11.

| Product                    | Picks by                                         | Explains with                                                                        |
| -------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Hugging Face Daily Papers  | Community submissions, ranked by upvotes per day | HF's own model summary (`ai_summary`) and the abstract                               |
| PaperPeel (/trending)      | Hugging Face upvotes over 7 days                 | A one-line takeaway: its own summary, else the abstract's first sentence             |
| vitoraraujo.tech/ai-papers | Top Hugging Face votes, daily                    | A plain one-liner, the abstract's first sentence quoted, a "not peer reviewed" label |
| Emergent Mind              | Trending arXiv papers by social mentions         | Long summaries, questions answered from the paper                                    |

What we took: upvotes plus mentions as the pick signal, a one-line takeaway
first, and a label that the paper is a preprint. What we added: a fixed
structure (problem, idea, steps, result, limits) drawn as our own diagram,
both languages, and a hard rule that no number may appear unless the
abstract states it.

## Licensing and robots

- **arXiv metadata is CC0.** arXiv's license page: "A Creative Commons CC0
  1.0 Universal Public Domain Dedication will apply to all metadata." We
  store the abstract only to ground the explainer. Pages and the API do not
  republish it; they link to `arxiv.org/abs/<id>`.
- **Paper bodies and figures are not ours.** Each paper keeps the license
  its authors chose (most use arXiv's non-exclusive license, which grants
  reuse to no one else). We copy no figure, and the diagram is drawn by our
  own component from our own fields. The daily explainer above reads the
  abstract only. Paper decks read the full text, under the rules in the next
  section.
- **arXiv robots.txt** allows `/abs`, `/pdf` and `/html`, disallows `/api`,
  and sets a 15s crawl delay. The step makes no arXiv request: candidates
  come from rows the `arxiv-research` RSS source (`rss.arxiv.org`, no
  robots.txt) already stored.
- **huggingface.co robots.txt** is `Allow: /`. The step makes one request a
  day to `/api/daily_papers?date=<D-1>` for upvotes, the full abstract and
  author names. HF's `ai_summary` is another model's text and is not used.

## Full text for paper decks

Owner decision, 2026-12-14: paper decks "should read full text to have
better explanation". This replaces "we read no full text" for decks.

- **What is read.** The arXiv HTML of the paper (`arxiv.org/html/<id>`,
  allowed by robots.txt). Nothing fetches it in production yet; the fetcher
  that does must send one request per paper and keep arXiv's 15 s crawl
  delay. `pickSections` in `apps/web/worker/papers/deck.ts` keeps the
  introduction, method, results and experiments, limitations and conclusion,
  and figure captions. It drops related work, background, references,
  acknowledgements, appendices and every section after the conclusion, and
  cuts the rest to a 28,000-character evidence budget.
- **Sent to the model, never stored.** The selected text goes into the
  prompt and nowhere else: no D1 row, no R2 object. The call log keeps only
  the prompt's length, and the call is marked `sensitive`, so a failed
  answer's snippet is not kept either. The deck stores only its own slides and glossary.
- **Never quoted at length.** The prompt asks for the deck in our own words.
  The eval (`scripts/paper-deck-eval.ts`) counts 10-word runs a deck
  shares with the full text and not with the abstract. On the shipped code
  4 of 50 accepted decks shared one phrase of 10 to 15 words (for example
  "a workday passes only when both tracks pass in the same run"); none
  copied more. The check runs in the eval only, not at publish time. A number on a deck must appear in the sources, or
  `parseDeck` rejects the deck.
- **Cost.** Section selection cuts a paper from 9,700 to 57,000 tokens of
  full text to 3,800 to 5,500. On `openai/gpt-6-luna` a deck attempt reads
  a median 6,600 prompt tokens (English) and 5,600 (Vietnamese) and writes
  about 2,100 to 2,400; with retries that is about $0.001 per language, $0.002
  per paper, and a median 60 s (English) plus 47 s (Vietnamese). The free
  model first in the chain adds 80 to 120 s per attempt when it fails, and it
  failed every measured deck. Measurements:
  `plans/paper-analyzer-2026-12/fulltext-results.md`.



Both endpoints are public, language-neutral JSON, cached 5 minutes in the
browser and 15 at the edge (`PAPERS_CACHE_CONTROL`), with an ETag.

`GET /api/papers?limit=N`: newest picks first, `N` from 1 to 60 (default 14),
and the paper catalog (ALGORITHM.md §10e, "Paper catalog").

```json
{ "papers": [PaperOfDay, ...], "catalog": { "trending": [PaperListing, ...], "recent": [PaperListing, ...] } }
```

`GET /api/papers/YYYY-MM-DD`: one `PaperOfDay`, or 404
`{"error":"paper_not_found"}`.

```ts
interface PaperOfDay {
  date: string; // "2026-12-11", the day it is published
  item_id: string; // the story; its page is /{item_id.slice(0, 8)}
  paper_id: string | null; // arXiv id, "2612.11463"
  title: string; // as the paper states it (English)
  title_vi: string | null; // the story's Vietnamese title, when translated
  authors: string[]; // up to 8 names; may be empty
  paper_url: string; // https://arxiv.org/abs/<id>, else the paper page
  // upvotes: HF Daily Papers at pick time; mentions: source families;
  // importance: scorer level 0 to 10, one decimal; points: reader points.
  signals: {
    upvotes: number;
    mentions: number;
    importance: number;
    points: number;
    score: number;
  };
  explainer_en: PaperExplainer | null; // null: not written yet
  explainer_vi: PaperExplainer | null; // null: not written yet; never English
  related_news: PaperStory[]; // published stories that link or name the paper, newest first, at most 5; never the pick's own story
  models: PaperModel[]; // model releases whose Hugging Face tags cite it, at most 6
}
interface PaperStory {
  id: string; // the story; its page is /{id.slice(0, 8)}
  title: string;
  title_vi: string | null; // null: no Vietnamese title; a VI list leaves the story out
  published_at: number; // epoch seconds
}
interface PaperModel {
  key: string; // hf:<org>/<repo>
  name: string;
  org: string;
  url: string; // the model page
}
// One catalog paper: no explainer, no story of its own. "trending" is Hugging
// Face's newest trending list in its order; "recent" is the top Daily Papers
// of each of the last 7 days, then arXiv papers an AI;DR story links. A paper
// already picked as paper of the day is in neither.
interface PaperListing {
  paper_id: string; // arXiv id
  title: string; // English, as the paper states it
  authors: string[]; // up to 8
  listed_on: string; // YYYY-MM-DD, the Daily Papers date
  upvotes: number; // Hugging Face upvotes, last seen
  sources: ("hf-daily" | "hf-trending" | "arxiv")[];
  paper_url: string; // https://arxiv.org/abs/<id>
  related_news: PaperStory[];
  models: PaperModel[];
}
interface PaperExplainer {
  tldr: string; // one sentence
  problem: string;
  idea: string;
  steps: string[]; // 2 to 4, in order
  result: string;
  limits: string;
  figure?: PaperFigure; // absent: no diagram; draw the five fields only
}
// Typed data, never markup. Same kind, ids and edges in both languages.
type PaperFigure =
  | {
      kind: "flow";
      caption: string;
      stages: { id: string; label: string; detail?: string }[][]; // 2-5 stages, 1-3 boxes each, at most 8
      edges: { from: string; to: string }[];
    } // each from stage k to stage k+1
  | {
      kind: "compare";
      caption: string;
      baseline: string;
      method: string;
      rows: { aspect: string; baseline: string; method: string }[];
    }; // 2-4 rows
```

Rules the app must keep:

- Show the explainer of the app language only. A null explainer means "not
  ready": show the title and the links, never the other language.
- A date can still be missing (no unpicked paper within 4 days back; a
  weekend normally reuses the last weekday's batch). Show the newest pick with its date,
  not "today".
- Draw the diagram from the fields (problem → idea → numbered steps →
  result, limits below), as `apps/web/src/components/paper/PaperDiagram.tsx`
  does. Do not fetch figures from arXiv.
- Draw `figure` above it when present (`PaperFigure.tsx`,
  `apps/ios/AIDR/Papers/PaperFigureView.swift`). Ignore an unknown `kind`
  and a figure that does not decode; the explainer still shows.
- Label it a preprint and credit the authors: "the full text and figures
  belong to the authors".

What iOS needs to build: a Papers entry in the topic picker that opens a
screen with the newest pick (`/api/papers?limit=1`), an archive list
(`/api/papers`), a link out to `paper_url`, and a link to the story. No new
endpoint, no sign-in, no push.

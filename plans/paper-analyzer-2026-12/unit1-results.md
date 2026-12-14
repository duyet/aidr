# Unit 1 results: deck generation as a script

Goal (DESIGN.md section 13, unit 1): find out whether the model chain can write a deck that passes `parseDeck` in English and Vietnamese, and settle question 2 (abstract only, or full text) with data.

Measured on 2026-12-14 on the 10 probe papers (9 arXiv papers and the Universal Brain Model). Model: `openai/gpt-5.6-luna`, the `ANYROUTER_TLDR_MODEL` chain, called through `callAnyrouter`. Every call is logged in the run files under the session scratchpad. The final table below is run 5.

## Verdict against the bar

The bar: at least 8 of 10 English decks and 7 of 10 Vietnamese decks pass within 2 attempts, for at least one input. Read plainly, one input mode clears both numbers, because production runs one mode.

| Input                                    | English | Vietnamese | Bar     |
| ---------------------------------------- | ------- | ---------- | ------- |
| A (no full text)                         | 8/10    | 8/10       | met     |
| B (with full text)                       | 7/10    | 6/10       | not met |
| Per paper, either input (looser reading) | 9/10    | 8/10       | met     |

These are the run 5 numbers: run 3's English decks, then the Vietnamese step with the retry and draft-check fixes described below. Run 4, before those fixes, had Vietnamese A at 6/10, which does not meet the bar under the plain reading.

Vietnamese runs only after the English deck for the same paper and input passes. In run 5, 5 Vietnamese cells could not run for that reason. Of the 15 that ran, 14 passed.

Caveats:

- **English A passed exactly 8/10, in one run.** A single cell flipping would miss the bar.
- **The prompts were tuned over runs 1 to 5 on these same 10 papers.** So the pass rate is optimistic for unseen papers.
- **The bar measures `parseDeck` only.** The owner's read of 3 decks per language has not happened yet.
- **The local key differs from the brief.** The brief named `ANYROUTER_API_KEY`. The script reads `ANYROUTER_LOCAL_API_KEY` through `scripts/bench-env.ts`, like every other local script, which refuses the production key on purpose (#656).

## Final run (run 5)

| paper      | input | lang | parseDeck           | slides     | numbers on deck | tokens in | tokens out | seconds | untraced numbers per attempt | numbers only in full text | 10-word spans copied from full text | first reject reasons                                                                                                                                             |
| ---------- | ----- | ---- | ------------------- | ---------- | --------------- | --------- | ---------- | ------- | ---------------------------- | ------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2612.05429 | A     | en   | fail                | -          | -               | 5393      | 5075       | 112     | 1 → 0                        | 0                         | 0                                   | term vidu-s3-avatar: none of its marks ("Vidu S3-Avatar") appears word for word in a lede, idea or takeaway; slide 1 visual states 1, which the sources do not / |
| 2612.05429 | A     | vi   | blocked (EN failed) | -          | -               | 0         | 0          | 0       | -                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.05429 | B     | en   | pass (attempt 1)    | 6 + limits | 31              | 5302      | 2747       | 55      | 0                            | 8                         | 0                                   |                                                                                                                                                                  |
| 2612.05429 | B     | vi   | fail                | -          | -               | 13878     | 4846       | 40      | 0 → 0                        | 0                         | 0                                   | term streaming-video-model: none of its marks ("streaming video model") appears word for word in a lede, idea or takeaway / slide 1 keep: keep these terms in En |
| 2612.05701 | A     | en   | pass (attempt 1)    | 6          | 2               | 1830      | 2736       | 54      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.05701 | A     | vi   | pass (attempt 1)    | 6          | 2               | 5438      | 2324       | 22      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.05701 | B     | en   | fail                | -          | -               | 13331     | 4888       | 53      | 0 → 0                        | 0                         | 0                                   | slide 1 idea is 115 chars, cap 110: cut at least 5 chars from "Learning autonomy describes change after deployment; capability breadth describes the range of ta |
| 2612.05701 | B     | vi   | blocked (EN failed) | -          | -               | 0         | 0          | 0       | -                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.11222 | A     | en   | pass (attempt 1)    | 6          | 0               | 2016      | 2857       | 37      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.11222 | A     | vi   | pass (attempt 1)    | 6          | 0               | 5509      | 2441       | 23      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.11222 | B     | en   | pass (attempt 1)    | 6          | 0               | 5881      | 2568       | 33      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.11222 | B     | vi   | pass (attempt 2)    | 6          | 0               | 13746     | 5199       | 41      | 0 → 0                        | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.11463 | A     | en   | pass (attempt 2)    | 6          | 5               | 5770      | 5295       | 51      | 0 → 0                        | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.11463 | A     | vi   | pass (attempt 1)    | 6          | 5               | 5704      | 2761       | 23      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.11463 | B     | en   | pass (attempt 2)    | 6 + limits | 12              | 14992     | 5427       | 77      | 0 → 0                        | 4                         | 0                                   |                                                                                                                                                                  |
| 2612.11463 | B     | vi   | pass (attempt 2)    | 6 + limits | 12              | 14566     | 5835       | 161     | 0 → 0                        | 4                         | 0                                   |                                                                                                                                                                  |
| 2612.11844 | A     | en   | pass (attempt 1)    | 7 + limits | 4               | 1688      | 3165       | 38      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.11844 | A     | vi   | pass (attempt 2)    | 7 + limits | 4               | 5384      | 2581       | 85      | err → 0                      | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.11844 | B     | en   | pass (attempt 2)    | 6 + limits | 10              | 11977     | 4783       | 52      | 0 → 0                        | 7                         | 0                                   |                                                                                                                                                                  |
| 2612.11844 | B     | vi   | pass (attempt 1)    | 6 + limits | 11              | 5628      | 2754       | 54      | 0                            | 7                         | 0                                   |                                                                                                                                                                  |
| 2612.14777 | A     | en   | pass (attempt 2)    | 5          | 8               | 5182      | 5318       | 51      | 0 → 0                        | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.14777 | A     | vi   | pass (attempt 1)    | 5          | 8               | 5274      | 2441       | 84      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.14777 | B     | en   | pass (attempt 2)    | 6 + limits | 9               | 12178     | 4952       | 61      | 0 → 0                        | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.14777 | B     | vi   | pass (attempt 2)    | 6 + limits | 9               | 5550      | 2604       | 109     | err → 0                      | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.17172 | A     | en   | pass (attempt 2)    | 7 + limits | 20              | 7451      | 5570       | 53      | 0 → 0                        | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.17172 | A     | vi   | pass (attempt 1)    | 7 + limits | 20              | 6270      | 3224       | 61      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.17172 | B     | en   | pass (attempt 2)    | 7 + limits | 23              | 15254     | 4462       | 41      | 0 → 0                        | 2                         | 0                                   |                                                                                                                                                                  |
| 2612.17172 | B     | vi   | pass (attempt 2)    | 7 + limits | 23              | 14423     | 5636       | 119     | 1 → 0                        | 2                         | 0                                   |                                                                                                                                                                  |
| 2612.17181 | A     | en   | fail                | -          | -               | 6197      | 5644       | 72      | 0 → 0                        | 0                         | 0                                   | slide 4 idea is 121 chars, cap 110: cut at least 11 chars from "The test asks whether a program preserves design intent when changed, not merely whether its fir |
| 2612.17181 | A     | vi   | blocked (EN failed) | -          | -               | 0         | 0          | 0       | -                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.17181 | B     | en   | fail                | -          | -               | 12951     | 4713       | 49      | 0 → 0                        | 0                         | 0                                   | slide 7 idea is 112 chars, cap 110: cut at least 2 chars from "Executable 3D content links visual generation with design tools, simulators, renderers, and inter |
| 2612.17181 | B     | vi   | blocked (EN failed) | -          | -               | 0         | 0          | 0       | -                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.17246 | A     | en   | pass (attempt 2)    | 7 + limits | 0               | 2120      | 3059       | 70      | err → 0                      | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.17246 | A     | vi   | pass (attempt 1)    | 7 + limits | 0               | 5807      | 2842       | 58      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.17246 | B     | en   | pass (attempt 2)    | 6 + limits | 0               | 13332     | 5022       | 55      | 0 → 0                        | 0                         | 0                                   |                                                                                                                                                                  |
| 2612.17246 | B     | vi   | pass (attempt 1)    | 6 + limits | 0               | 5753      | 2882       | 58      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| ubm        | A     | en   | pass (attempt 1)    | 7 + limits | 9               | 2626      | 3231       | 35      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| ubm        | A     | vi   | pass (attempt 1)    | 7 + limits | 9               | 5509      | 2576       | 52      | 0                            | 0                         | 0                                   |                                                                                                                                                                  |
| ubm        | B     | en   | fail                | -          | -               | 16480     | 5234       | 51      | 0 → 0                        | 0                         | 0                                   | slide 3 idea is 115 chars, cap 110: cut at least 5 chars from "Device-aware tokens let one shared transformer encoder read unlike recordings while preserving ti |
| ubm        | B     | vi   | blocked (EN failed) | -          | -               | 0         | 0          | 0       | -                            | 0                         | 0                                   |                                                                                                                                                                  |

Pass within 2 attempts: EN A 8/10, EN B 7/10, VI A 8/10, VI B 6/10.
Papers with a passing deck for at least one input: EN 9/10, VI 8/10.
Attempts lost to the provider (timeout, 5xx): 3. Rejected attempts whose only problem was a cap: 12.
Hypothetical, not the bar: English cells that would pass with every cap 10% higher: 19/20.

How to read the columns:

- "untraced numbers per attempt" counts the numbers `parseDeck` rejected, per attempt. "err" means the provider failed that attempt.
- "numbers only in full text" counts the numbers on an accepted input B deck that trace to the arXiv or PDF text and not to input A.
- "10-word spans copied from full text" counts runs of 10 or more words that a slide shares with the full text and not with input A.

Cost per deck, as medians over all cells, both attempts included. English is from run 3, the decks that runs 4 and 5 reuse:

| Cell                        | Tokens in | Tokens out | Seconds      |
| --------------------------- | --------- | ---------- | ------------ |
| English, input A            | 5,182     | 5,075      | 53 (max 112) |
| English, input B            | 13,331    | 4,888      | 53 (max 77)  |
| Vietnamese, input A (run 5) | 5,509     | 2,581      | 58 (max 85)  |
| Vietnamese, input B (run 5) | 13,746    | 4,846      | 58 (max 161) |

No attempt hit the 16,384 output-token cap. Input B costs about 2.5 times the input tokens of input A, with the same output.

## Run history

Each run changed one thing. Runs 1 to 3 ran the whole grid. Runs 4 and 5 reran only the Vietnamese decks.

| Run | Change                                                                                                                                                    | English pass (A, B) | Vietnamese pass (A, B) | Per paper, either input                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ---------------------- | ---------------------------------------------------------------------------------- |
| 1   | First prompts. The retry repeats the reject reasons.                                                                                                      | 4/10, 3/10          | 4/10, 3/10             | EN 5/10, VI 5/10                                                                   |
| 2   | Length targets at 85% of each cap, in characters and in words. Marks are 1 to 4 word noun phrases. A tone on every row. Identifiers are never translated. | 4/10, 2/10          | 3/10, 1/10             | EN 5/10, VI 3/10. 13 attempts lost to provider timeouts and 502s at concurrency 4. |
| 3   | Each over-cap reason quotes the text and the number of characters to cut. The retry fixes only the named fields. Concurrency 2.                           | 8/10, 7/10          | 5/10, 1/10             | EN 9/10, VI 5/10                                                                   |
| 4   | The Vietnamese step translates a map of strings. The skeleton is copied from the English deck.                                                            | same as run 3       | 6/10, 5/10             | EN 9/10, VI 8/10                                                                   |
| 5   | The Vietnamese retry describes the strings answer, not a deck. The house echo and title checks no longer judge glossary term names.                       | same as run 3       | 8/10, 6/10             | EN 9/10, VI 8/10. 2 attempts lost to provider 502s.                                |

What the failures were:

- **Caps.** Most rejects overshot a cap by 1 to 20 characters: idea 110, lede 200, title 36. Length targets alone (run 2) changed nothing. Quoting the over-long text in the retry (run 3) fixed it in most cells. With every cap 10% higher, 19 of 20 run 3 English cells would pass. That is a hypothetical, not the bar. The caps stay as DESIGN.md section 8 sets them, and changing them is the owner's call.
- **Marks.** A term was marked with a phrase the text did not contain, such as a whole sentence or a plural. The quoted retry and the 1 to 4 word rule fixed most of these.
- **Vietnamese skeleton.** When the model rewrote the whole deck as JSON, it often flattened single-node flow stages ("stage must be a list") or translated a `section` value. Run 4 removed that failure: the model now returns translated strings, and the code rebuilds the deck from the English skeleton.
- **Vietnamese draft checks** caught real problems: an untranslated title, a stutter ("thể thể"), and one invented number (`12` in a term's in-paper line).
- **Vietnamese retry and term checks (run 4 to run 5).** The retry asked the Vietnamese step to "return the whole corrected deck" and allowed dropping a term, but its answer is a string map with a fixed glossary. The house `echo` check also read each glossary term name as a headline and rejected method names that the prompt says to keep in English, such as "what-if request" and "dense-to-sparse on-policy distillation". Fixing both moved Vietnamese A from 6/10 to 8/10. The one remaining Vietnamese failure is 05429 B: the house glossary rule says to keep "model family" in English, and the translation did not.
- **Numbers.** Across all runs, the checker rejected 3 attempts for invented numbers, 4 numbers in all: run 1 17172 B English (2), run 3 05429 A English ("1" in a flow label) and 17172 B Vietnamese ("12" in run 4; an invented number again on the first attempt in run 5). No accepted deck has an untraced number. That holds by construction, because an untraced number rejects the deck.

## Numbers written as words

`parseDeck` reads digits, so "seven tasks" or "three quarters" passes unchecked. The `words` command of the eval script audits accepted English decks for two to twelve, twenty, hundred, thousand, half, quarter(s), double, twice and triple. It skips "one". A word counts as traced when the evidence has the word or its digit. The run 3 English decks, which runs 4 and 5 reuse, use: three, six, two, seven, five and quarters. All of them are traced. This trace is loose, because a lone digit is common in source text. Vietnamese was not audited, because "năm" and "một" are everyday words there.

## Question 2: abstract only (A) or full text (B)

The data, from the accepted English decks of run 3, which runs 4 and 5 reuse:

- **Pass rate.** It is about the same: English A 8/10, B 7/10. Input B fails slightly more often, on caps, because more source text makes the model write longer.
- **Limits slide.** It is present in 4 of 8 accepted A decks and 6 of 7 accepted B decks. Same-paper pairs gained one with B: 05429 (A failed, B has limits), 11463 (A none, B has one), 14777 (A none, B has one).
- **Concrete numbers.** 4 of 7 accepted B decks state numbers that only the full text has:
  - 05429: the 5 s and 10 s game protocols and the 60 to 180 s horizons
  - 11463: 43.55 and 40.15
  - 11844: 8K, 54.1, 79.9, 16.9 and 45.9
  - 17172: 22.3
  - The Universal Brain Model B deck of run 1: 5 numbers, among them the per-device NeuralBench scores 36.1 to 52.9, checked against the PDF text.
- **Quoting.** No copied 10-word span appears on any slide in any run. The full text went to the model only. Nothing in the run files or in this repository holds it.
- **Abstract-only decks.** A decks restate the abstract across slides. For example, 05429 A in run 1 has three slides that list the same three products, and slide 4 is a rows visual of "left eye, right eye". The Universal Brain Model is the exception, because its 14-tweet author thread carries the method (three quarters of each recording hidden) and the results (79% against 69% on sleep scoring).

So full text pays for the method, result and limits slides at about 2.5 times the input tokens. Pass rate does not separate A from B. The content does.

## Screens

Screenshots are in `/tmp/claude-1000/-home-duyet-project-aidr/e6b5ad33-4545-4587-a487-9b8e1611094c/scratchpad/unit1-shots/`. They show three decks from run 5: ubm A, 2612.11844 B and 2612.14777 B. Each deck has a sheet of all slides and a slide 3 desktop-and-phone view, in English and Vietnamese.

To make them, the generated decks went through an adapter into a copy of `proto/`:

- RichText becomes `{id|text}`.
- `takeaway` becomes `use`, with a "Why it matters" label when the kind is `matters`.
- A bar's `note` becomes `sub`.
- Grid cells become the letters v, m and a.

The prototype's page header, trend pill and author-video rail are still its Universal Brain Model placeholders. So the authors and stats in the 11844 and 14777 headers are not theirs. Only the slides are generated.

What I saw:

- I found no claim the input does not support in the parts I checked. I checked the Universal Brain Model claims ("three quarters", "large model coming soon", 79% against 69%, the per-device scores, "third to ninth" on clinical tasks) against the thread and the PDF text.
- Text overflows on dense slides. A lede near its 200-character cap, above a rows or flow visual with 4 or 5 entries, runs under the diagram. This shows in the sheet card, on the desktop card in Vietnamese, and on the phone card. Examples: 2612.14777 B slide 5 and 2612.11844 B slides 5 and 6 in Vietnamese, whose ledes are hidden behind their visuals. This is the overflow DESIGN.md section 2 predicted. Unit 4 needs a card that scrolls, or a lower lede cap when the visual has more than 3 entries.
- The prototype's term pattern `[a-z-]+` did not match ids with digits, such as `1080p-video`. The render copy widens it. The parser allows digits in term ids.

## Decisions taken in this unit

- **The `Deck` types match DESIGN.md section 3.** `PaperSource` does not exist yet, so `groundedOn` uses a local union `SourceKind` with the same literals.
- **The server computes `GlossaryTerm.slide`, 1-based,** from the first slide that marks the term. The model is never asked for it.
- **Caps on strings inside visuals were not in section 8, so this unit chose them:** label 40, detail 90, side text 110, big 20, tag 24, row text 110, bar label 32, note 40, unit 12, legend 60, term 40. Vietnamese gets 15% more, as section 8 says.
- **The number checker reads whole numbers, not digit runs.**
  - It reads the Vietnamese decimal comma and thousands point.
  - It scales k, M, B, nghìn, triệu and tỷ.
  - It checks bar values. It exempts the bar `max`, `cols` and `slide`, which are layout.
  - The existing `unsourcedNumbers` would accept "5 s" when the source says "0.5 s". A test pins this case.
  - It does not see numbers written as words, such as "three quarters".
- **Vietnamese is a translation of a string map, not a rewritten deck.** This is a change to the prompt format, not to a type. Run 3 measured the reason: the rewritten deck broke the English skeleton in most failing cells. The checks of section 8 still run on the rebuilt deck: skeleton, numbers, `looksVietnamese`, and the house draft checks. The draft checks are `draftIssuesByCheck` per slide and per term, with `length` and `repeat` off because they are tuned for news cards.
- **A rejected attempt gets one retry.** The retry carries the reasons, the rejected answer and a note for its language: the English note asks for the whole deck, and the Vietnamese note asks for the whole string map and says how "slide N" maps to its keys.
- **Draft checks on term pairs skip the title.** `echo` and `titleCase` still judge every slide title. They do not judge glossary term names, which are names, not headlines.
- **The local key is `ANYROUTER_LOCAL_API_KEY`, read through `scripts/bench-env.ts`, not `ANYROUTER_API_KEY`.** That is how every other local script loads its key. The production key is refused there on purpose (#656).
- **The Vietnamese glossary rules are the 11 active `translation_knowledge` rows.** They were read once from remote D1 with a SELECT.
- **The author posts were mapped by hand:**
  - ubm: @JeanRemiKing, an author, full thread
  - 2612.11222: @HyunwookEE, an author
  - 2612.17172: @DAGroupPKU, the lab
  - Aggregator accounts were left out.
- **Input B for the Universal Brain Model is the PDF text**, because it has no arXiv HTML.

## Not verified

- The grounding gate of section 8 (a review model rates idea and takeaway lines) is not built. Takeaway lines are where a model invents advice, and nothing here checks them beyond the numbers.
- The owner has not read 3 decks per language against the prototype.
- Whether these pass rates hold on papers the prompts were not tuned on.
- Whether a stronger chain would pass more often (question 3). Only `ANYROUTER_TLDR_MODEL` was run.
- Whether a real renderer fits the text. The screenshots come from the throwaway prototype, and only the sheet and slide 3 views were taken.

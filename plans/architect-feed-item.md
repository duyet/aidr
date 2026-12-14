# Architect: FeedItem (PLAN.md Boundary 6)

Status (2026-12-14, chore/plans-sweep): DONE. Steps 1-3 shipped (`source_lang`, `hasDayOgCopy`, `localizedTitle`); step 4 Full/Collapsed union is dd7e0161 on chore/plans-sweep.

Item status (2026-12-14):

- DONE: Steps 1-3 `source_lang` and `hasDayOgCopy`: `types.ts:37`, `feed-queries.ts:64,138`, `day-card-pick.ts:11`.
- DONE: `localizedTitle` uses `source_lang`: `display-title.ts:4,30`.
- DONE: Step 4 Full/Collapsed union: dd7e0161 (sweep). `FeedItem = FullFeedItem | CollapsedFeedItem`, `stripItemDetail` returns `CollapsedFeedItem`, /api JSON unchanged; two casts remain where a row is neither shape (`withGridSummaries` in `homepage-feed.ts`).

Goal: a feed row says what it is (full or collapsed) and what language its source is in, so no consumer guesses either. Readers see the same HTML and the same /api JSON, plus one added field.

## Current shape

One `FeedItem` (`src/lib/types.ts`) covers every row.

- Full rows: `getFeed`, `getItemsByIds`, `getDayArchive`, `getStory` (`mapStoryRow`). `/api/feed` and `/api/story` ship them, and the extension and iOS read them.
- Collapsed rows (SSR homepage, day archive, week pages) come from `getFeed({ detail: false })` in SQL or from `stripItemDetail` in JS. Both null `summary` and `summary_vi`, empty `sources`, and set `lazyDetail` to "the full row had any of the three".
- `lazyDetail` is the only signal that a row is collapsed: `undefined` full, `true` stripped with detail, `false` stripped and had none. Components test it with truthiness, so `false` and `undefined` read the same.
- `items.source_lang` (`NOT NULL DEFAULT 'en'`, migration 0023) was in no feed SELECT. `hasDayOgCopy` guessed the English card's eligibility from `looksVietnamese(title)`.
- Feed SELECTs: `ITEM_SELECT_BASE` (`feed-queries.ts`) and the `getStory` SQL (`story-queries.ts`). `og-cards.ts` reuses `mapStoryRow` with a narrower column list.

## Target types

```ts
interface FeedItemBase {
  /* today's fields */ source_lang: Lang;
}
interface FullFeedItem extends FeedItemBase {
  summary: string | null;
  summary_vi: string | null;
  sources: ItemSource[];
  lazyDetail?: undefined;
}
interface CollapsedFeedItem extends FeedItemBase {
  summary: null;
  summary_vi: null;
  sources: [];
  lazyDetail: boolean; // true: the full row has detail to fetch
}
type FeedItem = FullFeedItem | CollapsedFeedItem;
```

`source_lang` is `Lang`, never null: the column is NOT NULL, and a loader maps anything but `'vi'` to `'en'`.

## Migration steps

1. Characterization tests for `hasDayOgCopy`. Done (`test(day-card)`).
2. `source_lang` on `FeedItem`, selected in `ITEM_SELECT_BASE`, the story SQL and the og-card columns, mapped in `toFeedItem` and `mapStoryRow`. Every fixture literal gets it. Done. `/api/feed` and `/api/story` rows gain one key, `source_lang`.
3. `hasDayOgCopy` English branch reads `source_lang !== "vi"` instead of diacritics. Done. This is the named bug (the open half of plan 025): an English headline with a Vietnamese name stays on the English card, and a Vietnamese-source story with an ASCII title is kept off it. The Vietnamese branch still checks `title_vi` for diacritics: that is a translation-quality check, and `localizedTitle` (`display-title.ts`) guesses the same way for a source title with no `title_vi`.
4. Not done: split `FeedItem` into the union above. It changes the type of `summary`, `summary_vi` and `sources` on every reader and every fixture that spreads an item (`boundFeedResponse` assigns `item.summary`, tests build `{ ...item, summary }`). Nothing but `check-types` can say which of about 60 files break, and this run was told not to run it. Do it with one `check-types` pass: add the union, make `stripItemDetail` return `CollapsedFeedItem`, make `toFeedItem(row, detail)` return by overload, then fix what the compiler names. `lazyDetail` keeps its name and its `/api` absence, so no JSON changes.

## Left out

- `localizedTitle` and `pickTitle` still guess a Vietnamese source title from diacritics when `title_vi` is empty. With `source_lang` on the item, `pickTitle` can use it. It needs `display-title.ts` and every `localizedTitle` caller, so it is a separate step.
- `stripItemDetail` computes `lazyDetail` with JS truthiness where SQL trims (known, pinned in `feed-reads.integration.test.ts`).

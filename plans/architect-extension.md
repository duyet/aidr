# Architect: extension story display

Status (2026-12-14, ecb98a80): DONE. `apps/extension/js/display-story.js` plus test; commits a686781d and 8ede4007 (newtab renders from the view).

Boundary: `apps/extension/js/newtab.js` (PLAN.md "Boundaries" entry 11).

## Current shape

- `renderStoryRow(settings, story, ...)` and `renderLeadStory(settings, story)` get the whole settings object and the raw story JSON (`title`, `title_vi`, `summary`, `summary_vi`).
- Each calls `titleRows(story, settings)` and `summaryRows(story, settings)` itself, then re-derives `primaryLang`, falls back to `{text: story.title, lang: "en"}` when no row exists, and reads `titles[1]` / `summaries[1]` as the second language. The EN/VI rule is spread over these two renderers plus `matchesSelectedTag`, which reads `title_vi` again.
- `newtab.js` exports nothing, so none of this was testable.

## Target

`js/display-story.js` (pure, tested) owns the language rule:

```js
displayStory(story, settings) => {
  raw,                       // the story JSON, only for the story dialog, which normalises itself
  id, url, permalink, category, tags, sources, published_at, image_url, vote_net,
  lang,                      // leading language
  title: { lang, text, fallback },
  secondTitle: { lang, text } | null,
  summary: { lang, text } | null,
  secondSummary: { lang, text } | null,
  searchText: string[],      // lowercased title and title_vi, for the tag highlight
}
```

Renderers take `(settings, view, ...)` and render `view.title` and friends without choosing a language. `storyHref` takes the view. `matchesSelectedTag` reads `view.tags` and `view.searchText`.

The story dialog (`story-dialog.js`) keeps its own language rules; it is a separate surface and out of this change.

## Steps

1. Move `isBilingual`, `primaryLang`, `secondaryLang`, `titleRows`, `summaryRows` unchanged into `display-story.js`, with characterization tests for them.
2. Add `displayStory`, build views once in `renderStories`, switch both renderers and `matchesSelectedTag`, then delete the per-renderer fallback code.

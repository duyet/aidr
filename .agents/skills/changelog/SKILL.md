---
name: changelog
description: Keep aidr.today/changelog right after a user-visible change ships. Use when finishing a feature, UI change or fix readers can notice, when a release needs screenshots, or when asked to update or backfill the changelog from commits or release notes.
---

# Changelog

`/changelog` is one timeline for every surface: Website, Models & ranking, API & MCP, CLI, iPhone app, Chrome extension, Email & Telegram. It has search, filters (stage, product, feature, model) that live in the URL, an anchor per entry (`/changelog#ios-0.1.28`), an Atom feed (`/changelog.xml`) and screenshots per version. `/release` and `/release/vX.Y.Z` stay as the long release notes.

Nothing is written on the page itself. `apps/web/src/lib/changelog/entries.ts` assembles it from the sources below, so add your change to the right source.

## Where an entry comes from

| Product | Source | Who writes it |
|---|---|---|
| Website | `apps/web/src/content/releases/vX.Y.Z.ts` (title, intro, highlights, pictures) | you, with the `aidr-release-notes` skill |
| Website, before v0.1.0 | `EARLIER_ENTRIES` in `apps/web/src/content/releases/earlier.ts` | you |
| Models & ranking | `apps/web/src/content/releases/algorithm.ts` | you, in the same PR as the change |
| Email & Telegram | the release page's `changes` with scope `telegram`, `mail`, `facebook`, `notify` or `subscribe` | you |
| Chrome extension notes | `EXTENSION_ENTRIES` in `earlier.ts` | you |
| iPhone app, extension versions, API & MCP, CLI, email Worker | `apps/web/src/content/changelog/generated.json` | the generator |

Hand-written shape (`earlier.ts`, `algorithm.ts`): `{ date: "YYYY-MM-DD" or "YYYY-MM", text: { en, vi } }`, newest first (`vi` is for `/release`). The first English sentence becomes the entry title, so make it say what changed.

## The generator

`pnpm --filter @aidr/web changelog:generate` reads the release-please changelogs (`apps/{web,ios,extension,email}/CHANGELOG.md`) and rewrites `generated.json`. It is deterministic and calls no model. `.github/workflows/changelog.yml` runs it when a release PR is merged and commits the result to master.

Rules (`apps/web/src/lib/changelog/generate.ts`, tested in `generate.test.ts`):

- Features become New, fixes Fixed, performance Improved. Refactors, styles, dependencies, docs, chores, CI and tests are left out.
- A line that names code or tooling is left out: an identifier, a URL path, a flag, or words such as CI, lint, test, workflow, fixture, App Store listing.
- The scope, commit hash and PR number are cut. The line starts with a capital and ends with a full stop.
- A website line is kept only for scope `api`, `mcp` (API & MCP) or `cli` (CLI). The rest of the website is covered by the release page, and ranking by `algorithm.ts`.

So write commit subjects for readers: `feat(ios): open the original article in one tap`, not `feat(ios): add openURL to StoryActions`. To change what is kept, change the rules and their test, never the JSON by hand (the next run would undo it).

## English only

The page, its feed and its OG image are English for every reader, `?lang=vi` included (owner decision, the one exception to the no-fallback rule). Write no Vietnamese for the changelog and never hand-edit `generated.json`. The sources in `content/releases/` keep their `vi` because `/release` shows it.

## Screenshots

A history, one folder per version, never replaced: `apps/web/public/media/changelog/<product>/v<version>/<screen>-<lang>.webp` (`product` is `ios`, `website` or `extension`). An iPhone or generated entry picks up the folder of its version and shows the `-en` file. A website entry also shows its release page's cover and highlight pictures.

```bash
# iPhone: from the downloaded appstore-screenshots artifact of ios-screenshots.yml
pnpm --filter @aidr/web changelog:screenshots import-ios --version 0.1.29 --dir <artifact>
# Website: headless Chrome on the live home page (set CHROME_BIN)
pnpm --filter @aidr/web changelog:screenshots capture-web --version 0.1.24
# After adding or removing a file by hand: rebuild the manifest, check the budget
pnpm --filter @aidr/web changelog:screenshots sync
```

The workflow does both for a new release. It takes the iPhone capture only when the newest green `ios-screenshots` run built a commit that is in this release and not in the one before, so dispatch `ios-screenshots.yml` before merging an iOS release PR whose screens changed. Only real captures go in: no mockups, and no picture from another version. `screenshots.test.ts` holds each file to 250 KB and the folder to 16 MB.

## What belongs

New pages, features, UI changes and fixes a reader can notice. Skip lint, CI, refactors, dependency bumps and secrets plumbing.

## Style

- One or two sentences in reader language: the benefit, not the mechanism.
- No commit hashes, PR numbers, file names or jargon ("endpoint", "wasm", "migration").
- Plain sentences, no headings, no emoji. Match the entries already there.

## Verify

```bash
pnpm exec biome check apps/web/src/content apps/web/src/lib/changelog
pnpm --filter @aidr/web exec vitest run src/lib/changelog src/routes/-changelog.test.tsx
```

Then load `/changelog` on the dev server, tick a filter, and open a screenshot.

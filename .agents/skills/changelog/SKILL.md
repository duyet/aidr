---

name: changelog
description: Keep aidr.today/changelog right after a user-visible change ships. Use when finishing a feature, UI change or fix readers can notice, when a release needs screenshots, or when asked to update or backfill the changelog from commits or release notes.
---

# Changelog

`/changelog` is one English-only timeline for every surface. `apps/web/src/lib/changelog/entries.ts` assembles it, so add your change to the right source and never write on the page itself. `/release` keeps the long notes.

| Change                                                         | Source                                                                                                                                |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Website                                                        | `apps/web/src/content/releases/vX.Y.Z.ts`, with the `aidr-release-notes` skill                                                        |
| Model chain, ranking, prompts                                  | `apps/web/src/content/releases/algorithm.ts`, in the same PR as the change                                                            |
| Email, Telegram, Facebook                                      | the release page's `changes` with scope `telegram`, `mail`, `facebook`, `notify` or `subscribe`                                       |
| Notes before v0.1.0, extension notes                           | `EARLIER_ENTRIES` and `EXTENSION_ENTRIES` in `apps/web/src/content/releases/earlier.ts`                                               |
| iPhone app, extension versions, API and MCP, CLI, email Worker | `apps/web/src/content/changelog/generated.json`, from `pnpm --filter @aidr/web changelog:generate` over the release-please changelogs |

Never hand-edit `generated.json`: the next run undoes it. To change what it keeps, change `generate.ts` and `generate.test.ts`. Write commit subjects for readers (`feat(ios): open the original article in one tap`, not `add openURL to StoryActions`), since release-please subjects become the entries.

## What belongs

New pages, features, UI changes and fixes a reader can notice. Skip lint, CI, refactors, dependency bumps and secrets plumbing. Write one or two sentences about the benefit, not the mechanism, and match the entries already there.

## Screenshots

One folder per version, never replaced, real captures only (no mockups, no picture from another version): `apps/web/public/media/changelog/<product>/v<version>/<screen>-<lang>.webp`. `pnpm --filter @aidr/web changelog:screenshots` has `import-ios`, `capture-web` and `sync`, which rebuilds the manifest after a hand change. The release workflow takes the iPhone capture only when the newest green `ios-screenshots` run built a commit in this release, so dispatch `ios-screenshots.yml` before merging an iOS release PR whose screens changed.

## Verify

`pnpm --filter @aidr/web exec vitest run src/lib/changelog src/routes/-changelog.test.tsx`, then load `/changelog` on the dev server, tick a filter and open a screenshot.

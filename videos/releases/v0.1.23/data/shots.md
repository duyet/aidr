# Shots

Source: GitHub Actions `ios-screenshots` run 48019015770 (master, 2026-12-08), artifact `appstore-screenshots`, folder `screenshots/6.3/` (iPhone 17 Pro, 1206x2622, status bar 9:41). The same captures are on aidr.today/ios (commit 688f7dc1).

```bash
gh run download 48019015770 -R duyet/aidr -n appstore-screenshots -D <dir>
```

`capture.mjs` does this and copies the five shots the film uses into `capture/` as `<slug>-<lang>.png`:

| File in capture/ | Artifact file | Scene |
|---|---|---|
| share-en.png, share-vi.png | 04-share | 1 |
| story-en.png, story-vi.png | 03-story | 2, 3 |
| today-en.png, today-vi.png | 02-today | 3 |
| customize-en.png, customize-vi.png | 07-customize | 4 |
| notifications-en.png, notifications-vi.png | 08-notifications | 4 |

The stories in these shots come from the App Store fixture (`apps/ios/AIDR/Resources/Fixtures/appstore.json`, see `apps/ios/AppStore/screenshots.md` "Fixture rule"). Strings drawn by the film itself: "Pull for next story" / "Kéo để xem tin tiếp theo" from `apps/ios/AIDR/Story/StoryPullHint.swift`; the 140 and 160 character limits in `youtube.md` from `apps/web/src/content/releases/v0.1.23.ts`.

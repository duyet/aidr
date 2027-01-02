# AI;DR for iPhone

Native SwiftUI app for [aidr.today](https://aidr.today). It reads the public JSON API (`/api/feed`, `/api/public`, `/api/story/:id`, `/api/week/:week`), paints the last good edition from disk at launch, then refreshes. Plan: [`plans/ios-app.md`](../../plans/ios-app.md). [App Store](https://apps.apple.com/us/app/ai-dr-daily-ai-news/id6840882766), [TestFlight](https://testflight.apple.com/join/PJHB5ReB), showcase page [aidr.today/ios](https://aidr.today/ios). Release notes: [`CHANGELOG.md`](CHANGELOG.md).

The showcase pictures in `apps/web/public/media/ios/` are live-edition captures from `ios-screenshots.yml` (guideline 5.2 risk in `AppStore/screenshots.md`). Refresh them from the `appstore-screenshots` artifact with `python3 apps/ios/scripts/make-site-shots.py <artifact dir>`.

## Build and verify

`project.yml` is the XcodeGen spec and no `.xcodeproj` is committed. Each target globs its folder, so new files need no spec change. There is no Mac here: `.github/workflows/ios.yml` builds, tests, archives and uploads, and the `verify-aidr-ios` skill drives it (`drive`, `perf`, `shots`, `appstore`, `feedback`). A newer push cancels the older run, and a dispatch is never cancelled by a push. On a Mac: `brew install xcodegen`, then `xcodegen generate` in `apps/ios`, and set your team under Signing & Capabilities. Never commit the generated project.

AIDRKit is one dynamic framework, embedded in the app only. The share extension, the action extension, the widget and the unit tests link it and load that copy (`@executable_path/../../Frameworks`). Do not embed a second copy in an extension: the unsigned IPA counts every copy, and four static copies were what put it over the size budget.

## Logo

The logo is the ";" of the site's wordmark. `scripts/make-app-icon.py` cuts it from `apps/web/public/favicon.svg` and writes the three app icons (light, dark, tinted), the launch image and `AIDRKit/Sources/AIDRKit/BrandGlyph.swift`, the shape `BrandMark` draws everywhere in the app. Never edit those by hand: change the script and run it (needs Pillow and a Chrome, `CHROME_BIN`). The launch screen shows the mark on the page color. `BrandLoadingView` draws the same mark in the same place while a first edition loads.

## Share image backgrounds

The ten built-in photos in `AIDR/Resources/Assets.xcassets/SharePhoto-*.imageset` were generated with FLUX.1 schnell (Apache-2.0), whose license allows shipping the output. The "+" swatch opens `PhotosPicker`, which runs out of process, so the app asks for no photo-library read permission (only `NSPhotoLibraryAddUsageDescription`, for Save Image).

## Accounts

Signing in is optional. Every screen works signed out. Settings, Privacy holds Delete account while signed in, as App Store guideline 5.1.1(v) requires. The code is in `AIDR/Account/`, on [clerk-ios](https://github.com/clerk/clerk-ios) through SwiftPM.

- **Instance.** Clerk application `app_3IrnI6WK9DV7P5ghCnqrVTKzrQB`, its production instance, in Debug and Release alike. The publishable key in `AccountSetup.swift` is public. The secret key never goes in the app.
- **Proxy.** The key's own Frontend API host `clerk.aidr.today` returns Cloudflare error 1000, so the SDK goes through `https://aidr.today/__clerk` (`proxyUrl`), the same Worker proxy the website uses.
- **Native app.** The instance has the Native API on, with App ID Prefix `P4A6CR6C3X` (the Team ID) and Bundle ID `oneni.aidr.app`. `/__clerk/.well-known/apple-app-site-association` serves the matching `webcredentials` entry.
- **Associated Domains.** `AIDR.entitlements` asks for `webcredentials:aidr.today/__clerk`. Apple's format is a host with no path, so iOS may never match it. This affects only password AutoFill and passkeys. The entitlement and `aps-environment` apply to Release only, so Debug stays unsigned for simulator tests. The TestFlight job checks the capability (`node scripts/ci-signing.mjs capabilities`).
- **Sign-in methods.** Email code, password, GitHub and X. Sign in with Apple is missing, and guideline 4.8 asks for it next to GitHub and X.

## Story questions

"Ask about this story" (`AIDR/StoryAgent/`, `StoryAgentClient.swift` and `StoryAgentModel.swift` in AIDRKit) shows on a story only for a signed-in reader and only while `/api/me/agent` says it is on (`AGENT_ENABLED` in `apps/web/wrangler.toml`). The first tap opens a consent screen that names the data and each company that gets it. When that text changes, raise `StoryAgentConsent.version` and the server's `AGENT_CONSENT_VERSION` together: an app and a server on different versions offer nothing. Settings, Privacy, Story questions shows and deletes what is stored.

## Share sheet

`AIDRShare` (`oneni.aidr.app.share`) is the icon in the top row of the share sheet. `AIDRAction` (`oneni.aidr.app.action`) is the row in the list under the link, the one Edit Actions shows. Both are named "Send to AI;DR" (Vietnamese: "Gửi cho AI;DR"). The first time, the reader turns one of them on. Either one sends the link. Each appears for a link or for text, even when the other app also attaches a preview or a second URL. It posts one shared http(s) link to `POST /api/contribute`, with the page title when the sharing app supplies one (the server crawls the page otherwise), and shows a single line: sent, rate limited, could not be sent, or not a link. The anonymous id is the extension's own. The share extension does not use an App Group, and there is no second review screen.

## Widgets

`AIDRWidget` (`oneni.aidr.app.widget`) is one widget in every Home Screen size and the three Lock Screen shapes (round, rectangle, one line). The person picks what it shows (News, Paper of the day, Models), a layout (Brief, Lead story, Grid, Stack), white or yellow, pictures, and the most stories to show. The raw values of those settings are saved with each placed widget: do not rename them, or the widget kind.

`WidgetCard` in AIDRKit does all the drawing. It fits whole headlines first and drops stories, the summary and the picture before it cuts one. With clear or tinted icons iOS keeps only the opacity of a view, so the card then draws larger text and no picture. `AIDRWidget/TodayWidget.swift` adds what only WidgetKit has: settings, timeline, links and the arrow. No UI test can place a widget, so `WidgetCardTests` draws each size, and `ios.yml` puts the pictures in the `ios-screenshots` artifact (`widget-*.png`). Links, the arrow and the one-line Lock Screen shape still need a look on a phone.

Today and Models write `widget-snapshot.json` into the app group `group.oneni.aidr.app` when they have loaded: the stories, their language, the day, the story count and the time. The widget only reads that file. An older file still decodes, and an old copy says when it was saved. A tap opens `aidr://story?id=…`, `aidr://paper?date=…` or `aidr://today?timeline=…`. Debug stays unsigned, so the group exists only on the Release build.

## TestFlight

A tagged release uploads, not every master push. release-please keeps the app on its own config (`.github/release-please-ios.json`) and manifest, apart from `web-v*`, `aidr-v*` and `email-v*`, and the app stays on 0.1.x. Merging `chore(ios): release 0.1.x` tags `ios-v0.1.x`, writes `apps/ios/CHANGELOG.md` and dispatches `ios.yml` on the tag. Its `testflight` job archives, signs, uploads and files the build with testers, and opens one `[testflight-upload <build>] <tag> did not land` issue when the build is missing or rejected. Beta App Review is submitted only when the GitHub secret `ASC_CONTACT_PHONE` is set in international form. The number stays out of git. Push Notifications is enabled on the App ID. The app registers when notifications are on. The token, a random install id, the language, the push kinds, the topics while "Only my topics" is on, the time zone and the app version go to `/api/push/devices` with no account, and turning notifications off deletes them.

Once that build is with testers, `ios-review-gate.yml` waits 30 minutes. If no tester note or crash arrives in that window, it submits the version for App Store review. Feedback, or a version already in review, holds the submission and the next check (every 15 minutes) tries again; the log names that version, its state and when it was submitted. A manual run with `replace_waiting=true` may withdraw a version that is still `WAITING_FOR_REVIEW` and was submitted under 24 hours ago, then submit the newer quiet build; the schedule never withdraws. A missing editable version is created from `AppStore/` first (`asc-listing.mjs --apply`), then submitted.

One-time setup, by the owner:

1. Join the Apple Developer Program as an individual with a two-factor Apple ID.
2. Register the explicit App ID `oneni.aidr.app`. The share extension id `oneni.aidr.app.share`, the action extension id `oneni.aidr.app.action` and the widget id `oneni.aidr.app.widget` are created by `scripts/ci-signing.mjs` on the first signed archive. The share and action extensions get no push, associated domains, or Sign in with Apple. The app and the widget get the App Groups capability from that script. The group identifier `group.oneni.aidr.app` is not created by the API: register it once under Identifiers → App Groups, then assign it to both App IDs. Until that is done, the profile has no group and the signed archive fails the entitlement check.
3. Create the app record in App Store Connect (iOS, SKU `aidr-ios`, bundle id `oneni.aidr.app`, which cannot change later).
4. Make an App Store Connect API team key with access **Admin**, because cloud signing creates the distribution certificate and profile. Download the `.p8` once and note the Key ID and Issuer ID.
5. Set `ASC_KEY_ID`, `ASC_ISSUER_ID`, `APPLE_TEAM_ID` and `ASC_KEY_P8` as GitHub secrets, with `pnpm sync-env --github` from `.env.local` or `gh secret set`.
6. Add yourself to the Internal group and install the TestFlight app. An external group needs Beta App Review.

The App Store listing, privacy answers and review notes are in [`AppStore/`](AppStore/), with the checklist in [`AppStore/checklist.md`](AppStore/checklist.md).

### When a release does not land

Read the issue, then the run's step summary.

- **Confirm or tester step failed, or the upload timed out:** `gh run rerun <run id> --failed`. The re-run keeps the build number and its Preflight skips the archive and upload when App Store Connect already has that build. This holds only for runs started after Preflight was added. For an older run, re-ship from master.
- **The pipeline was broken when the tag was cut** (signing, scripts): fix it on master, then `gh workflow run ios.yml --ref master -f release_tag=ios-v0.1.10 -f upload_only=true`. Preflight fails when the tag's `project.yml` has another `MARKETING_VERSION`, or when the tag predates manual signing (before `ios-v0.1.9`). Cut the next release for those.
- **The app code is wrong:** fix it on master and cut the next release.

## Install the IPA with Sideloadly

The IPA is unsigned and Sideloadly signs it with your Apple ID (a free ID gives a 7-day profile). Download `https://github.com/duyet/aidr/releases/download/ios-latest/AIDR-unsigned.ipa` (every master build that passes its unit tests replaces it), connect the iPhone, turn on Developer Mode (iOS 16 or later), drag the IPA into [Sideloadly](https://sideloadly.io), enter your Apple ID, press Start, then trust the profile under Settings, General, VPN & Device Management.

## Rules

- Topic colors and highlights are ports of `apps/web/src/lib/topic-color.ts`, `highlight.ts` and `keyword-highlight.ts`. After changing those, rerun `npx tsx apps/ios/scripts/make-golden.ts` and let `GoldenTests` show where the Swift side drifts.
- Fixtures are production responses. Refresh them by saving `/api/feed?days=3`, `/api/public`, `/api/story/:id` and `/api/week/:week` into `AIDRKitTests/Fixtures/`, then regenerate `golden.json` and update the dates and counts `ModelTests` pins.

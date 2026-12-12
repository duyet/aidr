# AI;DR for iPhone

Native SwiftUI app for [aidr.today](https://aidr.today). It reads the public JSON
API (`/api/feed`, `/api/public`, `/api/story/:id`, `/api/week/:week`), paints
the last good edition from disk at launch, then refreshes. The plan lives in
[`plans/ios-app.md`](../../plans/ios-app.md).

On the [App Store](https://apps.apple.com/app/id6840882766). Upcoming builds: [TestFlight](https://testflight.apple.com/join/PJHB5ReB). Showcase page: [aidr.today/ios](https://aidr.today/ios).

<p>
<img src="../web/public/media/ios/today-en.webp" alt="Today: the day's brief" width="160">
<img src="../web/public/media/ios/brief-en.webp" alt="Feed: one story at a time" width="160">
<img src="../web/public/media/ios/story-en.webp" alt="A story with its sources" width="160">
<img src="../web/public/media/ios/share-en.webp" alt="Make a share card your way" width="160">
<img src="../web/public/media/ios/calendar-en.webp" alt="Every past edition" width="160">
</p>

The pictures are captures of the live edition of the day with its real story pictures (`ios-screenshots.yml`, guideline 5.2 risk in `AppStore/screenshots.md`), resized to 600 px WebP in `apps/web/public/media/ios/`, one set per language. To refresh them, download the `appstore-screenshots` artifact of an `ios-screenshots` run and run `python3 apps/ios/scripts/make-site-shots.py <artifact dir>`: it writes `today`, `brief` (the Feed shot), `story`, `share`, `calendar` and `customize` in `-en` and `-vi` at 600 px (needs Pillow; test: `python3 -m unittest apps/ios/scripts/make_site_shots_test.py`).

| | |
|---|---|
| Bundle id | `oneni.aidr.app` |
| Minimum iOS | 18.0 |
| Swift | 6, strict concurrency |
| Version | `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in `project.yml` |
| Release notes | [`CHANGELOG.md`](CHANGELOG.md) |

## Layout

| Path | What it is |
|---|---|
| `project.yml` | XcodeGen spec. No `.xcodeproj` is committed. Each target globs its folder, so new files need no spec change. |
| `AIDR/` | The app target: `App/RootView.swift` (tab root), `Today/`. Text uses the iOS system font (SF Pro, New York, SF Pro Rounded); no fonts ship in the bundle. |
| `AIDRKit/` | Local Swift package: models, `APIClient`, `ContentCache` and `ContentClient` (the on-disk cache and its conditional fetches), `Highlight`, `Topic` colors, `Theme`. |
| `AIDRKitTests/` | Unit tests, hosted in the app. `Fixtures/` holds production JSON. |
| `AIDRUITests/` | The screenshot journey: Today in VI and EN, and an offline relaunch. |
| `scripts/` | CI helpers and `make-golden.ts`. |

## Logo

The logo is the ";" of the site's wordmark. `scripts/make-app-icon.py` cuts it from `apps/web/public/favicon.svg` and writes the three app icons (light, dark, tinted), the launch image and `AIDRKit/Sources/AIDRKit/BrandGlyph.swift`, the shape `BrandMark` draws everywhere in the app. Never edit those by hand: change the script and run it (needs Pillow and a Chrome, `CHROME_BIN`). The launch screen shows the mark on the page color. `BrandLoadingView` draws the same mark in the same place while a first edition loads.

## Build on CI (no Mac needed)

`.github/workflows/ios.yml` runs on pushes to `master` and `feat/ios-*` branches that touch
`apps/ios/**`, and on demand:

```bash
gh workflow run ios.yml --ref feat/ios-app
```

The test jobs run on `macos-26` with Xcode 26.6 (iOS 26.5 SDK):

| Job | What it does |
|---|---|
| `build` | Compiles app and tests once, runs the unit tests |
| `ui` (3 shards) | Runs the UI journey from those products. `scripts/ui-shards.py` splits it by test class; the last shard takes every class not listed |
| `perf` | Performance tests (master and dispatches) |
| `archive` | Unsigned Release archive |
| `report` | Merges the results, checks the perf budgets, appends `ios-metrics`, publishes `ios-latest` |
| `release-smoke` | Launches the Release configuration |

A newer push cancels the older run, on master too. Dispatches are never
cancelled by a push. XcodeGen is a pinned, checksummed release
(`scripts/install-xcodegen.sh`). Artifacts:

- `ios-screenshots`: `today-vi.png`, `today-en.png`, `today-offline.png`
- `AIDR-unsigned-ipa`: `AIDR-unsigned.ipa` (`Payload/AIDR.app`)
- `test-summary`: `summary.md`, the xcresult summaries as JSON, and the build logs

`.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive` pushes the branch,
waits for the run and downloads all three.

## Share image backgrounds

"Share as image" offers the blurred story image, ten built-in photos, the reader's own photo, six gradients and six solids.

- The ten photos (`fog`, `ocean`, `dusk`, `city`, `leaves`, `dunes`, `aurora`, `paper`, `concrete`, `bloom`) are 768x1344 JPEGs in `AIDR/Resources/Assets.xcassets/SharePhoto-*.imageset`, about 600 KB in total. They were generated with FLUX.1 schnell (Apache-2.0), whose license allows shipping the output in the app.
- The "+" swatch opens `PhotosPicker`, which runs out of process, so the app asks for no photo-library read permission (only `NSPhotoLibraryAddUsageDescription`, for Save Image). The pick is downscaled to 1600 px on its long side and saved as `Application Support/AIDR/share/custom.jpg`, excluded from backup.
- The last background, aspect, padding, corner and shadow are saved in UserDefaults (`aidr.share.style`) and restored at the next open. Blur with no story image, or a missing custom file, opens on the first photo (`ShareCardMemory`).

## Accounts

Signing in is optional. Every screen works signed out, and nothing asks for an
account. Settings, Account (Tài khoản) shows Sign in when signed out. It opens
Clerk's prebuilt `AuthView` in a sheet. Signed in, it shows the name and email
and Sign out. Settings, Privacy holds Delete account, shown only while signed
in. It asks first, then deletes the Clerk user through the SDK
(`User.delete()`), as App Store guideline 5.1.1(v) requires.

- **SDK.** [clerk-ios](https://github.com/clerk/clerk-ios) from 1.8.0 through
  SwiftPM (`project.yml`, products `ClerkKit` and `ClerkKitUI`). `AIDRApp`
  calls `AccountSetup.configure()` first at launch and puts `Clerk.shared` in
  the environment. The code is in `AIDR/Account/`.
- **Instance.** Clerk application `app_3IrnI6WK9DV7P5ghCnqrVTKzrQB`, its
  production instance, in Debug and Release alike. No development key is set up
  for the app. The publishable key is in `AccountSetup.swift`. It is public and
  names the instance only. The secret key never goes in the app.
- **Proxy.** The key's own Frontend API host, `clerk.aidr.today`, returns
  Cloudflare error 1000. So the SDK goes through `https://aidr.today/__clerk`
  (`proxyUrl`), the same Worker proxy the website uses.
- **Native app.** The production instance has the Native API on and knows the app
  as App ID Prefix `P4A6CR6C3X` (the Team ID) and Bundle ID `oneni.aidr.app`.
  `https://aidr.today/__clerk/.well-known/apple-app-site-association` serves
  `{"webcredentials":{"apps":["P4A6CR6C3X.oneni.aidr.app"]}}`, which matches.
- **Associated Domains.** `AIDR.entitlements` asks for
  `webcredentials:aidr.today/__clerk`. Apple's format is a host with no path,
  so iOS may never match this entry. Serving the same file at
  `https://aidr.today/.well-known/apple-app-site-association` and listing
  `webcredentials:aidr.today` would. It only affects password AutoFill and
  passkeys, not sign-in itself. Like `aps-environment`, the entitlement
  applies to Release only, so Debug stays unsigned for the simulator tests. The
  App ID `oneni.aidr.app` has the Associated Domains capability. The TestFlight
  job checks it (`node scripts/ci-signing.mjs capabilities` runs only that
  check). It replaces the App Store profile when the profile was made before the
  capability was on.
- **Sign-in methods.** The instance offers email code, password, GitHub and X.
  It does not offer Sign in with Apple yet. App Store guideline 4.8 asks for it
  next to GitHub and X.

## TestFlight

TestFlight uploads a tagged release, not every master push. release-please
keeps the iPhone app on its own config (`.github/release-please-ios.json`)
and manifest (`.github/.release-please-ios.json`), separate from the website
(`web-v*`), the Chrome extension (`aidr-v*`) and the email Worker (`email-v*`).
The app stays on 0.1.x: every release is a patch. An agent merges
`chore(ios): release 0.1.x` when master has a feature or a fix a tester would
notice since the last `ios-v*` tag, and iOS CI for that work is green. A
CI-only or docs-only diff waits. That merge tags `ios-v0.1.x`, writes
`apps/ios/CHANGELOG.md`, and dispatches `ios.yml` on that tag. The job
archives that commit, signs it, uploads it, and files the build with testers.
What to Test is the release changelog, or the recent feature and fix subjects
when the dispatch has no `ios-v` tag. The Test Information form is filled with
feedback email `me@duyet.net`, `https://aidr.today`, and
`https://aidr.today/privacy`. The build is added to the Internal and External
groups (created if missing). Internal testers can install when processing
finishes. External testers can install after Apple approves Beta App Review.
That review is submitted only when the GitHub secret `ASC_CONTACT_PHONE` is
set in international form (`+` and a country code). The number stays out of
git. Add people to the two groups once in App Store Connect. Later builds are
attached for you. The marketing version is `MARKETING_VERSION` in
`project.yml`. The build number is the Actions run number. A new dispatch of
the same 0.1.x is a new build; a re-run of a failed job keeps its number. The
`testflight` job is the only one a `release_tag` dispatch runs, so a failed UI
test does not skip the upload (the tag is a commit master CI already tested). The upload
steps skip until the secrets below exist. After the upload, the job asks App
Store Connect for that build number every 30 seconds for up to 20 minutes.
Apple has taken close to 3 minutes to create the record. The uploads of
0.1.5, 0.1.7 and 0.1.10 succeeded and a shorter check reported them missing;
builds 166 and 213 were in App Store Connect later. A build that is
still processing is a success. A missing or rejected build fails the job and
opens one `[testflight-upload <build>] <tag> did not land` issue per tag. It
names the step that failed and the command to run. A second failed run for the
same tag comments on that issue, and the run that lands the tag closes it.

TestFlight crash feedback, tester feedback and failed builds are pulled every
two hours by `.github/workflows/issue-intake.yml` (the `aidr-issue-loop`
skill). A new crash opens a GitHub issue titled `[testflight-crash …]`. The
same app frame does not open a second issue. Tester email addresses are left
out. Apple can also send a webhook for the same feed. The pull is the path
that runs here.

Push Notifications is enabled on the App ID. The Release archive requests
`aps-environment` of `production` (`AIDR/AIDR.entitlements`). Debug builds omit
that entitlement so the simulator tests do not need a push profile. The app
does not register a device token yet. An APNs auth key is created once under
Certificates, Identifiers & Profiles, Keys. One key covers every app.

One-time setup:

1. **Join the Apple Developer Program** ($99 a year) at
   [developer.apple.com/programs/enroll](https://developer.apple.com/programs/enroll),
   as an individual, with an Apple ID that has two-factor authentication. Apple
   may ask for ID checks in the Apple Developer app. Approval can take up to 48
   hours.
2. **Register the bundle id.** In
   [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list),
   add an App ID, explicit, `oneni.aidr.app`. No extra capabilities.
3. **Create the app record.** In [App Store Connect](https://appstoreconnect.apple.com),
   Apps, then + and New App: platform iOS, name, primary language, bundle id
   `oneni.aidr.app`, SKU `aidr-ios`. The bundle id cannot change after this.
4. **Make an API key.** App Store Connect, Users and Access, Integrations, App
   Store Connect API, Team Keys, then +. Access **Admin**: cloud signing creates
   the distribution certificate and profile, which needs Admin. Download the
   `.p8` file (only once) and note the Key ID and the Issuer ID on that page.
5. **Find the Team ID** under Membership details at
   [developer.apple.com/account](https://developer.apple.com/account).
6. **Add the secrets.** Either fill the four `ASC_*` / `APPLE_TEAM_ID` lines in
   the root `.env.local` (see `.env.example`) and run `pnpm sync-env --github`,
   or set them by hand:

   ```bash
   gh secret set ASC_KEY_ID --body <key id>
   gh secret set ASC_ISSUER_ID --body <issuer id>
   gh secret set APPLE_TEAM_ID --body <team id>
   gh secret set ASC_KEY_P8 < AuthKey_<key id>.p8
   ```

7. **Upload a build:** merge the open `chore(ios): release 0.1.x` pull
   request. release-please tags it and starts the upload. To send a tag that
   already exists, see "When a release does not land" below.
   Apple processes it for 5 to 30 minutes. `ITSAppUsesNonExemptEncryption = NO`
   answers export compliance.
8. **Install on the iPhone.** App Store Connect, the app, TestFlight, Internal
   Testing: create a group and add yourself. Install the TestFlight app on the
   iPhone, sign in with the same Apple ID and accept the invite. Later builds
   appear there by themselves. Internal testers (up to 100 team members) need no
   review; an external group needs Beta App Review first.

The App Store listing, privacy answers and review notes are in
[`AppStore/`](AppStore/), with the submission checklist in
[`AppStore/checklist.md`](AppStore/checklist.md).

### When a release does not land

Read the issue, then the run's step summary. In order:

- **Confirm or tester step failed, or the upload timed out:**
  `gh run rerun <run id> --failed`. The re-run keeps the build number, and its
  Preflight step skips the archive and the upload when App Store Connect
  already has that build. It then confirms and files the build with testers.
  An upload attempt that gets "Redundant Binary Upload" counts as uploaded.
  This holds for runs started after Preflight was added: re-running an older
  run uses its old workflow and uploads the same build number again, so re-ship
  from master instead.
- **The pipeline was broken when the tag was cut** (signing, scripts): fix it
  on master, then re-ship the tag with master's workflow:

  ```bash
  gh workflow run ios.yml --ref master -f release_tag=ios-v0.1.10 -f upload_only=true
  ```

  Both jobs check out the tag's source. The `testflight` job takes
  `apps/ios/scripts` from the dispatched ref. Preflight fails when the tag's
  `project.yml` has another `MARKETING_VERSION`, or when it predates manual
  signing (tags before `ios-v0.1.9`). Those cannot be re-shipped: cut the next
  release instead. To run the tests on a tag, dispatch with `--ref <tag>` and no `release_tag`.
- **The app code is wrong:** fix it on master and cut the next release. A newer
  build replaces an older one for testers, so an old tag rarely needs re-shipping.

The UI journey reads live `aidr.today`, so a failed UI test runs once more
(`-retry-tests-on-failure -test-iterations 2`). A test that fails twice fails
the run. A test that passes on the second try leaves a "passed on retry"
warning on the run and a row in the step summary.

## Install the IPA with Sideloadly

The IPA is unsigned. Sideloadly signs it with your Apple ID on the way to the
phone. A free Apple ID gives a 7-day profile; reinstall after that.

1. Download the newest IPA: https://github.com/duyet/aidr/releases/download/ios-latest/AIDR-unsigned.ipa (every master build that compiles and passes its unit tests replaces it). Older builds are on each CI run page as the `AIDR-unsigned-ipa` artifact.
2. Install Sideloadly from [sideloadly.io](https://sideloadly.io) on macOS or Windows (Windows also needs iTunes and iCloud from Apple's site, not the Microsoft Store).
3. Connect the iPhone by cable, unlock it and tap Trust.
4. On iOS 16 or later turn on Settings, Privacy & Security, Developer Mode, then restart the phone and confirm.
5. Open Sideloadly, drag `AIDR-unsigned.ipa` into it, pick the iPhone, and enter your Apple ID.
6. Under Advanced options leave the bundle id as is, or let Sideloadly change it if `oneni.aidr.app` is taken on your account.
7. Press Start. Enter the Apple ID password or app-specific password when asked.
8. On the phone open Settings, General, VPN & Device Management, tap your Apple ID and Trust.
9. Open AI;DR. Today paints the edition; pull down to refresh.

## Build locally on a Mac

Needs Xcode 26 or later and XcodeGen.

```bash
brew install xcodegen
cd apps/ios
xcodegen generate
open AIDR.xcodeproj
```

Run the tests from the command line:

```bash
xcodebuild test -project AIDR.xcodeproj -scheme AIDR \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro'
```

To run on a device, set your team under Signing & Capabilities. Do not commit
the generated project.

## Rules

- VI and EN never fall back to each other. A VI reader with no Vietnamese
  AI;DR sees an empty state, not the English bullets (`Digest.bullets`).
- Topic colors and highlights are ports of `apps/web/src/lib/topic-color.ts`,
  `highlight.ts` and `keyword-highlight.ts`. After changing those, rerun
  `npx tsx apps/ios/scripts/make-golden.ts` and let `GoldenTests` show where
  the Swift side drifts.
- Fixtures are production responses. Refresh them by saving `/api/feed?days=3`,
  `/api/public`, `/api/story/:id` and `/api/week/:week` into
  `AIDRKitTests/Fixtures/`, then regenerate `golden.json`. Update the dates and
  counts `ModelTests` pins.

# Plan 005: The iPhone app registers for push, keeps its registration current, and stops its own trending banner when the server sends one

Status (2026-12-23): IN REVIEW on `feat/ios-push-registration`. The probe still needs a TestFlight build on a phone.

As built, where it differs from the text below:

- `topics` go with the registration while "Only my topics" is on (none when there are more than the server's 12). Only `trending` is registered; `paper` has no switch in the app yet.
- With hours or "Weekdays only" set, `trending` is not registered: the server does not know the window, and the local banner waits for it.
- The registration is sent again after 1 day, not 7, so `sending` is not stale for a week after the server switch changes.
- The token is not saved. The fingerprint is a hash.
- One modifier on `RootHost` (`PushRegistrationSync`) watches every choice, instead of calls from Settings.
- Turning notifications off also calls `unregisterForRemoteNotifications()`.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/ios-improve-2026-12/README.md`.
>
> **Drift check (run first)**:
> `git diff --stat d22d4cdd..HEAD -- apps/ios/AIDR/App/AIDRApp.swift apps/ios/AIDR/Notifications apps/ios/AIDR/Settings/SettingsScreen.swift apps/ios/AIDR/Settings/SettingsModel.swift apps/ios/AIDRKit/Sources/AIDRKit/NotifyScheduler.swift apps/ios/AIDRKit/Sources/AIDRKit/SettingsKeys.swift apps/ios/AIDRKit/Sources/AIDRKit/APIClient.swift`
> `AIDRApp.swift` and `SettingsScreen.swift` are also edited by the unmerged
> `feat/ios-clerk` lane (`git log origin/master --oneline -- apps/ios/AIDR/App/AIDRApp.swift`).
> If it merged since, re-read those files; its edits are small (one import, one
> setup call, one environment line, one Settings row) and do not conflict in
> intent. Any other mismatch with the excerpts is a STOP condition.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (first remote-notification code; the Release build carries the `aps-environment` entitlement already)
- **Depends on**: `plans/ios-improve-2026-12/001-notification-reliability.md` (foreground presentation and tap routing) and `plans/ios-improve-2026-12/004-apns-push-backend.md` (the `/api/push/devices` endpoint). 004 can be in review; this plan's unit tests stub the server.
- **Category**: direction (owner request: "support notification")
- **Planned at**: commit `d22d4cdd`, 2026-12-03

## Contract as built by 004 (overrides the text below)

- No account link. Send no `Authorization` header; the route never answers 401.
  Skip the `bearer` closure and the "linked when signed in" wording.
- Register whenever the main switch is on, even with empty `kinds`, and
  `DELETE` only when the main switch goes off. The silent refresh goes to every
  registered device, so a reader with only the daily reminder gets it too.
- Handle the silent push: add `remote-notification` to `UIBackgroundModes` and
  start a refresh from `application(_:didReceiveRemoteNotification:)`. Its
  payload is `{"aps":{"content-available":1},"kind":"refresh"}`.
- `sending` is `[]` until the server can really send.
- `apps/ios/AppStore/privacy.md` must say the token is never linked to an account.

## Why this matters

Plan 004 lets the Worker push a trending story the moment the Telegram
channel posts it. The app has to give the server a device token, the reader's
language and the kinds they turned on, keep that current, and withdraw it when
the reader turns notifications off. It must also avoid two banners for one
story: today the app posts a local trending banner after each refresh
(`NotifyScheduler.noteTrending`), so once the server pushes trending, the local
banner for that kind has to stop, and only then.

## Current state

- `apps/ios/AIDR/App/AIDRApp.swift:5-31` — SwiftUI `App` with no app delegate; it sets `UNUserNotificationCenter.current().delegate = notifyDelegate` in `init` and runs `.backgroundTask(.appRefresh(RefreshJob.taskID))`. A device token can only be received through `UIApplicationDelegate.application(_:didRegisterForRemoteNotificationsWithDeviceToken:)`, so a `@UIApplicationDelegateAdaptor` is needed.
- `apps/ios/AIDR/AIDR.entitlements` has `aps-environment = production`; `project.yml` applies it to Release only ("Debug stays unsigned for the simulator. A push entitlement there asks for a profile the test job does not have."). So Debug/simulator builds cannot get a token; registration must fail quietly there.
- `apps/ios/README.md`: "Push Notifications is enabled on the App ID … The app does not register a device token yet."
- `apps/ios/AIDR/Notifications/NotifyDelegate.swift:14-22` — a tap reads `NotifyContent.storyID(from: userInfo)`, i.e. `userInfo["storyId"]`. Plan 004's payload puts `storyId` at the top level, so taps already route.
- `apps/ios/AIDRKit/Sources/AIDRKit/SettingsKeys.swift:52-63` — `SettingsKey.notifyEnabled` (main switch, default off), `notifyTrending`, `notifyEditionReady`, `notifyWeekly`, `notifyDaily` ("The kinds under the main switch. Absent means on."). `NotifyPrefs.trending(defaults)` etc. read them. The main switch defaults off, so every kind is opt-in through it; this plan keeps that.
- `apps/ios/AIDRKit/Sources/AIDRKit/NotifyScheduler.swift:161-167`:

  ```swift
  public func noteTrending(feed: Feed, lang: Lang) async {
    guard let notice = NotifyMemory.trending(feed: feed, lang: lang, now: now(), defaults: defaults) else { return }
    guard NotifyPrefs.enabled(defaults), NotifyPrefs.trending(defaults) else { return }
    await post(notice, id: Self.trendingPrefix + (notice.storyID ?? ""), allowed: { NotifyPrefs.trending($0) })
  }
  ```

  `NotifyMemory.trending` remembers posts before the switch check, so skipping the post never replays a backlog later.
- `apps/ios/AIDR/Settings/SettingsScreen.swift` — toggles bound with `@AppStorage` (lines 16-22); `setNotify(_:)` (~357-370) turns the main switch on after permission and calls `model.cancel()` when off; `.onChange(of: prefsStore.prefs.language)` (~55) reschedules. The notification footer (~176-181) ends: "These are not instant push notifications: the app only sees news when you open it or when iPhone refreshes it in the background, so a banner can arrive late." (VI twin above it.)
- `apps/ios/AIDRKit/Sources/AIDRKit/APIClient.swift` — `urlRequest(_:query:)` (line 85) sets `Accept`, `X-AIDR-Client` and `User-Agent`; `send(_:)` (line 103) retries timeouts and 5xx. Doc comment at line 44: "The public, unauthenticated JSON API of aidr.today." It has no JSON-body helper yet.
- The server contract (plan 004): `PUT /api/push/devices` JSON `{install_id, token, env, lang, kinds, tz, app_version}` → 200 `{"sending": ["trending"]}` (kinds the server pushes now; `[]` while the server switch is off); optional `Authorization: Bearer <Clerk JWT>`; 400/401/429 errors. `DELETE /api/push/devices` `{install_id}` → 204. `token` is lowercase hex; `env` is `production` or `sandbox`.
- Tests: Swift Testing; `AIDRKitTests/StubServer.swift` has `StubURLProtocol.register(host:_:)` to answer requests with no network; `NotifyTests.swift` has `FakeCenter` and `enabledDefaults()`.

## Commands you will need

| Purpose     | Command                                                                        | Expected on success |
| ----------- | ------------------------------------------------------------------------------ | ------------------- |
| Push for CI | `git push -u origin feat/ios-push-registration`                                | pushed              |
| Wait for CI | `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push`           | exit 0              |
| CI status   | `gh run list --workflow ios.yml --branch feat/ios-push-registration --limit 1` | `completed success` |

No Swift toolchain on the dev machine. A real token needs a signed TestFlight build on a phone: that is an operator check (step 7), not yours.

## Scope

**In scope**:

- `apps/ios/AIDRKit/Sources/AIDRKit/PushRegistrar.swift` (create): install id, change detection, PUT/DELETE, the `sending` set.
- `apps/ios/AIDRKit/Sources/AIDRKit/InstallID.swift` (create): Keychain-backed random id.
- `apps/ios/AIDRKit/Sources/AIDRKit/APIClient.swift` (add a JSON-body request helper)
- `apps/ios/AIDRKit/Sources/AIDRKit/SettingsKeys.swift` (new keys)
- `apps/ios/AIDRKit/Sources/AIDRKit/NotifyScheduler.swift` (`noteTrending` skip)
- `apps/ios/AIDR/Notifications/PushAppDelegate.swift` (create)
- `apps/ios/AIDR/App/AIDRApp.swift` (one adaptor line)
- `apps/ios/AIDR/Settings/SettingsScreen.swift`, `apps/ios/AIDR/Settings/SettingsModel.swift`
- `apps/ios/AIDRKitTests/PushRegistrarTests.swift` (create)
- `apps/ios/README.md` (the "does not register a device token yet" sentence)
- `apps/ios/AppStore/privacy.md` (row C8, the EN and VI policy paragraphs at ~93 and ~110, the note at ~195)

**Out of scope**:

- A Notification Service Extension for push images. It needs a second App ID and provisioning profile in `apps/ios/scripts/ci-signing.mjs`; do it as a later plan.
- Edition-ready / weekly pushes (plan 012). Send `kinds` for them only once plan 012 says so; for now send `trending` only.
- Sign-in. If `feat/ios-clerk` has merged, pass its session token through the `bearer` closure (step 3); otherwise leave the closure returning nil.
- `apps/ios/AppStore/**` other than `privacy.md` (step 7). The App Store lane merged at `b59d988b`; its `privacy.md:195` says "If remote push is added, the label and the policy change in the same release", so this plan edits `privacy.md` and nothing else there.
- Any server code.

## Git workflow

- Branch `feat/ios-push-registration`. Commits per step (e.g. `feat(ios): register the device for trending pushes`), each ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push for CI. No PR, no merge (operator: `pnpm ship feat/ios-push-registration`).

## Steps

### Step 1: `InstallID` in the Keychain

`InstallID.current(service: "oneni.aidr.app.push")` returns a lowercase UUID
string, creating and storing it on first call as a generic-password item with
`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` (a background launch after
reboot-and-unlock can read it; it never syncs to another device). `reset()`
deletes it (used on DELETE so a re-enable starts fresh). Make the service name a
parameter so tests use their own.

Tests: two calls return the same id; after `reset()` a new one; the id matches `/^[0-9a-f-]{36}$/`.

**Verify**: CI unit step green with the new tests.

### Step 2: JSON requests in `APIClient`

Add `func jsonRequest(_ method: String, _ path: String, body: some Encodable, bearer: String?) throws -> URLRequest`
built on `urlRequest(path)`: sets `httpMethod`, `Content-Type: application/json`,
`Authorization: Bearer …` when given, and the encoded body (`JSONEncoder` with
`.convertToSnakeCase`). Update the line-44 doc comment: "The JSON API of
aidr.today: public reads, plus the push registration (anonymous, optionally
signed in)."

**Verify**: a unit test inspects the built request (method, headers, body keys `install_id`, `app_version`).

### Step 3: `PushRegistrar`

`@MainActor public final class PushRegistrar` in AIDRKit with injected
`api: APIClient`, `defaults: UserDefaults`, `installID: () -> String`,
`bearer: @Sendable () async -> String?` (default `{ nil }`), `now: () -> Date`.

- `desired(lang:) -> Registration?` — nil when `NotifyPrefs.enabled` is off; else `kinds = ["trending"]` if `NotifyPrefs.trending` (only trending in this plan), `env` = `"sandbox"` under `#if DEBUG` else `"production"`, `tz = TimeZone.current.identifier`, `app_version` from `ClientIdentity().header`. Empty `kinds` also gives nil (unregister), so the server never holds an idle token.
- `update(token: Data?, lang: Lang) async` — hex-encode the token (`map { String(format: "%02x", $0) }.joined()`); store it under `SettingsKey.pushToken`. Compute `desired`. If nil and a registration was sent before → `DELETE`, clear the stored fingerprint and `sending`, `InstallID.reset`. If non-nil and the fingerprint (token + lang + kinds + env + app_version) differs from `SettingsKey.pushFingerprint`, or the last success is older than 7 days (`SettingsKey.pushSentAt`) → `PUT`; on 200 store fingerprint, time and the `sending` array (`SettingsKey.pushSending`). Any failure: log with `Logger(subsystem: "oneni.aidr.app", category: "push")` without the token, leave the stored state as it was (so the next launch retries).
- `public static func serverSends(_ kind: String, defaults:) -> Bool` — true when `SettingsKey.pushSending` contains `kind` **and** `NotifyPrefs.enabled`.

Add the keys to `SettingsKey` with comments: `pushToken`, `pushFingerprint`, `pushSentAt`, `pushSending` (all `aidr.push.*`).

Tests (`PushRegistrarTests.swift`, StubURLProtocol on a fake host): enabled + trending → one PUT with the expected JSON; same state again → no request; language change → PUT; trending off → DELETE and `serverSends("trending")` false; a 200 `{"sending":["trending"]}` → `serverSends` true; `{"sending":[]}` → false; a 500 → no state change and a retry on the next call; main switch off → DELETE.

**Verify**: CI unit step green with the new tests.

### Step 4: No double banner

In `NotifyScheduler.noteTrending`, after `NotifyMemory.trending` (keep it first so
memory is saved) and before `post`:

```swift
    // The server pushes trending to this phone (PushRegistrar); a local banner would say it twice.
    guard !PushRegistrar.serverSends("trending", defaults: defaults) else { return }
```

Test in `NotifyKindsTests.swift` style: with `aidr.push.sending = ["trending"]` in the
test defaults, a new trending post posts nothing and is still remembered (a
second run with the key removed posts nothing either).

**Verify**: CI unit step green.

### Step 5: Delegate adaptor and registration triggers

Create `apps/ios/AIDR/Notifications/PushAppDelegate.swift`:

```swift
import AIDRKit
import UIKit
import os

/// Receives the APNs device token. SwiftUI has no other way to get it.
final class PushAppDelegate: NSObject, UIApplicationDelegate {
  func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    Task { @MainActor in await PushRegistration.shared.update(token: deviceToken) }
  }

  func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
    // Expected on the simulator and in Debug builds (no aps-environment entitlement).
    Logger(subsystem: "oneni.aidr.app", category: "push").notice("no device token: \(error.localizedDescription, privacy: .public)")
  }
}
```

`PushRegistration` (same file, `@MainActor enum`): holds one `PushRegistrar`
for the live API (`RefreshJob.defaultClient()`), `update(token:)` reads the
reader's language (`RefreshJob.readerLang()`), and `refresh()` calls
`UIApplication.shared.registerForRemoteNotifications()` when
`NotifyPrefs.enabled` and the authorization is `.authorized`, else calls
`update(token: nil)` so a turned-off reader is withdrawn.

In `AIDRApp`, add `@UIApplicationDelegateAdaptor(PushAppDelegate.self) private var pushDelegate`.
Call `PushRegistration.refresh()` from `RootHost`'s existing launch `.task` (after
`BackgroundRefresh.foreground()`), and from Settings: after `setNotify(true)`
succeeds, after `setNotify(false)`, on `.onChange(of: notifyTrending)`, and on the
existing language `onChange`. Apple asks apps to register on every launch;
`PushRegistrar` sends nothing when nothing changed.

**Verify**: CI build and UI steps green (the Settings journey toggles notifications; nothing may crash in Debug where registration fails).

### Step 6: Settings copy

When `PushRegistrar.serverSends("trending")`, the footer's second paragraph
becomes: "Trending stories arrive as push notifications. The daily and weekly
editions are still local: the app only sees them when you open it or when
iPhone refreshes it in the background, so they can arrive late." with a VI twin
in the same register as the existing text ("Tin đang nổi đến dưới dạng thông báo
đẩy. Bản tin hằng ngày và bản tin tuần vẫn là thông báo cục bộ: …"). Keep the
current text otherwise. Use the file's `t(vi, en)` helper.

**Verify**: `rg -n "push notifications" apps/ios/AIDR/Settings/SettingsScreen.swift` → the new and the old sentence; CI green.

### Step 7: README and operator check

In `apps/ios/README.md`, replace "The app does not register a device token yet."
with two sentences: the app registers when notifications are on, and the token,
language and chosen kinds go to `/api/push/devices` (plan 004). In your report,
list for the operator: (1) install the TestFlight build on a phone, turn on
notifications and Trending; (2) with plan 004 deployed, run its admin probe for
that phone; (3) re-answer the App Store Connect privacy questions to match.

In `apps/ios/AppStore/privacy.md`: rewrite row C8 (the app now calls
`registerForRemoteNotifications` when notifications are on; the evidence command
changes accordingly); replace "They use no push token." (~93) and "Không dùng mã
push." (~110) with a sentence that trending alerts you turn on come as push, and
the push token, language and chosen kinds go to aidr.today and are deleted when
you turn them off; update the note at ~195 to say the label now declares a
device identifier used for App Functionality, linked to identity only when
signed in, not used for tracking.

**Verify**: `rg -n "does not register a device token" apps/ios/README.md` → no match; `rg -n "no push token|Không dùng mã push" apps/ios/AppStore/privacy.md` → no match.

## Test plan

- `InstallIDTests` (in `PushRegistrarTests.swift` or its own file): stable, reset, format.
- `PushRegistrarTests`: the eight cases in step 3, with `StubURLProtocol`.
- `NotifyKindsTests`: the trending skip in step 4.
- Existing `NotifyTests`, `NotifyKindsTests`, Settings UI journeys stay green.

## Done criteria

- [ ] CI run on `feat/ios-push-registration` is `completed success`.
- [ ] `rg -n "UIApplicationDelegateAdaptor" apps/ios/AIDR` → 1 hit.
- [ ] `rg -n "registerForRemoteNotifications" apps/ios/AIDR` → 1 hit, inside `PushRegistration.refresh`.
- [ ] `rg -n "serverSends" apps/ios/AIDRKit/Sources` → the definition and the `noteTrending` guard.
- [ ] No token value is logged: `rg -n "token" apps/ios/AIDRKit/Sources/AIDRKit/PushRegistrar.swift | rg -n "Logger|log\." ` shows no interpolated token.
- [ ] README status row updated, with the operator checks from step 7.

## STOP conditions

- The excerpts do not match HEAD (beyond the `feat/ios-clerk` edits described in the drift check).
- Plan 004's contract changed (route path, body fields, the `sending` answer): re-read `apps/web/src/routes/api/push.devices.ts` if it exists; on a mismatch, STOP.
- Adding `@UIApplicationDelegateAdaptor` breaks the existing `UNUserNotificationCenter` delegate (taps stop opening stories in `StoryJourneyTests`/`NotifyJourneyTests`).
- Keychain calls fail in the hosted unit tests on the simulator; report the `OSStatus` rather than switching to UserDefaults.

## Maintenance notes

- Plan 012 adds `edition` and `weekly` to `kinds` and the same skip in `noteEditionReady` / `noteWeekly`. The daily scheduled request stays local.
- A Notification Service Extension (pictures in pushes, `mutable-content: 1`) needs: a new target in `project.yml`, App ID `oneni.aidr.app.notify`, a second profile in `scripts/ci-signing.mjs`, and an App Group only if it shares the image cache.
- Sign-in (feat/ios-clerk): pass the Clerk session token through `bearer`; the server then links the device to the account and can delete it with the account.
- Review: the token stays out of logs; nothing registers when the main switch is off; the local trending banner stops only after the server said it sends trending.

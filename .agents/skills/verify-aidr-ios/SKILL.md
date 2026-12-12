---

name: verify-aidr-ios
description: Build and prove the AI;DR iPhone app (apps/ios, SwiftUI) on GitHub Actions macOS runners, since this machine has no Mac or Swift toolchain. Use before claiming an iOS change works, when ios.yml fails, or to fetch the CI screenshots and the unsigned IPA for Sideloadly. Also measures perf on a branch (a push skips the perf job), captures the App Store screenshots from the live edition once a day, checks App Store review and TestFlight build state, pulls TestFlight feedback, and probes the App Review demo sign-in.
---

# Verify AI;DR for iPhone

There is no Mac here: the compiler, simulator and archive all run in `.github/workflows/ios.yml` on a macOS runner, and a local `swift` or `xcodebuild` does not exist. The lever drives that workflow and `gh`: `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios` (`--help` lists every command, `features/README.md` maps recipes). Evidence lands in `.agents/skills/verify-aidr-ios/evidence/<run-id>/` and survives cleanup.

```bash
L=.agents/skills/verify-aidr-ios/bin/verify-aidr-ios
$L doctor              # read-only: gh signed in, workflow registered, branch pushed
$L drive [--no-push]   # push HEAD to feat/ios-app (VERIFY_IOS_BRANCH), wait for ios.yml, download artifacts
$L evidence <run-id>
$L cleanup             # cancels only the run the last drive watched; never deletes evidence
```

A run that fails exits non-zero. Read it with `gh run view <id> --log-failed`. Never cancel runs this lever did not start: `perf` and `shots` start untracked runs, so leave them to finish.

## Proof standards

- Look at the screenshots with the Read tool (`ios-screenshots/today-vi.png`, `today-en.png`, `today-offline.png`). A green run with a blank or wrong screen is not proof. For Today, check the digest rows are there, the text is Inter (not SF), names are blue and figures amber, and the VI shot is Vietnamese with no English bullets.
- The UI journey reads live `https://aidr.today`, so screenshots show that day's edition. Unit tests use `apps/ios/AIDRKitTests/Fixtures`.
- The IPA proof is `ipa-listing.txt` showing `Payload/AIDR.app/AIDR` and `Info.plist`. Installing it on a phone is manual (`features/ipa-sideload.md`): say so when you did not.
- Report the run URL, the runner label and `xcodebuild -version` from the "Select Xcode" step log.
- A failed UI test runs once more. A pass on the second try leaves a "passed on retry" annotation: report that test as flaky by name, and do not call the run clean.

## Perf on a branch

The `perf` job runs on master pushes and dispatches, never on a branch push, so a perf fix is unmeasured until you dispatch it.

```bash
$L perf feat/ios-issue-1315   # prints the run URL, does not wait
$L perf-compare <run-id>      # after it completes; exits 1 when a metric is over budget
```

One run swings about 20 percent on shared runners: a change is faster only when it beats the master median that `perf-compare` prints by more than that. See `features/perf.md`.

## App Store screenshots

`$L edition` (read-only: can today be shot?), `$L shots [--watch]` (dispatches `ios-screenshots.yml` on master once a day, only when the edition passes), `$L shots-evidence <run-id>` (download and check). Nothing here uploads to App Store Connect. See `features/appstore-screenshots.md`.

## TestFlight release

`drive` never uploads. The `testflight` job of a dispatched run is the release, and release-please dispatches it on each `ios-v*` tag. Check it with `gh run list --workflow ios.yml --event workflow_dispatch -L 5`. When it did not land, follow "When a release does not land" in `apps/ios/README.md`, and only when the task asks for an upload.

## App Store and demo account

`$L appstore` and `$L feedback` are GET only, and `$L demo-signin` signs in once. They run on this machine with Node, take keys from the environment or the main checkout's `.env.local`, write JSON under `evidence/store-<run-id>/`, and exit non-zero when the claim is not met. See `features/appstore-status.md`, `features/testflight-feedback.md` and `features/demo-signin.md`.

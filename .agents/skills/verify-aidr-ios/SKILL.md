---

name: verify-aidr-ios
description: Build and prove the AI;DR iPhone app (apps/ios, SwiftUI) on GitHub Actions macOS runners, since this machine has no Mac or Swift toolchain. Use before claiming an iOS change works, when ios.yml fails, or to fetch the CI screenshots and the unsigned IPA for Sideloadly. Also measures perf on a branch (a push skips the perf job), captures the App Store screenshots from the live edition once a day, checks App Store review and TestFlight build state, pulls TestFlight feedback, and probes the App Review demo sign-in.
---

# Verify AI;DR for iPhone

The app lives in `apps/ios` (XcodeGen, no committed `.xcodeproj`). There is no
Mac here: the compiler, simulator and archive all run in
`.github/workflows/ios.yml` on the `macos-26` runner with Xcode 26.6. A local
`swift` or `xcodebuild` does not exist; do not look for one.

Lever: `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios`. It prints progress on
stderr and evidence paths on stdout. Evidence lands in
`.agents/skills/verify-aidr-ios/evidence/<run-id>/` and survives cleanup.

Feature map: [`features/README.md`](features/README.md).

## Launch

There is nothing to keep running. A "launch" is one ios.yml run: push a commit
that touches `apps/ios/**` or `.github/workflows/ios.yml` to `feat/ios-app` (or
`master`), or dispatch it. The run is ready to read when it completes; the
three artifacts exist only after the job finishes.

## Doctor

```bash
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios doctor
```

Read-only. Pass means `gh` is signed in, the workflow file exists and is
registered on GitHub, and the branch is pushed. It warns when HEAD is ahead of
origin and lists in-progress runs.

## Drive

```bash
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive          # push HEAD, wait, download
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive --no-push
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios evidence <run-id>
```

`drive` pushes `HEAD` to `feat/ios-app` (`VERIFY_IOS_BRANCH` to change it), finds
the ios.yml run for that commit with `gh run list --commit`, dispatches one when
the path filter skipped the push, then `gh run watch` until it ends and
`gh run download` into the evidence dir. It exits non-zero when the run fails;
read the failure with `gh run view <id> --log-failed`. The workflow's
`concurrency` group cancels an older run on the same branch, so only one runs.

What the run does: `xcodegen generate`, unit tests (`AIDRKitTests`, hosted in
the app), the UI journey (`AIDRUITests/TodayJourneyTests.swift`) on the newest
iPhone simulator picked by `apps/ios/scripts/pick-simulator.py`, screenshot
export with `xcresulttool export attachments`, then an unsigned archive zipped to
`AIDR-unsigned.ipa`.

## Evidence

Per run: `ios-screenshots/today-vi.png`, `today-en.png`, `today-offline.png`;
`AIDR-unsigned-ipa/AIDR-unsigned.ipa` plus `ipa-listing.txt`; and
`test-summary/summary.md` with `unit.json`, `ui.json` and the xcodebuild logs.

Proof standards:

- Look at the screenshots with the Read tool. A green run with a blank or
  wrong screen is not proof. For Today, check the digest rows are there, the
  text is Inter (not SF), names are blue and figures amber, and the VI shot is
  in Vietnamese with no English bullets.
- The UI journey reads live `https://aidr.today`, so screenshots show that day's
  edition. The unit tests use the fixtures in `apps/ios/AIDRKitTests/Fixtures`.
- The IPA proof is the listing: `Payload/AIDR.app/AIDR` and
  `Payload/AIDR.app/Info.plist`. Installing it on a phone is a manual step
  (features/ipa-sideload.md); say so when you did not do it.
- Report the run URL, the runner label and `xcodebuild -version` from the
  "Select Xcode" step log.

A failed UI test runs once more (`-retry-tests-on-failure -test-iterations 2`).
A test that fails twice fails the run. A pass on the second try leaves a
"passed on retry" annotation and a row in the step summary: report it as a
flaky test with its name, do not call the run clean.

## Perf on a branch

The `perf` job runs on master pushes and on dispatches, never on a branch push,
so a fix for a perf budget is unmeasured until you dispatch it:

```bash
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios perf feat/ios-issue-1315   # prints the run URL, does not wait
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios perf-compare <run-id>     # after it completes
```

`perf-compare` downloads the `perf-metrics` artifact into `evidence/perf-<run-id>/`
and runs `apps/ios/scripts/perf-history.py compare` against the master history
and `scripts/perf-budgets.json`, exactly as CI does. It exits 1 when a metric is
over budget. One run swings about 20 percent on shared runners: a change is
faster only when it beats the master median it prints by more than that. See
`features/perf.md`.

## App Store screenshots

```bash
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios edition                 # read-only: can today be shot?
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios shots [--watch]         # dispatch the capture once a day
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios shots-evidence <run-id> # download, check, list the images
```

`edition` runs `apps/ios/scripts/check-live-feed.py --top 6` and saves
`live-feed.json` and the verdict under `evidence/edition-<time>/`. `shots` is
safe to repeat: it does nothing while today's capture runs or after it is green,
and dispatches `ios-screenshots.yml` on master only when the edition passes.
`--watch` prints one JSON line for a green capture of today whose evidence is
not downloaded yet (the `local:store-shots` desk job). `shots-evidence` refuses
a run that is not green or a set `check-screenshots.py` rejects. Nothing here
uploads to App Store Connect. See `features/appstore-screenshots.md`.

## TestFlight release

`drive` never uploads. A release is the `testflight` job of a dispatched run
(release-please dispatches it on each `ios-v*` tag). To check one:

```bash
gh run list --workflow ios.yml --event workflow_dispatch -L 5
gh run view <run-id> --json jobs --jq '.jobs[]|{name,conclusion}'
```

The `testflight` job is the release. The `build` job in the same run is the
test pass on the tag and does not gate the upload. When it did not land, follow
"When a release does not land" in `apps/ios/README.md`: `gh run rerun <run-id>
--failed` for a confirm, tester or upload failure (the re-run skips a build
App Store Connect already has), or re-ship from master with
`gh workflow run ios.yml --ref master -f release_tag=<tag> -f upload_only=true`.
Only do either when the task asks for an upload.

## App Store and demo account

These run on this machine with Node, with no Mac and no CI run. Keys come from
the environment or the main checkout's `.env.local`, whose values win.

```bash
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios appstore      # GET only
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios feedback      # GET only
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios demo-signin   # signs in once
```

Each writes JSON under `evidence/store-<run-id>/` and exits non-zero when the
claim is not met. See `features/appstore-status.md`,
`features/testflight-feedback.md`, and `features/demo-signin.md`.

Proven 2026-12-10: `appstore` showed the newest version released and its build in internal testing, `feedback` pulled notes and screenshots into the ignored folder, and `demo-signin` completed. `drive` was not run for this change.

## Cleanup

```bash
.agents/skills/verify-aidr-ios/bin/verify-aidr-ios cleanup
```

Cancels the run the last `drive` watched if it is still going, and forgets it.
It never deletes evidence. Never cancel runs this lever did not start. `perf` and `shots` start runs that
are not tracked here; leave them to finish.

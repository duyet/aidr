# App Store and TestFlight status

Whether the newest build reached testers and where the App Store version stands in review.

## Sub-features

- `asc-version` shows each version's review state and attached build.
- `asc-submission` shows review submissions.
- `asc-build` shows processing, internal, and external TestFlight states.
- `asc-review-detail` shows whether the demo account, contact, and notes are filled.

## How to get to it (user POV)

- A tester opens TestFlight and sees the new build.
- A person opens the App Store and sees the released version.

## Driving it with verify-aidr-ios

Preconditions:

- `ASC_KEY_ID`, `ASC_ISSUER_ID`, and `ASC_KEY_PATH` (or `ASC_KEY_P8`) in the environment or the main checkout's `.env.local`.

- **Read.** Run `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios appstore`. It sends only GET. It exits non-zero and lists `problems` for a rejected version, unresolved issues, a newest build that is not `VALID`, or an incomplete demo account.
- **Delivered.** For a release, the new build number is in `builds` with `processing: VALID` and an `internal` state of `IN_BETA_TESTING`.
- **Submitted.** `versions[0].state` is `WAITING_FOR_REVIEW` or later and its `build` is the one you meant.

## Gotchas

- Apple's rejection reason is not in the API or the mail. Read it on the App Review page in App Store Connect.
- A green upload job is not proof of delivery. A broken notes step once kept builds from testers.
- Submitting, resubmitting, and editing the listing are separate actions. This command does none of them.

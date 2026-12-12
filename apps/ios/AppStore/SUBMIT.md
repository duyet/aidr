# Submit AI;DR for iPhone to App Review

Ordered steps. "Auto" runs from CI or a script; "Owner" is a click only the owner can do. Nothing here submits for review by itself.

## Before the build

1. Write What's New in both metadata files first (voice and examples: `.agents/skills/changelog`, iPhone app releases). Auto: `python3 apps/ios/AppStore/check-metadata.py` and `node --test apps/ios/scripts/asc-listing.test.mjs`. It checks lengths (name and subtitle 30, promotional text 170, keywords 100 bytes, What's New and description 4000, review notes 4000 bytes) and that privacy.md matches `AIDR/PrivacyInfo.xcprivacy`.
2. Owner: read the metadata for stale claims against the build you upload: share as image with text and drawing, Read original on the story page, Trending, Settings > Privacy > Share anonymous usage.
3. Owner: confirm the Settings switch, the pencil and Read original exist in the build; walk the numbered steps of review-notes.md on TestFlight (checklist 3.5).

## Build and screenshots

4. Auto: master push builds and uploads to TestFlight (ios.yml). Wait until the build is VALID.
5. Auto: `gh workflow run ios-screenshots.yml --ref master`, wait for success.

## Listing

6. Auto: `gh workflow run ios-appstore-listing.yml --ref master` (dry run). Read the diff in the job summary.
7. Owner: set the four `ASC_REVIEW_CONTACT_*` secrets and the demo account in App Store Connect (App Review Information). Never in git.
8. Auto: `gh workflow run ios-appstore-listing.yml --ref master -f mode=apply`. It writes metadata, review notes, age rating, categories and screenshots. A first App Store version has no What's New; the script leaves it out. From the next version it is written.

## App Store Connect, by hand

9. Owner: App Privacy label (no API). Set it to privacy.md "App Store Connect: App Privacy": Name, Email Address, User ID (App Functionality, linked, no tracking); Device ID, Product Interaction, Other Usage Data (Analytics, not linked, no tracking). Tracking: No. It must match PrivacyInfo.xcprivacy. Publish it before the build goes to review.
10. Owner: pick the build on the version page, attach the screen recording to App Review Information, confirm the age rating (expected 13+) and Version Release (automatic).
11. Owner: click Add for Review, then Submit for Review. Manual only.

## After

12. Owner: when approved, smoke-check the store build (`verify-aidr doctor`) and reply in Resolution Center with the 4.2 text in review-notes.md if asked.

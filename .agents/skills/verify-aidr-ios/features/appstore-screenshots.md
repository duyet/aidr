# App Store screenshots

The framed 6.3, 6.5 and 6.9 inch sets, English and Vietnamese, shot by `ios-screenshots.yml`
from today's live edition (contract: `apps/ios/AppStore/screenshots.md`).

## Sub-features

- Edition preflight: `scripts/check-live-feed.py` (today's edition, a loading picture on the first six rows in EN and VI, no pricing word).
- Capture: `AppStoreScreenshotTests` on the iPhone 17 Pro and Pro Max, status bar at 9:41.
- Check and frame: `AppStore/check-screenshots.py`, `AppStore/frame`.
- Upload: `ios-appstore-listing.yml`, a separate step this skill never runs.

## How to get to it (user POV)

- A person finds AI;DR in the App Store and sees the screenshots on the listing.

## Driving it with verify-aidr-ios

1. `verify-aidr-ios edition`: exit 0 means today can be shot; otherwise each `FAIL` line names the row. Evidence: `evidence/edition-<time>/live-feed.json`, `check.txt`.
2. `verify-aidr-ios shots`: dispatches the capture when the edition passes and today has no green or running capture. Repeat it as often as you like.
3. When the run is green: `verify-aidr-ios shots-evidence <run-id>`. It runs `check-screenshots.py` again and lists every PNG and `live-feed.json`.
4. Proof: open every listed PNG with the Read tool. Each shows a real publisher picture where the shot needs one (no tile or placeholder), the VI set is in Vietnamese, the status bar reads 9:41, and no text shows a price. Read the six stories in `live-feed.json` too: their pictures and headlines go into the listing (guideline 5.2 risk, see `screenshots.md`).

## Gotchas

- A story with no picture, or a publisher that blocks hotlinks (Politico answered 403 to every client on 2026-12-12), fails the preflight. That is content, not a bug: wait for the next edition. Never weaken `check-live-feed.py` or fall back to fixture art.
- The edition is checked again after the capture; an edition that changes mid-run fails the run, and the next `shots` tries again.
- Uploading to App Store Connect is a separate, owner-gated step (`gh workflow run ios-appstore-listing.yml --ref master`), only after a person or agent has looked at every image.

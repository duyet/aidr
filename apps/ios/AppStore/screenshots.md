# Screenshots

Apple's screenshot specification was re-read on 2026-12-03 (source 17). This file is the contract for `AppStoreScreenshotTests` (`apps/ios/AIDRUITests`), the `ios-screenshots.yml` workflow, `scripts/export-screenshots.py`, `scripts/flatten-png.py` and `AppStore/check-screenshots.py`.

## Sizes

Apple names device classes, not inches. Its iPhone line: "At least one screenshot for iPhone with Dynamic Island (medium display)." For the large class: the Face ID large set is "Required if app runs on iPhone and screenshots for iPhone with Dynamic Island (large display) aren't provided", so uploading the Dynamic Island large set covers it.

| Class                                         | Accepted portrait sizes (pixels)      | Simulator in the workflow              | Folder             | Status                                             |
| --------------------------------------------- | ------------------------------------- | -------------------------------------- | ------------------ | -------------------------------------------------- |
| iPhone with Dynamic Island, medium display    | 1206 x 2622, 1179 x 2556              | iPhone 17 Pro (1206 x 2622)            | `screenshots/6.3/` | **Required**                                       |
| iPhone with Dynamic Island, large display     | 1320 x 2868, 1290 x 2796, 1260 x 2736 | iPhone 17 Pro Max (1320 x 2868)        | `screenshots/6.9/` | Upload too (stands in for the Face ID large class) |
| iPhone with Face ID, large display (6.5 inch) | 1284 x 2778, 1242 x 2688              | none: framed from the 6.9 inch capture | `screenshots/6.5/` | Upload too (`APP_IPHONE_65`)                       |

Rules from the same page: 1 to 10 screenshots per size, `.jpeg`, `.jpg` or `.png`, "Images can't include alpha channels or transparencies." Localize them for each language of the listing (English and Vietnamese).

- iPad: the app runs on iPad (`TARGETED_DEVICE_FAMILY: "1,2"`). A 13 inch screenshot set is required before the next App Store submission. TestFlight does not need it.
- iPhone Duo (foldable class): only for builds made with the iOS 27.1 SDK or later, from April 2027. Not 0.1.x.

## Regenerate

The screenshots are made on CI from the live edition of today (real story pictures, EN and VI), never by hand:

```bash
gh workflow run ios-screenshots.yml --ref <branch>        # master once the shot changes below are merged
gh run list --workflow ios-screenshots.yml --limit 1        # note the run id
gh run watch <run-id>
gh run download <run-id> -n appstore-screenshots -D apps/ios/build/appstore   # screenshots/6.3, 6.5 and 6.9, framed
python3 apps/ios/AppStore/check-screenshots.py apps/ios/build/appstore/screenshots
```

What the run does: builds the AIDR scheme for testing (Debug), runs `scripts/check-live-feed.py` (today's edition is out, the first six digest rows in English and Vietnamese each have a picture that loads through `/api/thumb`, no pricing word; otherwise the run fails and is dispatched again later), boots the iPhone 17 Pro, sets the status bar to 9:41 (full battery, full bars), runs `AIDRUITests/AppStoreScreenshotTests`, does the same on the iPhone 17 Pro Max, exports the attachments named `<lang>-<NN>-<slug>`, drops the alpha channel with `flatten-png.py`, runs the preflight again, then frames every capture (see Framing). It fails if `check-screenshots.py` finds a wrong size, an alpha channel, a bad name, English and Vietnamese sets that differ, or shots that are not exactly the table below (number and slug; `AppStore/test_check_screenshots.py` keeps that rule honest). On failure it uploads `appstore-screenshots-debug` with the failure screens and logs.

Upload order in App Store Connect is the shot number. Never upload a set the check did not pass. To upload, run `gh workflow run ios-appstore-listing.yml --ref master` (it takes the latest successful ios-screenshots run on the same branch, checks it again and replaces only the sets whose files changed; see app-store-connect.md).

## Capture contract

| Item                 | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Attachment name      | `<lang>-<NN>-<slug>`, for example `vi-03-story`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Launch arguments     | `-AppleLanguages (en)` `-AppleLocale en_US` (or `(vi)`, `vi_VN`), `-AIDR_FIXTURE live`, `-aidr.ui.prefs <json>`, `-aidr.ui.shareReset YES`; `-aidr.ui.settings YES` opens Settings; `-aidr.ui.tab today\|feed\|archive\|search` picks the first tab (`weeks` and `calendar` open Archive on that segment); `-aidr.notify.enabled YES -aidr.ui.notifyAuth authorized` shows the notification switches; the first-launch setup stays shut unless `-aidr.ui.onboarding YES` |
| `-AIDR_FIXTURE live` | The real site and its real pictures; the app installs nothing and only hides the debug-only controls (`AppStoreFixture.liveRequested`). The shots need the network. `-AIDR_FIXTURE appstore` (bundled `appstore.json`, drawn tiles, no network) stays for the per-push UI tests, not the screenshots.                                                                                                                                                                    |
| No dummy art         | `check-live-feed.py` covers the Today rows. In the test, shot 03 requires `story-hero` (hidden while a placeholder shows) and shot 01 requires `brief-story-1-image` (`-plain` means no picture). A miss fails the run; nothing falls back to fixture or tile art. Pictures on the Weeks and Calendar cards are not asserted: read them in the artifact.                                                                                                                 |
| Story list           | The run uploads `appstore-screenshots-stories` (`live-feed.json`: the six rows per language with their picture URLs) for review.                                                                                                                                                                                                                                                                                                                                         |
| Status bar           | `xcrun simctl status_bar <udid> override --time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100`                                                                                                                                                                                                                                                                                 |

## Live content rule (5.2, 2.3.1, 2.3.7)

Since 2026-12-09 the screenshots show today's real stories with their publisher pictures, on the owner's request (no dummy thumbnails). This is a **guideline 5.2 (intellectual property, third-party content) risk**: publisher photos, headlines and company names sit in the listing metadata, and 5.2.1/5.2.2 want rights or permission for third-party content shown. The rights statement of checklist.md row 2 must cover the listing images too, or the reviewer can reject or ask for proof. The guard we keep is the pricing-word check (2.3.7, `check-live-feed.py`); company and product names are no longer filtered. Read the artifact stories and the shots before any upload; to go back, set the launch argument to `appstore` and restore the "Fixture tests" step.

The old fixture rules below describe `appstore.json`, which still feeds the per-push UI tests:

- `appstore.json` holds 10 to 12 stories written for the listing: neutral wording, no real company, product, person or publisher; pictures are tiles the app draws (topic gradient and glyph); pictures and permalinks sit under `aidr.today`; story and source URLs use the made-up publisher `labwire.news`, so the app never credits itself as the publisher. No `example.*` host or "Example" name may appear: `AppStoreFixtureTests` fails on it.
- **No pricing words** in any text the screenshots can show (2.3.7: screenshots "should not include prices"): not "free", "sale", "discount", "price", "miễn phí", "giảm giá", "khuyến mãi". `check-metadata.py` scans every string of the fixture. The citation-checker story said "Free tool" until 2026-12-03; it now says "New tool".
- Keep the real layout, ranking, chips and highlights (2.3: screenshots "accurately reflect the app's core experience"; 2.3.3: the app in use).

## The shots

The first one to three show in search results, so the native work comes first. Feed opens at launch, so it is shot 01.

| #   | Slug            | Screen and steps                                                                                                                                               | Caption EN                             | Caption VI                                | Test status                                                                                                                                                                                                                |
| --- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | `feed`          | Feed tab (opens at launch), a story page of the day's edition with picture and summary                                                                         | The day's AI news, one swipe at a time | Tin AI trong ngày, mỗi lần vuốt một tin   | `AppStoreScreenshotTests`, `01-feed`                                                                                                                                                                                       |
| 02  | `today`         | Today tab at the top: day header, topic menu, the lead story with its picture, then the brief                                                                  | The day's brief, lead story first      | Bản tin gọn trong ngày, tin chính lên đầu | `AppStoreScreenshotTests`, `02-today` (launches with `-aidr.ui.tab today`)                                                                                                                                                 |
| 03  | `story`         | Digest row 1 opened, **dark** look (`{"appearance":"dark"}`): highlighted title, picture, summary, sources                                                     | Short summary. Link to the source.     | Tóm tắt ngắn. Có link nguồn.              | `AppStoreScreenshotTests`, `03-story`                                                                                                                                                                                      |
| 04  | `share`         | Story > More (bottom bar) > Share as image > Edit, gradient background, a pencil underline in the headline and a text label on the card, Text controls showing | Turn a story into an image             | Biến tin thành ảnh để chia sẻ             | `AppStoreScreenshotTests`, `04-share`                                                                                                                                                                                      |
| 05  | `weeks`         | Archive tab, Weeks segment, with the weekly edition cards, the current issue first                                                                             | Each week in one edition               | Mỗi tuần gói trong một bản tin            | `AppStoreScreenshotTests`, `05-weeks` (waits for the first `weeks-row-*`)                                                                                                                                                  |
| 06  | `calendar`      | Archive tab, Calendar segment, previous month (every day has an edition), heat map and day list                                                                | Every past edition, one tap away       | Mọi bản tin cũ, chỉ một chạm              | `AppStoreScreenshotTests`, `06-calendar`                                                                                                                                                                                   |
| 07  | `customize`     | Settings > Look with the cream background chosen, serif preview                                                                                                | Read it your way                       | Đọc theo cách của bạn                     | `AppStoreScreenshotTests`, `07-customize`                                                                                                                                                                                  |
| 08  | `notifications` | Settings > Notifications page: Allow notifications on, Daily edition with time 07:00, Also as soon as it's out, Trending stories, Weekly edition               | News when you want it                  | Tin đến đúng lúc bạn muốn                 | `AppStoreScreenshotTests`, `08-notifications`. Launches with `-aidr.notify.enabled YES -aidr.ui.notifyAuth authorized`, so the switches show without the system permission alert (the hook answers for it in Debug builds) |

Eight shots per language and size: inside Apple's limit of 10.

## Framing

The listing shows framed shots, not raw captures (owner request, 2026-12-11): `AppStore/frame/frame.py` puts the AI;DR mark and the shot's caption from the table above on the brand yellow (#f5c518, Be Vietnam Pro, as `header/header.html`), with the capture unchanged inside a plain black phone outline: no Apple device art or logo (2.3.10). Every shot of a set has its phone at the same height; a caption longer than two lines steps its type down. The 6.9 and 6.5 inch sets are framed from the 6.9 inch capture, the 6.3 inch set from its own, so no screen is scaled to an aspect it was not shot at. The workflow uploads the framed sets as `appstore-screenshots` and the captures as `appstore-screenshots-raw`. To frame a raw set by hand: `python3 apps/ios/AppStore/frame/frame.py <raw dir> <out dir>` (needs Chrome; set `CHROME` if it is not found). Keep captions free of pricing words, and change a caption only in the table.
Guards: the run fails instead of saving a bad shot. Before 06, all seven week-strip days must sit inside the window. Before 03, the first Read next row must be on screen. Added after round 3, when 03, 06 and 08 shipped with a blank band, a clipped strip and a mid-scroll form.

Not shown on purpose: Suggest a story (previously Contribute) (website account, see review-2026-12.md F1); a notification banner (it lives in SpringBoard, so an XCUITest of the app cannot capture it reliably; the review recording shows it).

## Rules to avoid a 2.3 rejection

- The app in use. No splash, no login screen (2.3.3).
- No other platform's name or imagery (2.3.10). No device frames with Apple logos.
- Captions match what the app does (2.3.1). Notifications are local and depend on refreshes; the caption makes no "instant" or "breaking" promise.
- Icon and screenshots fit a 4+ audience even though the rating is 13+ (2.3.8). Fixture headlines carry no violence or abuse wording.
- Labels in the shots equal the labels in metadata.*.md and review-notes.md (Feed, Hôm nay / Today, Lưu trữ / Archive with its Tuần / Weeks and Lịch / Calendar segments, Tìm kiếm / Search, Chia sẻ ảnh / Share as image; the sliders button on Today opens Settings). The tab reads "Feed" in Vietnamese too (`RootView.swift`), so the VI listing says Feed.

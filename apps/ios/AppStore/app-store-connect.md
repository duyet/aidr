# App Store Connect: every field, in one place

For the first App Store version of AI;DR for iPhone (Apple ID 6840882766, bundle id `oneni.aidr.app`, version 0.1.x). Each row says what to enter and where the text lives. Localized text is in [metadata.en.md](metadata.en.md) and [metadata.vi.md](metadata.vi.md); paste it from there so `check-metadata.py` stays the one check.
Field names follow Apple's "App information" and "Platform version information" reference pages (sources 4, 30), read 2026-12-03.

Localizations: **English (U.S.)** is the primary language; add **Vietnamese**. Every localized field below is filled for both.

## Write it with the API

`apps/ios/scripts/asc-listing.mjs` writes most of this page from the files here, so the repo stays the one source: name, subtitle and privacy URL per locale; category; content rights; the age-rating answers (parsed from the table in review-notes.md); the editable version (created at `MARKETING_VERSION` if none), its copyright and automatic release after approval (owner choice, 2026-12-04); description, keywords, promotional text, support and marketing URLs per locale (What's New only after a version has shipped); review details (the Notes block; the demo account and its Sign-in required box stay owner-only in App Store Connect; contact from `ASC_REVIEW_CONTACT_FIRST_NAME`, `_LAST_NAME`, `_EMAIL`, `_PHONE`, or the `ASC_CONTACT_FIRST`, `_LAST`, `_EMAIL`, `_PHONE` names testflight-notes.mjs reads; none is a repo secret yet, so add them before the CI run or fill the contact by hand); and the screenshots (6.9 inch as `APP_IPHONE_67`, 6.5 inch as `APP_IPHONE_65`, 6.3 inch as `APP_IPHONE_61`, 13 inch iPad as `APP_IPAD_PRO_3GEN_129`), replacing a set only when its files differ. It never submits for review.

```bash
node apps/ios/scripts/asc-listing.mjs --screenshots <dir>            # dry run: diff only (default)
node apps/ios/scripts/asc-listing.mjs --apply --screenshots <dir>    # write
gh workflow run ios-appstore-listing.yml --ref master                # CI: latest ios-screenshots run on master, --apply
gh workflow run ios-appstore-listing.yml --ref master -f mode=dry-run
```

Auth: `ASC_KEY_ID`, `ASC_ISSUER_ID` and the key as `ASC_KEY_P8` (contents) or `ASC_KEY_PATH` / `ASC_KEY_P8_PATH` (file). Review notes that still hold an operator placeholder line are not written.
Still by hand in App Store Connect: App Privacy answers (the API has no endpoint for them), Pricing and Availability (remove China mainland), the DSA trader declaration, the review attachment, and Submit for Review.

### Header and search results images

`apps/ios/scripts/asc-assets.mjs` replaces the product page header (3840x1646) and the search results image (3840x2560), EN and VI, from the four PNGs `AppStore/header/render.sh` writes. They are App Asset Library placements (`PRODUCT_PAGE_HEADER_ASSET`, `APP_STORE_SEARCH_RESULTS_ASSET`, group `DEFAULT_PROFILE`) on the version's localizations, and they go to review with the version, never on their own.

```bash
node apps/ios/scripts/asc-assets.mjs <dir>            # dry run: current vs desired per locale and placement
node apps/ios/scripts/asc-assets.mjs --apply <dir>    # upload, then swap the placements
```

It checks size, spec and alpha first, skips an image whose hash is already placed (the hash is stored in the image's `referenceName`), and uploads every image before it deletes the first old placement. A placement cannot change once created, so a swap is delete then create, and a failed create puts the old placement back. It changes only an editable version (the `asc-listing.mjs` states): while 0.1.x is Waiting for Review, `--apply` writes nothing. Never deletes a library image.

## App Information (app level)

| Field | English (U.S.) | Vietnamese | Notes |
|---|---|---|---|
| Name | `AI;DR: Daily AI News` | `AI;DR: Tin AI mỗi ngày` | ≤ 30 characters; no pricing word (2.3.7) |
| Subtitle | `Ranked, summarized, sourced` | `Xếp hạng, tóm tắt, dẫn nguồn` | ≤ 30 characters |
| Privacy Policy URL | `https://aidr.today/privacy` | `https://aidr.today/privacy?lang=vi` | 200 on 2026-12-03; the page shows Vietnamese text for `?lang=vi` once the 2026-12-04 web change is deployed; the in-app link adds `?lang=` |
| Bundle ID | `oneni.aidr.app` | — | fixed |
| SKU | `aidr-ios` | — | fixed at record creation |
| Primary language | English (U.S.) | — | |
| Primary category | News | — | 2.3.5: the app is a news reader |
| Secondary category | none | — | |
| Content Rights | **Yes**, the app contains, shows or accesses third-party content | — | Headlines, publisher pictures and links. Choose the option that confirms you have the rights or are otherwise permitted to use the content; Apple's wording: apps with third-party content "must have all the necessary rights to that content or be otherwise permitted to use it under the laws of each App Store country or region". The facts behind it and the reply if Apple asks are in review-notes.md "Rights reply". |
| Age Rating | answers in review-notes.md "Age rating answers" | — | expected 13+ |
| Made for Kids | No | — | |
| License Agreement | Apple's standard EULA | — | no custom EULA |

### Compliance information (App Information page)

| Field | Answer | Why |
|---|---|---|
| Korea rating classification number | Not required | Only for Games or Entertainment with the listed content; AI;DR is News |
| China mainland availability | **Do not offer in China mainland** | Apple's page: "Apps with news content must obtain an Internet News Information Permit from the Cyberspace Administration of China (CAC)", and apps "distributing AI-generated or Synthetic content" need a Security Assessment. Neither exists. Remove China mainland in Pricing and Availability. |
| Vietnam | Nothing to file | Apple's Vietnam field is about game licences only. The open question on Vietnamese news rules stays operator item X8 in checklist.md. |
| EU Digital Services Act | Declare trader status (operator decision; checklist 4.3) | A trader's address, phone and email are shown on EU product pages. Keep them out of git. |
| Regulated Medical Devices | Not required | Category is News; no "frequent" medical information |

## Pricing and Availability

| Field | Answer |
|---|---|
| Price | Free price tier (USD 0.00). This is the price field only; no pricing words go in the name, subtitle, keywords or screenshots (2.3.7). |
| In-App Purchases and subscriptions | none |
| Availability | All countries or regions except **China mainland**. Vietnam: operator item X8 before release there. |
| Pre-order | No |

## App Privacy

| Field | Answer |
|---|---|
| Privacy Policy URL | `https://aidr.today/privacy` |
| User Privacy Choices URL | empty |
| Data collection | Yes: **Usage Data > Other Usage Data**, not linked to the user, not used for tracking, purpose **Analytics**. Nothing else. Question-by-question table and the conditions that keep it true: [privacy.md](privacy.md). |
| Tracking | No. No App Tracking Transparency prompt. |

The label must match `AIDR/PrivacyInfo.xcprivacy` (same single data type). `check-metadata.py` parses the manifest copy in privacy.md.

## Version page (iOS App, version 0.1.x)

| Field | English (U.S.) | Vietnamese | Source |
|---|---|---|---|
| Screenshots, iPhone with Dynamic Island (medium) 1206 x 2622 | 8 shots | 8 shots | [screenshots.md](screenshots.md), `ios-screenshots.yml` artifact `screenshots/6.3` |
| Screenshots, iPhone with Dynamic Island (large) 1320 x 2868 | 8 shots | 8 shots | artifact `screenshots/6.9` |
| Screenshots, iPhone with Face ID (large) 1284 x 2778 | 8 shots | 8 shots | artifact `screenshots/6.5` (framed from the 6.9 inch capture) |
| App previews (video) | none | none | optional |
| Promotional text | metadata.en.md | metadata.vi.md | ≤ 170 characters; editable without a new build |
| Description | metadata.en.md | metadata.vi.md | ≤ 4000 characters |
| Keywords | metadata.en.md | metadata.vi.md | ≤ 100 bytes, no brand or pricing words |
| What's New | metadata.en.md | metadata.vi.md | Not shown for the first version; kept ready |
| Support URL | `https://aidr.today/support` | `https://aidr.today/support` | must lead to contact information (source 4); the page shows `me@duyet.net` |
| Marketing URL | `https://aidr.today/ios` | `https://aidr.today/ios` | optional field, filled |
| Version | 0.1.x (equals `MARKETING_VERSION` in `project.yml` of the uploaded build) | | |
| Copyright | `2026 Duyet Le` | | year and the account holder's legal name |
| Routing App Coverage File | none | | not a routing app |
| Build | the TestFlight build walked with review-notes.md | | checklist 7.2 |
| Export compliance | answered by `ITSAppUsesNonExemptEncryption = NO` in the build | | review-notes.md "Export compliance" |
| Game Center, iMessage app, App Clip | none | | |

## App Review Information

| Field | Value |
|---|---|
| Sign-in required | Reading needs no account. Sign-in is optional; the owner makes a demo account and enters it in the Username and Password fields here, never in git. The owner sets the Sign-in required box in App Store Connect only (`asc-listing.mjs` leaves it alone) |
| Contact name, phone, email | operator only, never in git (review-notes.md table) |
| Notes | the ```text block in review-notes.md (≤ 4000 bytes; `--strict` fails while any operator placeholder is left) |
| Attachment | the screen recording named in review-notes.md |

## Version Release

Automatic release after approval (owner choice, 2026-12-04; `asc-listing.mjs` sets `releaseType` to `AFTER_APPROVAL`). The build goes live when Apple approves it, so smoke-check the store build right after the approval email (checklist 7.4).

## Optional now

- Accessibility Nutrition Labels: claim only what was tested end to end (checklist 5.9).
- In-App Events, Custom Product Pages, Product Page Optimization: not for the first version.

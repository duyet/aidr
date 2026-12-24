# Review notes, age rating and export compliance

Everything the operator pastes into App Store Connect > App Review, plus the answers to the rating and encryption questions.
The "Notes" block is capped at 4000 bytes by Apple (source 4). `check-metadata.py` measures it and fails if it names a Debug-only control.
Rule from the forums: a note that names a button the build does not have is a rejection (source 27, HackerNoon). Before every submit, walk each numbered step below on the build you upload (checklist 3.5).

Written for the integrated 0.1.x build: the tabs are Today, Feed, Archive (with Weeks and Calendar segments) and Search, in that order, Feed opens at launch (RootView.swift), and Settings opens from the sliders button at the top right of Today only; Settings has the notification switches Allow notifications, Daily edition, Also as soon as it's out, Trending stories and Weekly edition; the feature named "Suggest a story" (Vietnamese "Gợi ý tin") everywhere in the app, the website and these notes opens aidr.today in a Safari view. If any of those did not land in the build you upload, change the labels first.

## App Review Information: other fields

| Field | Value |
|---|---|
| Sign-in required | Off for reading. Signing in is optional. Suggest a story needs an account, so fill the Username and Password fields of App Review Information with a demo account the owner makes before submit (2.1(a)), in App Store Connect only, never in git. Clerk asks a password sign-in from a new device for an emailed code, which a reviewer cannot receive (rejected 2.1, 2026-12-10): set `bypass_client_trust: true` on this one user with `PATCH https://api.clerk.com/v1/users/{user_id}` and the production secret key, then sign in from a clean client before submitting. |
| Contact first name, last name | <<operator: first and last name of the person who answers App Review>> |
| Contact phone | <<operator: international format with +, for example +84...>> |
| Contact email | <<operator: monitored inbox>> |
| Attachments | One screen recording, 30 to 60 seconds, on a real iPhone running the submitted build: Feed swipe and Read more, Share as image and Save Image, Daily edition set two minutes ahead and the banner arriving, then an offline relaunch. File name: `aidr-review-feed-share-notification-offline.mov`. |
| Version release | Automatic after approval (owner choice, 2026-12-04). The build goes live when Apple approves it. Smoke-check the store build right after the approval email. |

The repo is public. Keep the real phone number and name out of git. Put them in App Store Connect only.

## App Review Information: Notes

Paste the whole block. No operator line is left in it; the contact rows above stay placeholders in git. `check-metadata.py --strict` fails until the four `ASC_REVIEW_CONTACT_*` variables (or secrets, in CI) are set, which is how the owner supplies them.

```text
AI;DR is a native SwiftUI app for iPhone (iOS 18 and later) that reads the public aidr.today edition. Reading needs no account, and there is no purchase and no ads. Signing in is optional (also Sign in with Apple). Demo account: email and password, no code needed. All content is live from aidr.today and updates every 30 minutes. The app follows the device language (English or Vietnamese).

TABS (in this order)
Today: the day's brief, a lead story then text rows (8, 12 or 16), topic menu. Settings: top right of Today.
Feed (opens at launch): the day's edition, one story per page. Some days start with the day's video in an embedded YouTube player (no browsing). If YouTube declines the embed, the page shows "Watch on YouTube", which opens YouTube.
Archive: a Weeks segment (weekly editions) and a Calendar segment (past editions on a month heat map).
Search: keywords and topics; a hashtag or keyword tapped in a story opens it here.

TEST STEPS
1. Feed: swipe up through a few stories, tap Read more to open one.
2. Today: tap a story, then "aidr.today" or a source. It opens in Safari View Controller.
3. Story > More (bottom bar) > Share as image. It opens ready to send; tap Edit to pick a background, padding and corners, add text or draw, then Save Image. The photo-add permission is asked only then.
4. Archive > Weeks: open a week. Calendar: tap a day. Search: type a word, or tap a hashtag in a story.
5. Settings > Language: switch English and Vietnamese.
6. Notifications: Settings > Notifications > Allow notifications (prompt appears only now) > Daily edition on > set Time two minutes ahead. A banner with the top headline and its picture arrives at that minute, also while the app is open. A time already passed today fires tomorrow.
Daily is local. The others fire after a refresh finds new data: "Also as soon as it's out" for a newer edition, "Trending stories" when our Telegram channel marks one (or as a push from aidr.today), "Weekly edition" when last week's issue is out. The first refresh only records state.
7. Offline: open the app once online, turn on Airplane Mode, relaunch. Today shows the saved edition with "Offline · saved HH:mm". A first launch with no network shows "Couldn't load" and Try again.
8. Account: Settings > Account > Sign in (demo account). Delete account: Settings > Privacy > Delete account; the row shows only while signed in. If you delete the demo account, tell us and we restore it. Suggest a story (Feed cover) opens aidr.today in a Safari view; sending needs the same demo account.

PRIVACY (5.1.1, 5.1.2)
No tracking. The one third-party SDK is Clerk, for the optional sign-in (email, name, user ID). The server counts API requests by route, status and app version, with no identifier (App Privacy: Other Usage Data, not linked). Anonymous usage counts (app open, story open, share, like) are posted to aidr.today/api/e under a random id, not the IDFA or vendor id, not linked to the account. Turn them off at Settings > Privacy > Share anonymous usage (on by default), which deletes the id. App Privacy lists Product Interaction and Device ID, not linked, no tracking. Pictures load from publishers. With notifications on, the app sends aidr.today a push token, a random id, language, alert kinds, time zone, app version and, with Only my topics on, topics: for trending pushes and a silent refresh, not linked to the account, deleted when turned off. Signed in, settings sync to the account. Privacy: https://aidr.today/privacy (also in Settings > Privacy). Support: https://aidr.today/support.

CONTENT (5.2)
Each story shows a headline, a short AI-written summary, a publisher picture and links to the original. No article text is copied. Source list: https://aidr.today/data. Removal requests: me@duyet.net. Settings says summaries can be wrong.

The screenshots show the live edition of the day, with its publisher pictures.

Encryption: HTTPS through the system only (ITSAppUsesNonExemptEncryption = NO). iPhone portrait. iPad portrait and landscape, including Split View.
```

## Full test script (for the operator and for a reply)

The block above is the short form. This is the walk to do on the TestFlight build before submit, and to paste into a Resolution Center reply if a reviewer says a feature is missing. Expected results in brackets.

1. Delete any old copy. Install the TestFlight build. Launch with a network. [No permission prompt. Feed opens on the cover page of today's edition.]
2. Feed: swipe up three times. [One story per page, picture, summary.] Tap Read more. [The story page opens.] Back. Keep swiping to the end page. [End page with share and the read days.] If today has a video page, it plays muted inline. [No address bar, no links in the player.]
3. Today tab. [Day header, a lead story with its picture, then the brief as text rows.] Tap "Show more" in the brief. [8, then 12, then 16 rows.] Open the topic menu. [Pick a topic; the list filters.] Press and hold a story. [A preview of the story.]
4. Tap a story. [Headline, picture with its image credit, summary, bottom action bar, and the EN / VI language switch in the top bar.] Tap "Read original". [Safari View Controller on the original article; Done returns.] Open the "..." menu and tap "Open on aidr.today". [Safari View Controller with the story page.] Tap the sources button, then a source. [Safari View Controller on the publisher page.] Tap a hashtag or keyword. [Search tab opens with results from the saved edition.] If the story has a video, its picture shows a play button; tap it. [The video plays full screen; swipe for the other pictures.]
5. Story > More > Share link. [System share sheet.] Copy AI;DR. ["Copied".] Share as image. [The composer opens ready to send, with a live preview.] Tap Edit. Change background (photo, gradient, solid, "+" for own photo), aspect, padding, corners. Tap Share > Save Image. [Photo-add prompt with the AI;DR text; after Allow the card is in Photos.] Deny on a second device. [Share sheet still works; nothing else breaks.]
6. Archive tab, Weeks segment. [List of weekly editions.] Open one. [Week page with ranked stories.] Calendar segment. [Month heat map.] Previous month, tap a day. [Day list; a row opens the story.]
7. Settings (top right of Today). Language > Tiếng Việt. [Whole app in Vietnamese, Vietnamese edition; no English bullets.] Back to English. Pick a look (style cards), then Look > Text size. [Applies at once behind the sheet.] Reset to defaults, then Reset. [Back to the start look.]
8. Settings > Notifications: Allow notifications on. [System prompt now, not before.] Allow. Daily edition on, Time = now + 2 minutes. Wait. [Banner with today's top headline and picture, in the foreground too. Tap opens the story.] Turn Allow notifications off. [No more banners.] On a second run deny the prompt. [Switch stays off; "Open iPhone Settings" row; the app works.]
9. Account: Settings > Account > Sign in with the demo account. [Name and email show, with Sign out.] Settings > Privacy. [Share anonymous usage switch, Privacy policy and Delete account. Signed out, no Delete account.] Suggest a story: Feed cover > Suggest a story. [Sheet with a link field; Send opens aidr.today in a Safari view.]
10. About links: Privacy, Support, About aidr.today. [Each opens and returns 200.]
11. Offline: Airplane Mode on, force-quit, relaunch. [Today: saved edition with "Offline · saved HH:mm"; saved stories open.] Delete and reinstall with Airplane Mode on. [Today: "Couldn't load", Try again; no crash, no blank screen.]
12. Reinstall online, open once, lock the phone. [No banner storm: the first refresh after install only records state.]

## Demo and content: what the reviewer sees

- No demo mode is needed: every reading feature works on first launch without an account. The owner makes a demo account for sign-in and Suggest a story and enters it in App Store Connect (never in git).
- The reviewer sees the live edition from aidr.today, the same data the website shows that day. Check `.agents/skills/verify-aidr/bin/verify-aidr doctor` on submit day so the edition is not empty (checklist 3.13).
- `-AIDR_FIXTURE` (`live` for the store screenshots, `appstore` for per-push UI tests) is a launch argument used only by CI (`AppStoreScreenshotTests`, `ios-screenshots.yml`). `appstore` swaps the network for `AIDR/Resources/Fixtures/appstore.json`: neutral sample stories. A reader cannot turn it on. Integrator fix F3 compiles it out of Release builds.
- If App Review asks about the screenshots: they are the real app UI with the live edition of that day, including publisher pictures and headlines; every story links to the original (5.2.1, 2.3.7). Layout, ranking and highlights are the app's own.

## Age rating answers

Set in App Information > Age Ratings. Item names are the ones on Apple's age-rating reference page, read 2026-12-03 (source 8). Answer every question the form shows; if it shows an item not listed here, answer it from the same facts.

| Section | Item | Answer | Reason |
|---|---|---|---|
| In-app controls | Parental Controls | No | none in app |
| In-app controls | Age Assurance | No | none |
| Capabilities | Unrestricted Web Access | **No** | see the decision below |
| Capabilities | User-Generated Content | No | The app shows no text, photo or video attributed to a user and has no posting, comments, messaging or profiles. Readers can suggest edits and stories only on the website, with an account; each suggestion passes an automated review and is rewritten before it can change a summary. Apple lists User-Generated Content in the 4+ tier, so a Yes would not change the rating; if App Review asks, switch to Yes and say the same. |
| Capabilities | Social Media | No | no feed of users' posts, no follow, no profiles |
| Capabilities | Social Media Disabled for Users Under 13 | Not applicable | no social media feature |
| Capabilities | Messaging and Chat | No | no messages between users. "Ask about this story" sends free text to an AI model, but stays hidden until aidr.today turns it on: answer this again before the switch |
| Capabilities | Shared Location | No | no location |
| Capabilities | Advertising | No | none |
| Mature themes | Profanity or Crude Humor | None | |
| Mature themes | Horror/Fear Themes | None | |
| Mature themes | Alcohol, Tobacco, or Drug Use or References | None | |
| Mature themes | Dating and Relationships | None | no companion character |
| Medical or wellness | Medical or Treatment Information | None | AI health stories are news headlines, not treatment information |
| Medical or wellness | Health or Wellness Topics | None | same |
| Sexuality or nudity | Mature or Suggestive Themes | **Infrequent** | Headlines can mention AI-made abuse images (live feed, 2026-11-28). |
| Sexuality or nudity | Sexual Content or Nudity | None | no images of it; thumbnails are the publisher's article pictures |
| Sexuality or nudity | Graphic Sexual Content and Nudity | None | |
| Violence | Realistic Violence | **Infrequent** | headlines about lawsuits, abuse, war uses of AI |
| Violence | Cartoon or Fantasy Violence, Prolonged Graphic or Sadistic Realistic Violence, Guns or Other Weapons | None | |
| Chance-Based Activities | Gambling, Simulated Gambling, Contests, Loot Boxes | None | |
| Overrides | Age Categories and Override | Not Applicable | Do not choose Made for Kids. |

Expected result: **13+**. On Apple's page "Infrequent realistic violence" is a 13+ item and "Infrequent mature or suggestive themes" a 9+ item, so 13+ is the highest. After saving, read the per-region ratings. Apple says the Australia, Brazil, Korea and Vietnam tables differ from the global values; accept a higher regional value.

Decision on Unrestricted Web Access (2.3.6 wants honest answers):

- Apple's definition: "Users can navigate to any webpage within the app or freely browse the web. May include: embedded browser functionality or browser app." It is a 16+ item.
- The app opens a known page (the story on aidr.today, a source link, a Settings link) in SFSafariViewController. There is no address bar. The only link field is Suggest a story; it sends the link to aidr.today and never opens it. The Feed video is a YouTube player with touches turned off. Readers can follow links on an opened page.
- Chosen answer: **No**. The app is not a browser. If App Review disagrees and sets 16+, accept it. That changes the rating only.
- Required for this answer: no `WKWebView` for general browsing, no address bar for browsing, SFSafariViewController visible and not obscured (5.1.1(vii)).

AI output and the rating: the app has no on-device model. Summaries are written on the server and only shown. "Ask about this story", an AI chat for signed-in readers who agree first, is hidden until aidr.today turns it on; answer the rating questions again before that. A summary can restate a sensitive story; the "Infrequent" answers cover it.

## Export compliance

- Info.plist carries `ITSAppUsesNonExemptEncryption = NO` (`apps/ios/project.yml`, target AIDR, `info.properties`). Keep it.
- Basis: the app uses only HTTPS through `URLSession` and system encryption. No custom cryptography, no encryption library (sources 15, 16).
- With the key set, App Store Connect does not ask the questions on each upload. Builds 119, 122 and 123 processed to VALID with it.
- If App Store Connect asks anyway: "Does the app use encryption?" Yes, standard encryption through the operating system only. "Does it qualify for an exemption?" Yes. No documentation upload, no CCATS. France: the app is not a secure-storage, secure-communication or anti-virus app.

## Rights reply: if Apple asks for documentation (5.2.1, 5.2.2)

Forum cases show reviewers ask for "documentary evidence" and the threads do not say what satisfied them (sources 26: threads 105345, 115490, 837349). Do not invent permissions. Reply with facts:

```text
AI;DR does not host, copy or resell article content. For each story it shows the headline, a short summary written by a language model, and a picture linked from the source page or post. Every story links to the original page. The sources are public RSS feeds and pages listed at https://aidr.today/data . Article text is never stored or shown. Summaries and headlines are shown to inform and point readers to the publisher. The Feed video is AI;DR's own video on YouTube, played in YouTube's embedded player. If a publisher asks us to remove its feed, headlines or pictures, we remove them promptly: me@duyet.net. Tell us which source you want documentation for and we will send what we have for it.
```

Before submit, confirm two facts in this text against the code: the app shows no article body, and `/data` lists every source. If either is false, change the text.

## Reply: if the review says 4.2 or 4.2.2 (aggregator, "collection of links")

This is the most likely rejection (source 26, threads 82714, 835821, 706456). Forum evidence: reviewers brushed aside bookmarks, share and offline alone. The one documented approval came after the developer named a native-only feature to the reviewer (thread 82714). Reply in Resolution Center, once, with:

```text
Thank you for the review. AI;DR is native SwiftUI, not a wrapped website. Please test these with the steps in the review notes and the attached recording: (1) Feed pages through the day's edition one story at a time; (2) the saved edition and its stories open with no network; (3) notifications for the daily edition, a new edition, trending stories and the weekly edition, each with its own switch; (4) Share as image renders a card on the device with the reader's background, padding and corners; (5) the calendar heat map and weekly editions browse every past edition; (6) the reader's look, text size and language apply across the app. The app ranks stories, writes short summaries and builds a digest; it is not a list of links. We are happy to adjust anything specific.
```

If it is rejected a second time with the same text, file one appeal with the App Review Board with the same facts. Apple staff in the forums say: one appeal per rejection, give specific reasons, answer any request for information first (source 26, thread 786954).

## Story questions (add when the feature is switched on)

"Ask about this story" is in the build but shows only when aidr.today turns it on (`AGENT_ENABLED`). Before the switch, add this line to the Notes block and shorten another one, because the block is near its 4000 bytes:

> 9. Ask about this story: sign in with the demo account, open a story, tap Ask about this story under the tags. A consent screen names what is sent and who receives it (AnyRouter, its AI model provider, Firecrawl, Cloudflare). See and delete the data in Settings > Privacy > Story questions.

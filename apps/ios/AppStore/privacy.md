# App Privacy: answers, policy gaps and the privacy manifest

Scope: AI;DR for iPhone v1, bundle id `oneni.aidr.app`. Optional account (Clerk), no ad or third-party analytics SDK, anonymous product analytics through our own endpoint, no tracking.
Guideline anchors: 5.1.1(i) privacy policy link in the metadata and in the app; 5.1.2 data use; 2.3 privacy information must match the app. See sources.md.

## Answer in one line

Declare these, all not linked to the user and not used for tracking, purpose Analytics unless said otherwise: **Usage Data > Other Usage Data** (request counts), **Usage Data > Product Interaction** (the anonymous events of C10 to C14) and **Identifiers > Device ID** (the random analytics id of C11, purpose Analytics; and the push token with its install id of C8, purpose **App Functionality**). The optional-account entries (Name, Email Address, User ID) stay as they are, linked, App Functionality, and gain one: **Other Data > Other Data Types**, linked, App Functionality, not tracking, for the app settings stored with a signed-in account (C16). **The label in App Store Connect is set by the owner by hand; it does not change when this file does.** Exact answers are in "App Store Connect: App Privacy" below. Ship no build with the analytics or the push registration until the label says this.

Why not "Data Not Collected": the worker counts every call to `/api/public`, `/api/feed`, `/api/story/:id` and `/api/week/:week` in an Analytics Engine dataset (route, status, coarse client type, and once a day an open marker that carries no identifier; `apps/web/src/lib/usage.ts`). The app sends an `X-AIDR-Client: ios/<version>+<build>` header and an `AIDR-iOS/<version>` User-Agent on every request (`APIClient.swift`), so the server can count requests per client; it stores the client type and the app version, never the header text or an identifier. The privacy policy says so. The app calls those routes, so a label of "Not Collected" would contradict the policy. Apple defines "collect" as sending data off the device in a way that lets you keep it longer than needed to serve the request (source 14). A request counter kept in a dataset meets that wording. An extra, harmless disclosure never gets an app rejected. A label that contradicts the published policy can.

Why the story open count does not change the label: `POST /api/read` sends the story id, the word open and the channel `ios`, once a day, with no reader id (C1). It is another product interaction, not linked to the user, which the label already declares. It is not an identifier of the reader and not user content. The analytics events still carry no story id (C14).

Why the open marker does not change the label: it answers "was the app opened today, this month, ever" with the same three values for every reader, so it cannot single out a person or a device. It is a usage count, so it stays in Other Usage Data, not linked, Analytics, with no new category (not Identifiers: no User ID or Device ID; not Product Interaction: it records no tap or screen). If the app ever sends a value that differs between readers (an install id, a random token, a timestamp finer than the day), C9 fails: declare Identifiers > Device ID and rework the answer before release.

Why the label now also lists Product Interaction and Device ID: the app sends events such as "story opened" and "shared" under a random install id. Apple counts an id like that as a device identifier (Identifiers > Device ID) and the events as Product Interaction, even though the id is made by us, resets when the reader turns the switch off, and links to nothing. Not linked, not tracking: the data is not joined with other apps' data, no ad network sees it and there is no third-party SDK. Do not add `AppTrackingTransparency`. If any of C10 to C14 stops being true (an SDK, the IDFV or a Clerk id as `distinct_id`, free text in a param, no opt-out), the answers below are wrong: stop and rework them before release.

If the operator later stops counting app requests in the worker, change the answer to "No, we do not collect data from this app" and delete the `NSPrivacyCollectedDataTypes` entry below. Change both in the same release.

## Owner steps for "Ask about this story" (C17)

The build that has it ships with the feature hidden: the entry shows only when aidr.today turns `AGENT_ENABLED` on. The data is declared from that build on, before the switch. In App Store Connect, by hand:

1. App Privacy: add **User Content > Other User Content**, App Functionality, linked to the user, not used for tracking. **Other Data Types** stays as it is and now also covers the topics.
2. App Information > Age Rating: answer the questions again. The app now has an AI chat that answers free-text questions.
3. App Review Information: before the switch, add the line under "Story questions" in `review-notes.md` to the notes, so the feature is not hidden from Apple (2.3.1(a)).
4. Turn `AGENT_ENABLED` on only after the label is saved and the policy at `https://aidr.today/privacy` has the "Ask about this story" paragraph.

## Conditions this answer rests on

The app lane must keep these true. Each one is checkable.

| #   | Condition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | How to check                                                                                                                                                                            |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Opening a story sends one `POST https://aidr.today/api/read` with `item_id`, `kind` `open` and `channel` `ios`. Once per story per calendar day on this device. Release builds only, and only while Share anonymous usage is on. Debug builds, the screenshot fixture, UI tests and offline send nothing. The request is built with `urlRequest`, so it carries no `X-AIDR-Seen` and no analytics id. A response other than 204 is forgotten, and the next open can try again. The call does not block the page. The rising page of a swipe does not count.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `ReadOpenTests`; `rg -n "api/read" apps/ios` lists `ReadOpen.swift` and `StoryScreen.swift`                                                                                                                                             |
| C2  | The only third-party SDK is Clerk, for the optional sign-in. No analytics, crash or ad SDK or code from any vendor. Analytics is our own code (`AnalyticsClient.swift`) that talks to aidr.today only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `apps/ios/project.yml` packages are `AIDRKit` and `Clerk` (sign-in only); `rg -n "posthog" -i apps/ios` returns nothing                                                                 |
| C3  | List thumbnails (Today rows, the digest, archive rows, the Brief's blurred backdrop, and the background prefetch) are requested through `/api/thumb/:id`, a 144 px square (`THUMB_SIDE` in `apps/web/src/routes/api/thumb.$id.ts`). Larger pictures (story hero, newspaper lead, Brief page card, iPad grid card, week lead, share-card background, notification attachment) load from the publisher's server, which receives the IP, like any web server. No larger server variant exists, by decision. Checked 2026-11-28: production answers `/api/thumb` with a 302 to the publisher, so the app follows it and the publisher also sees the IP for a thumbnail until the server resizes in place (DESIGN.md B5). The copy therefore says "requested through aidr.today", never "the publisher does not see your address". The app says the same in Settings > Privacy. | `rg -n "image_url\|api/thumb" apps/ios` shows which views use which. The policy sentence must match the result.                                                                         |
| C4  | A reader who has not signed in has nothing linked to them on any server: the anonymous events of C10 to C14 carry a random id that is tied to no account, name or device id, and a push registration (C8) is anonymous too. Sign-in creates a Clerk account. Signed out, the settings (topics, timeline, language, look, text size, notification choices) stay in `UserDefaults`, apart from the few a push registration carries, and `PrefsSyncEngine` sends nothing; signed in they also sync to the account (C16).                                                                                                                                                                                                                                                                                                                                                                                                                                      | code review: the analytics id is never sent with a Clerk id, and the events hold no account field; `PrefsSyncEngineTests.signedOutNothingIsSent`                                        |
| C5  | The app writes to aidr.today with these requests, and no others: the open count to `/api/read` (C1), the anonymous batch to `/api/e` (C10), the anonymous push registration to `/api/push/devices` (C8), the design test counts to `/api/ab` (C18), signed in the settings to `/api/me/prefs` (C16) and the story questions to `/api/me/agent` (C17), the picture and video reports and the model notes to `/api/report` (C19, C20), and story suggestions to `/api/contribute` from the app and the share sheet (C22). `ReaderReport` is in AIDRKit but nothing in the app calls it (C21). The Suggest a story sheet sends the link itself; it no longer only opens the website. | `rg -n "httpMethod\|POST\|PUT" apps/ios/AIDR apps/ios/AIDRKit/Sources apps/ios/AIDRShare` finds `AnalyticsClient.swift`, `ReadOpen.swift`, `ABTest.swift`, `PrefsClient.swift`, `PushRegistrar.swift`, `StoryAgentClient.swift`, `MediaReport.swift`, `ModelFeedback.swift`, `ReaderReport.swift`, `ContributeClient.swift` and the helper in `APIClient.swift`; a new file in that list needs a row here |
| C6  | The Foundation Models prompt and output never leave the device. No logging of them off device. (No Foundation Models code in 0.1.x.)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `rg -n "LanguageModelSession" apps/ios` shows no network call nearby                                                                                                                    |
| C7  | The only web content inside the app is the Feed video: YouTube's IFrame player (`youtube.com/iframe_api`, host `youtube-nocookie.com`) in a `WKWebView` with touches off (`AIDR/Brief/BriefPlayer.swift`, `AIDRKit/.../BriefVideoLayout.swift`). YouTube receives the IP address and applies its own policy. It is not an SDK in the app, so it is not declared as a third-party partner on the label; the policy names it (F6 in review-2026-12.md).                                                                                                                                                                                                                                                                                                                                                                                                      | `rg -n "WKWebView" apps/ios` lists only BriefPlayer                                                                                                                                     |
| C8  | The app calls `registerForRemoteNotifications` only when the reader has turned notifications on and iOS allows them. It then sends `PUT https://aidr.today/api/push/devices` (`AIDRKit/.../PushRegistrar.swift`): the push token, a random install id (the server stores only its SHA-256), language, push kinds (`trending` or none), the followed topics only while "Only my topics" is on, time zone and app version. **The token is never linked to an account**: no `Authorization` header, no Clerk id, no analytics id, no `X-AIDR-Seen`. Turning notifications off in the app sends `DELETE` with the install id and then deletes the id. Taking the permission back in iOS Settings does the same the next time the app opens. If that request fails it is sent again the next time the app opens. The install id is in the Keychain, this device only, so it can outlive a deleted app. The token is never written to the phone or a log. Daily, edition-ready and weekly stay local `UNNotificationRequest`s; trending is a push only when the server answers that it sends it, otherwise local. | `rg -n "registerForRemoteNotifications" apps/ios/AIDR` lists only `PushAppDelegate.swift`; `PushRegistrarTests` pin the body, the missing `Authorization` header and the withdrawal |
| C9  | The open marker carries no identifier. The app sends `X-AIDR-Seen: d`, `dm` or `n` on the first request of a UTC day (`AIDRKit/.../SeenMarker.swift`). It keeps three UserDefaults flags (last day, last month, ever) and nothing else: no UUID, no device id, no timestamp finer than the day, no value that differs between two readers. The Worker accepts those three values for the iOS bucket only and stores one blob next to the route and status (`apps/web/src/lib/usage.ts`). The analytics id of C11 is separate: the marker never carries it, and `/api/e` calls do not send the marker.                                                                                                                                                                                                                                                      | `rg -n "identifierForVendor\|advertisingIdentifier\|X-AIDR-Seen" apps/ios/AIDR apps/ios/AIDRKit/Sources` shows only `SeenMarker` and `APIClient`; `SeenMarkerTests` pin the stored keys |
| C10 | No analytics SDK and no third-party domain in the app. Events go to `POST https://aidr.today/api/e`; the Worker forwards them to PostHog server-side. The PostHog project is the website's, so every iOS event carries `platform: "ios"` and `app_version`, and website dashboards filter on `platform`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `rg -n "https://" apps/ios/AIDRKit/Sources/AIDRKit/AnalyticsClient.swift` shows no host; `apps/ios/project.yml` has no analytics package                                                |
| C11 | The analytics id is a random UUID made on first launch and kept in `UserDefaults` (`aidr.analytics.id`). It is never the IDFA, the IDFV, the Clerk user id or any value derived from them, and the app never calls `identify`. It is sent as `distinct_id` with `$process_person_profile: false`; the Worker sets `$geoip_disable` and does not forward the client IP.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `rg -n "identifierForVendor\|advertisingIdentifier\|ASIdentifierManager" apps/ios` returns nothing; `AnalyticsClientTests` pin the key and the UUID shape                               |
| C12 | Not linked. Nothing in an event, and no field next to it, joins the id to a person: no name, email, account id, device id, IP address or location.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `AnalyticsEvent.swift` holds only enum values; `ios-events.test.ts` rejects any other param kind                                                                                        |
| C13 | Opt-out: Settings > Privacy > Share anonymous usage, on by default. Off stops sending, clears the queue and deletes the id; on again makes a new id. Events are never written to disk. Debug builds, the screenshot fixture, UI tests and `AIDR_OFFLINE` send nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `AnalyticsClientTests`; UI id `settings-analytics-toggle`                                                                                                                               |
| C14 | Analytics events (`POST /api/e`) take enum params only, never free text, URLs, titles or story ids. The open count (C1) is not an analytics event: its body is the story id, `open` and `ios`, and nothing else. The Worker drops any event or param not in `IOS_EVENTS`, and `ios-events.test.ts` keeps the Swift list and the Worker list equal.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `apps/web/src/lib/analytics/ios-events.test.ts`, `worker/__tests__/ios-events.test.ts`                                                                                                  |
| C15 | What the reader likes, hides or opens, and the weights the app builds from it to order stories, stay on the device (`UserDefaults` key `aidr.taste`) and are not collected: no analytics event carries a story, topic, tag or source. The one request that carries a story id is the open count in C1, and it carries no reader id. The App Privacy label does not change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `rg -n "aidr.taste\|TasteStore" apps/ios/AIDR apps/ios/AIDRKit/Sources` shows reads and writes of `UserDefaults` only; `AnalyticsEvent.swift` holds no taste value                      |
| C16 | Settings sync only while signed in. `PrefsClient` sends `GET/PUT https://aidr.today/api/me/prefs` with the Clerk session token; the Worker stores one row per Clerk user id (`user_prefs`, migration 0108), and the Clerk `user.deleted` webhook deletes it. The document holds ReaderPrefs (topics, timeline, language, look, text size, layout) and the notification time and kinds, each with the time it was chosen. Never in it: the notification main switch (it stands for the system permission), a push token or install id, the analytics id or switch, the open marker, the Today list or grid choice, onboarding state. The request does not go through `APIClient.send`, so it never carries `X-AIDR-Seen`, and it carries no analytics id. No analytics event is added.                                                                                                     | `SyncedPrefsTests`, `PrefsClientTests` (no `X-AIDR-Seen`), `PrefsSyncEngineTests`; `rg -n "api/me/prefs" apps/ios` lists only `PrefsClient.swift`                                       |
| C17 | "Ask about this story" sends no question or story until the reader is signed in, aidr.today says it is on, and the reader has agreed on the consent screen. Before that, a signed-in app only asks aidr.today, with the session token, whether it is on and whether the account has anything stored. The consent screen (`StoryAgentConsentView`) names the data and each company that gets it (guideline 5.1.2(i)). Then `StoryAgentClient` sends the story id, the question, the language and the consent version to `https://aidr.today/api/me/agent` with the Clerk session token. The Worker keeps chats and topics 90 days and notes a year in one object per account, passes the question, story, recent messages, notes and topics to a model provider through AnyRouter, and a short query to Firecrawl when it searches the web, with no name, email or account id. It adds a write to the list in C5. No analytics event and no `X-AIDR-Seen` go with it. The reader sees and deletes it all in Settings > Privacy > Story questions; the Clerk `user.deleted` webhook deletes it too. | `StoryAgentTests`; `rg -n "api/me/agent" apps/ios` lists only `StoryAgentClient.swift` and its tests |
| C18 | Design tests (`AIDRKit/.../ABTest.swift`) send `POST https://aidr.today/api/ab` with a test name, version `a` or `b` and `seen` or `goal`: no id of any kind. Release builds only, and only while Share anonymous usage is on. The Worker adds one to a per-day count in D1 and forwards nothing. It is Product Interaction, already declared, so the label does not change. |
| C19 | Reporting a picture or video on a story (`AIDRKit/.../MediaReport.swift`, from the story screen) sends `POST https://aidr.today/api/report` with the story id, `image` or `video`, and the picture's or video's URL. No account, analytics id or install id goes with it, and no `X-AIDR-Seen`. The Worker keeps the report in D1 (`reader_reports`) with the client, the app version and a SHA-256 of the IP address for rate limits, and deletes it after 365 days. | `rg -n "MediaReporter" apps/ios/AIDR` lists only `StoryScreen.swift`; `rg -n "REPORT_RETENTION_DAYS" apps/web/worker/reader-reports.ts` |
| C20 | Reporting a model page (`AIDRKit/.../ModelFeedback.swift`, from `ModelReportSheet`) sends `POST https://aidr.today/api/report` as reader feedback with no story id. The note is built by the app from the model's name, its lab and one fixed reason ("Model X (lab): Missing logo"); the reader types nothing. Stored like C19; the note is cleared after 90 days. | `ModelReportSheet.swift` passes `reason.note` from a fixed enum; `rg -n "NOTE_RETENTION_DAYS" apps/web/worker/reader-reports.ts` |
| C21 | `AIDRKit/.../ReaderReport.swift` can send the v2 report body (summary, translation, picture, video, link, explain, feedback), including a free-text `note` of up to 500 characters for `feedback`. Nothing in the app calls it, so the app sends none of these. Wiring it to a screen with a text field adds free text from the reader: declare it before that build ships. | `rg -n "ReaderReporter\|ReaderReport(" apps/ios/AIDR apps/ios/AIDRShare` returns nothing |
| C22 | Suggest a story (`ContributeSheet`) and Send to AI;DR in the share sheet (`AIDRShare/ShareViewController.swift`) send `POST https://aidr.today/api/contribute` (`AIDRKit/.../ContributeClient.swift`) with the link, the title the sharing app gives (up to 160 characters), the origin (`ios.app` or `ios.share`) and a random install id (`aidr.contribute.id` in `UserDefaults`; the share extension keeps its own). From the app, a signed-in reader's Clerk session token goes too; the share sheet never sends one. The Worker stores the suggestion in D1 (`submissions`) with the install id, a SHA-256 of the IP address and, signed in, the Clerk user id and display name; signing in later attaches that install id's earlier suggestions to the account. A suggestion can become a public story. The Clerk `user.deleted` webhook does not delete or unlink `submissions` rows. No analytics id and no `X-AIDR-Seen` go with it. | `rg -n "ContributeClient.live" apps/ios` lists `ContributeSheet.swift` and `ShareViewController.swift`; `linkAnonymousSubmissions` in `apps/web/worker/contributions.ts` |

C5 has changed: the app now posts suggestions itself (C22). The answers below do not cover C19 to C22 yet, and the owner decides the label in App Store Connect: see "Open label questions" after the table. When the app posts a suggestion or signs the reader in itself, also declare Contact Info > Email Address and User Content > Other User Content, purpose App Functionality. The "optional disclosure" exemption does not fit: it needs the reader's account name shown in the form and an affirmative send each time (source 14).

## App Store Connect: App Privacy, question by question

| Question in App Store Connect                                                                 | Answer                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Privacy Policy URL                                                                            | `https://aidr.today/privacy` after the iOS section below is published                                                                                                                                                    |
| User Privacy Choices URL                                                                      | leave empty (optional)                                                                                                                                                                                                   |
| Do you or your third-party partners collect data from this app?                               | **Yes**                                                                                                                                                                                                                  |
| Contact Info (name, email, phone, address, other)                                             | **Name** and **Email Address**: App Functionality, linked to identity, not used for tracking (optional sign-in). Identifiers > **User ID**: the same                                                                     |
| Health & Fitness                                                                              | not collected                                                                                                                                                                                                            |
| Financial Info                                                                                | not collected                                                                                                                                                                                                            |
| Location (precise, coarse)                                                                    | not collected                                                                                                                                                                                                            |
| Sensitive Info                                                                                | not collected                                                                                                                                                                                                            |
| Contacts                                                                                      | not collected                                                                                                                                                                                                            |
| User Content (emails or messages, photos or videos, audio, gameplay, customer support, other) | **Other User Content**: **App Functionality**, **linked**, **not used for tracking**. Only for a signed-in reader who agreed to ask about stories: the questions, answers and notes (C17). Nothing else (see C5) |
| Browsing History                                                                              | not collected                                                                                                                                                                                                            |
| Search History                                                                                | not collected. Search runs over the cached edition on the device.                                                                                                                                                        |
| Identifiers (user ID, device ID)                                                              | **User ID**: App Functionality, linked, not tracking (optional sign-in, as above). **Device ID**: collected, **Analytics**, **not linked**, **not used for tracking** (the random analytics id, C11). The push token and its install id (C8) are the same data type: tick **App Functionality** as a second purpose, still **not linked**, **not used for tracking** |
| Purchases                                                                                     | not collected                                                                                                                                                                                                            |
| Usage Data: **Product Interaction**                                                           | **collected**: **Analytics**, **not linked**, **not used for tracking** (C10 to C14)                                                                                                                                     |
| Usage Data: Advertising Data                                                                  | not collected                                                                                                                                                                                                            |
| Usage Data: **Other Usage Data**                                                              | **collected**                                                                                                                                                                                                            |
| Diagnostics (crash, performance, other)                                                       | not collected. Apple's own opt-in crash reports are Apple's collection, not ours.                                                                                                                                        |
| Other Data                                                                                    | **Other Data Types**: **App Functionality**, **linked**, **not used for tracking**. Only for a signed-in reader: the app settings stored with the account so another device gets them (C16), and the topics of the stories they asked about (C17). Signed out nothing is sent. |

For Other Usage Data:

| Follow-up                                                | Answer                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Is this data linked to the user's identity?              | No. It holds a route, a status, a coarse client type and the app version. No identifier, no IP address. |
| Do you or your partners use this data to track the user? | No                                                                                                      |
| Why is it collected?                                     | **Analytics** only                                                                                      |

Tracking: No. Do not add `AppTrackingTransparency` or `NSUserTrackingUsageDescription`. Third-party partners: none.

### Open label questions (C19 to C22, 2026-12-31)

Not answered in App Store Connect yet; this file does not change the label.

1. **Suggestions (C22).** A link and title sent by the reader is User Content > Other User Content, App Functionality, not tracking. It is linked when the reader is signed in, and later sign-in links the earlier anonymous ones. Today that type is declared only for story questions (C17); it should also name suggestions.
2. **The suggestion install id (C22).** A random id per install that can be joined to an account on sign-in. It is Identifiers > Device ID for App Functionality, and because sign-in links it, it is linked to the user, unlike the analytics id (C11), which stays not linked.
3. **Reports (C19, C20).** A story id with a picture or video URL, or a fixed note about a model, sent when the reader taps Report. Not linked, no tracking. It is closest to User Content > Customer Support, or Other Usage Data; neither is declared for reports today.
4. **Account deletion and suggestions (C22).** Deleting an account removes the settings and story questions but leaves `submissions.user_id` and `user_name`. The policy should say so, or the webhook should clear them.

## Privacy policy: gaps found at https://aidr.today/privacy (read 2026-11-28)

Status 2026-12-03: the live page has an "iPhone app" section (`apps/web/src/routes/privacy.tsx`) and its Changes clause names the App Store listing, so G1, G3 (for the app) and G8 are done. Still open: the section says "daily reminder" only, does not name the YouTube player, and does not say how to delete a website account made through Contribute. The ready-to-paste text below has all three; it is fix F6 in review-2026-12.md (web lane).

The page is dated "Effective 21 October 2026" and says it "covers https://aidr.today and the aidr Chrome new-tab extension". It has nothing for an iPhone app.

| #   | Gap                                                                                                                                                            | Why it matters                                                                                                     | Fix                                                                                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | No iOS app section. The scope sentence names the website and the Chrome extension only.                                                                        | 5.1.1(i): the policy must cover the app. A reviewer opens the link and looks for the app.                          | Publish the iOS section below and change the scope sentence.                                                                                      |
| G2  | The opening "Single purpose" text describes only the extension ("It does nothing else").                                                                       | It reads as the policy of one product.                                                                             | Restructure by surface: Website, Chrome extension, iPhone app.                                                                                    |
| G3  | No general retention, deletion or consent-revocation statement. Only the email digest ("Unsubscribing deletes all of it") and comments (90 days) say anything. | 5.1.1(i) asks for retention and deletion policy and how to revoke consent or request deletion.                     | One short "Your choices and deletion" block (in the section below).                                                                               |
| G4  | The long analytics paragraph (Google Analytics 4, PostHog with session replay, Jitsu, Seline) is about the website.                                            | A reviewer who reads it next to a label that says little data is collected may think the label is wrong.           | State in the iOS section that the app loads none of them. Keep the website text as it is.                                                         |
| G5  | "No account, no ads, and no sale of data" sits next to the Clerk sign-in paragraph.                                                                            | The two lines look inconsistent.                                                                                   | Reword to "No ads and no sale of data. Accounts exist only on the website."                                                                       |
| G6  | "Email contributions" says content is kept only when the sender signs in. "Mail from an address with no account keeps no content."                             | The app has no accounts, so a reader's suggestion from the app is dropped. See the cross-lane bug in checklist.md. | Either accept mail from non-accounts, or keep the sentence and do not promise the feature (decision in checklist.md, section "Cross-lane items"). |
| G7  | `/privacy?lang=vi` returned the English text. The app and the listing are Vietnamese.                                                                          | Vietnamese readers got an English policy. Not a rule, but a quality risk.                                          | Done 2026-12-04: `PrivacyVi.tsx` serves the whole policy in Vietnamese.                                                                           |
| G8  | The "Changes" clause promises to update "this page and the extension listing".                                                                                 | Misses the App Store listing.                                                                                      | Add "and the App Store listing".                                                                                                                  |
| G9  | Contact is `me@duyet.net` in the first paragraph only.                                                                                                         | 1.5 wants easy contact on the Support URL page too.                                                                | Put the same contact on `/support`.                                                                                                               |
| G10 | The privacy link is not in the app yet.                                                                                                                        | 5.1.1(i) wants it "within the app in an easily accessible manner".                                                 | Settings row "Privacy Policy" that opens the URL. App lane item.                                                                                  |

### Ready to paste: iOS section, English

```text
iPhone app (AI;DR for iPhone)
Signing in is optional; reading needs no account. If you sign in, Clerk, our sign-in provider, receives your email address, name and account id. Delete your account in the app under Settings, Privacy.
It loads no third-party analytics, advertising or tracking code, and it does not ask to track you.
If you leave "Share anonymous usage" on in Settings > Privacy, the app sends anonymous counts (for example that a story was opened, shared or liked, with fixed values only) to aidr.today under a random id that belongs to no account and to no device identifier. It holds no name, email, location or story text. Turn it off in Settings and the id is deleted. While it is on, the app also counts which of two versions of a small design detail you saw and whether you then opened a story. That count holds no id.
The app asks aidr.today for the public edition. Like any server, aidr.today receives your IP address with each request. We never store it. A Cloudflare rate limiter keeps a one-minute counter for your IP address. We also count each API request by route, status and a coarse client type, with no identifier, to see how much each surface is read.
The last edition and a picture cache are saved on your iPhone only. Your settings (topics, timeline, language, look, text size and notification choices) stay on your iPhone while you are signed out, and nothing about them is sent except what push notifications need (see Notifications below). Once you sign in, they are stored with your account on aidr.today, linked to your account id, so your other devices signed in to the same account get them. Permission to notify stays on each device. Signing out keeps the copy on your iPhone; deleting your account deletes the stored settings. Deleting the app deletes what is on the iPhone. Syncing adds no analytics.
Story pictures, and the picture in the daily notification, load from the publisher's site, which receives your IP address like any web server. Small list thumbnails are requested through aidr.today. When you tap Read original, the page opens in an in-app Safari view. The publisher's own policy applies there.
Notifications (the daily edition, a new edition, trending stories and the weekly edition) are made on your iPhone after it checks aidr.today. Trending alerts you turn on can also arrive as push notifications from our server, with a silent push that refreshes the app when a new edition is out. For that the app sends aidr.today a push token, a random install id (we store only its hash), your language, the kinds you chose, your time zone and the app version, and the topics you follow while "Only my topics" is on. None of it is linked to an account, and it is deleted when you turn notifications off in the app, or the next time you open the app after turning them off in iOS Settings. The install id is kept in the iPhone's Keychain until then. Turn each kind off in the app, or all of them in iOS Settings > Notifications.
The Feed tab can play the day's AI;DR video in YouTube's embedded player (youtube-nocookie.com). YouTube receives your IP address and applies Google's privacy policy.
Share as image builds the picture on your iPhone. Nothing is uploaded.
Ask about this story: a signed-in reader who agrees first can ask an AI model about a story. aidr.today receives the question, the story and your language, and keeps the questions, answers and topics with your account for 90 days and the notes you asked it to remember for a year. An AI model provider, reached through AnyRouter (today for models from DeepSeek and Google), receives the question, the story, the last few messages, your notes and topics; Firecrawl, a web search service, receives a short search query when the web is needed; Cloudflare Workers AI may receive search words for older stories. None of them receives your name, email or account id. See and delete all of it in Settings > Privacy > Story questions. Deleting your account deletes it.
Suggest a story opens aidr.today/contribute in an in-app Safari view. Sending a story there needs a website account, covered by the website sections above, which you can delete at any time.
The app sends its name and version (for example ios/0.1.0+12) with each request so we can count requests per app. It is not an identifier.
Your choices and deletion: without an account the app keeps nothing tied to you on our servers. Turn off Share anonymous usage in Settings > Privacy to stop the anonymous counts and delete their random id. Delete the app to remove its local data. Turn off notifications in iOS Settings. To delete an email you sent to submit@aidr.today, write to me@duyet.net.
```

### Ready to paste: iOS section, Vietnamese

```text
Ứng dụng iPhone (AI;DR cho iPhone)
Đăng nhập là tùy chọn; đọc tin không cần tài khoản. Nếu bạn đăng nhập, Clerk, dịch vụ đăng nhập của chúng tôi, nhận địa chỉ email, tên và mã tài khoản của bạn. Xóa tài khoản ngay trong ứng dụng ở Cài đặt, Quyền riêng tư.
Ứng dụng không tải mã phân tích, quảng cáo hay theo dõi của bên thứ ba, và không xin quyền theo dõi bạn.
Nếu bạn để bật “Chia sẻ số liệu sử dụng ẩn danh” trong Cài đặt, ứng dụng gửi các lượt đếm ẩn danh (ví dụ một tin được mở, chia sẻ hoặc thích, chỉ với các giá trị cố định) tới aidr.today dưới một mã ngẫu nhiên không thuộc tài khoản nào và không phải mã định danh thiết bị. Không có tên, email, vị trí hay nội dung tin. Tắt trong Cài đặt là mã bị xóa. Khi công tắc đang bật, ứng dụng cũng đếm bạn đã thấy phiên bản nào trong hai phiên bản của một chi tiết thiết kế nhỏ và sau đó có mở tin hay không. Số đếm này không chứa mã nào.
Ứng dụng lấy bản tin công khai từ aidr.today. Như mọi máy chủ, aidr.today nhận địa chỉ IP của bạn trong mỗi yêu cầu. Chúng tôi không lưu địa chỉ này. Bộ giới hạn tốc độ của Cloudflare giữ một bộ đếm một phút cho địa chỉ IP của bạn. Chúng tôi cũng đếm mỗi yêu cầu API theo đường dẫn, mã trạng thái và loại ứng dụng khách ở mức đại khái, không kèm mã định danh, để biết mỗi kênh được đọc nhiều hay ít.
Bản tin gần nhất và bộ nhớ đệm ảnh chỉ được lưu trên iPhone của bạn. Khi chưa đăng nhập, cài đặt (chủ đề, dòng tin, ngôn ngữ, giao diện, cỡ chữ và lựa chọn thông báo) cũng chỉ nằm trên iPhone và không được gửi đi, trừ những gì thông báo đẩy cần (xem mục Thông báo bên dưới). Khi bạn đăng nhập, các cài đặt này được lưu cùng tài khoản của bạn trên aidr.today, gắn với mã tài khoản, để các thiết bị khác đăng nhập cùng tài khoản nhận được chúng. Quyền nhận thông báo vẫn riêng cho từng máy. Đăng xuất vẫn giữ bản trên iPhone; xóa tài khoản là xóa các cài đặt đã lưu. Xóa ứng dụng là xóa dữ liệu trên iPhone. Việc đồng bộ không thêm số liệu phân tích nào.
Ảnh thu nhỏ trong danh sách đi qua aidr.today. Ảnh lớn hơn, và ảnh trong thông báo hằng ngày, được tải từ máy chủ của nhà xuất bản, nơi nhận địa chỉ IP của bạn như mọi máy chủ web. Khi bạn chạm Đọc bài gốc, trang mở trong khung Safari ngay trong ứng dụng. Chính sách riêng của nhà xuất bản áp dụng ở đó.
Thông báo (bản tin hằng ngày, bản tin mới, tin Trending và bản tin tuần) được tạo ngay trên iPhone sau khi ứng dụng kiểm tra aidr.today. Tin Trending mà bạn bật còn có thể đến dưới dạng thông báo đẩy từ máy chủ của chúng tôi, kèm một thông báo đẩy im lặng để ứng dụng làm mới khi có bản tin mới. Để làm việc đó, ứng dụng gửi cho aidr.today mã thông báo đẩy, một mã cài đặt ngẫu nhiên (chúng tôi chỉ lưu bản băm), ngôn ngữ, các loại thông báo bạn chọn, múi giờ và phiên bản ứng dụng, cùng các chủ đề bạn theo dõi khi bật “Chỉ chủ đề của tôi”. Không dữ liệu nào trong số này được gắn với tài khoản, và chúng được xóa khi bạn tắt thông báo trong ứng dụng. Mã cài đặt nằm trong Keychain của iPhone cho tới lúc đó. Bạn tắt từng loại trong ứng dụng, hoặc tắt hết trong Cài đặt iOS > Thông báo.
Tab Feed có thể phát video AI;DR của ngày trong trình phát nhúng của YouTube (youtube-nocookie.com). YouTube nhận địa chỉ IP của bạn và áp dụng chính sách quyền riêng tư của Google.
Chia sẻ dạng ảnh tạo ảnh ngay trên iPhone. Không có gì được tải lên.
Hỏi về tin này: người đọc đã đăng nhập và đồng ý trước có thể hỏi một mô hình AI về một tin. aidr.today nhận câu hỏi, tin và ngôn ngữ của bạn, lưu câu hỏi, câu trả lời và chủ đề cùng tài khoản trong 90 ngày và các ghi chú bạn nhờ nhớ trong một năm. Một nhà cung cấp mô hình AI, qua AnyRouter (hiện là mô hình của DeepSeek và Google), nhận câu hỏi, tin, vài tin nhắn gần nhất, ghi chú và chủ đề của bạn; Firecrawl, dịch vụ tìm kiếm web, nhận một truy vấn ngắn khi cần tra cứu trên web; Cloudflare Workers AI có thể nhận từ khóa khi tìm trong các tin cũ. Không bên nào nhận tên, email hay mã tài khoản của bạn. Xem và xóa tất cả trong Cài đặt > Quyền riêng tư > Hỏi về tin. Xóa tài khoản cũng xóa chúng.
Gợi ý tin mở trang aidr.today/contribute trong khung Safari ngay trong ứng dụng. Gửi tin ở đó cần tài khoản trên website, theo các mục về website ở trên, và bạn có thể xóa tài khoản đó bất cứ lúc nào.
Ứng dụng gửi tên và phiên bản của nó (ví dụ ios/0.1.0+12) trong mỗi yêu cầu để chúng tôi đếm số yêu cầu theo ứng dụng. Đây không phải mã định danh.
Lựa chọn và xóa dữ liệu của bạn: nếu không đăng nhập, ứng dụng không giữ gì gắn với bạn trên máy chủ của chúng tôi. Tắt “Chia sẻ số liệu sử dụng ẩn danh” trong Cài đặt để ngừng các lượt đếm ẩn danh và xóa mã ngẫu nhiên của chúng. Xóa ứng dụng để xóa dữ liệu cục bộ. Tắt thông báo trong Cài đặt iOS. Muốn xóa một email đã gửi tới submit@aidr.today, hãy viết tới me@duyet.net.
```

Two label strings in the Vietnamese text ("Đọc bài gốc", "Vì sao đáng chú ý") must match the app's own strings. Check them against `Localizable.xcstrings` before publishing.

## PrivacyInfo.xcprivacy

Copy to `apps/ios/AIDR/PrivacyInfo.xcprivacy` (target resources). `check-metadata.py` parses this block and checks every category and reason code against Apple's list.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>NSPrivacyTracking</key>
	<false/>
	<key>NSPrivacyTrackingDomains</key>
	<array/>
	<key>NSPrivacyCollectedDataTypes</key>
	<array>
		<dict>
			<key>NSPrivacyCollectedDataType</key>
			<string>NSPrivacyCollectedDataTypeEmailAddress</string>
			<key>NSPrivacyCollectedDataTypeLinked</key>
			<true/>
			<key>NSPrivacyCollectedDataTypeTracking</key>
			<false/>
			<key>NSPrivacyCollectedDataTypePurposes</key>
			<array>
				<string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string>
			</array>
		</dict>
		<dict>
			<key>NSPrivacyCollectedDataType</key>
			<string>NSPrivacyCollectedDataTypeName</string>
			<key>NSPrivacyCollectedDataTypeLinked</key>
			<true/>
			<key>NSPrivacyCollectedDataTypeTracking</key>
			<false/>
			<key>NSPrivacyCollectedDataTypePurposes</key>
			<array>
				<string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string>
			</array>
		</dict>
		<dict>
			<key>NSPrivacyCollectedDataType</key>
			<string>NSPrivacyCollectedDataTypeUserID</string>
			<key>NSPrivacyCollectedDataTypeLinked</key>
			<true/>
			<key>NSPrivacyCollectedDataTypeTracking</key>
			<false/>
			<key>NSPrivacyCollectedDataTypePurposes</key>
			<array>
				<string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string>
			</array>
		</dict>
		<dict>
			<key>NSPrivacyCollectedDataType</key>
			<string>NSPrivacyCollectedDataTypeOtherUserContent</string>
			<key>NSPrivacyCollectedDataTypeLinked</key>
			<true/>
			<key>NSPrivacyCollectedDataTypeTracking</key>
			<false/>
			<key>NSPrivacyCollectedDataTypePurposes</key>
			<array>
				<string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string>
			</array>
		</dict>
		<dict>
			<key>NSPrivacyCollectedDataType</key>
			<string>NSPrivacyCollectedDataTypeOtherDataTypes</string>
			<key>NSPrivacyCollectedDataTypeLinked</key>
			<true/>
			<key>NSPrivacyCollectedDataTypeTracking</key>
			<false/>
			<key>NSPrivacyCollectedDataTypePurposes</key>
			<array>
				<string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string>
			</array>
		</dict>
		<dict>
			<key>NSPrivacyCollectedDataType</key>
			<string>NSPrivacyCollectedDataTypeOtherUsageData</string>
			<key>NSPrivacyCollectedDataTypeLinked</key>
			<false/>
			<key>NSPrivacyCollectedDataTypeTracking</key>
			<false/>
			<key>NSPrivacyCollectedDataTypePurposes</key>
			<array>
				<string>NSPrivacyCollectedDataTypePurposeAnalytics</string>
			</array>
		</dict>
		<dict>
			<key>NSPrivacyCollectedDataType</key>
			<string>NSPrivacyCollectedDataTypeProductInteraction</string>
			<key>NSPrivacyCollectedDataTypeLinked</key>
			<false/>
			<key>NSPrivacyCollectedDataTypeTracking</key>
			<false/>
			<key>NSPrivacyCollectedDataTypePurposes</key>
			<array>
				<string>NSPrivacyCollectedDataTypePurposeAnalytics</string>
			</array>
		</dict>
		<dict>
			<key>NSPrivacyCollectedDataType</key>
			<string>NSPrivacyCollectedDataTypeDeviceID</string>
			<key>NSPrivacyCollectedDataTypeLinked</key>
			<false/>
			<key>NSPrivacyCollectedDataTypeTracking</key>
			<false/>
			<key>NSPrivacyCollectedDataTypePurposes</key>
			<array>
				<string>NSPrivacyCollectedDataTypePurposeAnalytics</string>
				<string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string>
			</array>
		</dict>
	</array>
	<key>NSPrivacyAccessedAPITypes</key>
	<array>
		<dict>
			<key>NSPrivacyAccessedAPIType</key>
			<string>NSPrivacyAccessedAPICategoryUserDefaults</string>
			<key>NSPrivacyAccessedAPITypeReasons</key>
			<array>
				<string>CA92.1</string>
			</array>
		</dict>
		<dict>
			<key>NSPrivacyAccessedAPIType</key>
			<string>NSPrivacyAccessedAPICategoryFileTimestamp</string>
			<key>NSPrivacyAccessedAPITypeReasons</key>
			<array>
				<string>C617.1</string>
			</array>
		</dict>
	</array>
</dict>
</plist>
```

What each required-reason entry covers (reason texts are from a third-party copy of Apple's table, source 11; confirm on the live page):

| Category and code       | Use it when the app                                                                                              | Keep or drop                                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| UserDefaults `CA92.1`   | reads or writes its own settings: language, look, text size, notification switches and time, `@AppStorage`       | Keep. Certain.                                                                                                                                        |
| FileTimestamp `C617.1`  | reads dates, size or metadata of files in its own container: the feed cache age, the 200 MB image cache trimming | Keep if any cache code calls `attributesOfItem`, `contentModificationDateKey`, `creationDateKey`, `fileSize`, `stat`. Drop only if a grep finds none. |
| DiskSpace `E174.1`      | checks free space to decide whether to write or delete cache files                                               | Add only if the app calls `volumeAvailableCapacity*` or `systemFreeSize`                                                                              |
| SystemBootTime `35F9.1` | measures elapsed time with `systemUptime`, `mach_absolute_time`, `clock_gettime`                                 | Add only if used                                                                                                                                      |
| ActiveKeyboards         | never                                                                                                            | not used                                                                                                                                              |

Find the real answer in the repo before submit:

```bash
rg -n "UserDefaults|AppStorage" apps/ios
rg -n "attributesOfItem|contentModificationDate|creationDate|fileSize|URLResourceKey|stat\(" apps/ios
rg -n "volumeAvailableCapacity|systemFreeSize|systemUptime|mach_absolute_time|clock_gettime" apps/ios
```

Then archive and run Product > Archive > Distribute > Generate Privacy Report in Xcode. It lists the APIs the binary uses. Since 1 May 2024 App Store Connect needs an approved reason for every required-reason API the code uses before it accepts an upload (source 6). `URLCache`, `BGTaskScheduler`, `UNUserNotificationCenter` and Foundation Models are not required-reason APIs (inferred from the category list, which has five categories).

## Other binary privacy items

- No `NSUserTrackingUsageDescription`. No Contacts, Location, Camera or photo-library read strings. One usage string: `NSPhotoLibraryAddUsageDescription` ("Save AI;DR story cards to your photo library." / "Lưu thẻ tin AI;DR vào thư viện ảnh của bạn."), used only when the reader picks Save Image for a share card. The "+" background uses `PhotosPicker`, which needs no permission. Notification permission has no Info.plist key.
- Ask for notification permission when the reader turns the reminder on, not at first launch. The app must work without it (4.5.4, 5.1.1(iv), 5.1.2(i)).
- The Release build carries `aps-environment = production` (#1168) and the `remote-notification` background mode. The app registers a push token when notifications are on (C8). The label must declare it as Identifiers > Device ID, App Functionality, not linked, not tracking. The label and the policy change in the same release as the first build that registers.

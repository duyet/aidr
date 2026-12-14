# Analytics events

Generated from `apps/web/src/lib/analytics/events.ts` by `pnpm --filter @aidr/web analytics:docs`. Do not edit by hand.

Every event the app sends is a row in the registry. Three kinds are not rows in the table below: events the Chrome extension sends, listed under Extension events, events the iPhone app sends, listed under iPhone app events, and events a vendor script sends by itself, listed under Vendor automatic events. `track(name, params)` accepts only registry names and their exact params, so a wrong name, a missing or extra param, or an enum value outside its list fails `check-types`. At runtime, keys outside the row are dropped and each value must pass its kind. No kind accepts free text: a param holds an item id, an enum value, a number, a pathname without its query, a slug written in code, or a category or tag name from the feed. PostHog events also carry `surface: "web"`.

To add an event, add a row with the product question it answers, call `track()`, and rerun the command above.

## Events

| Event | Sender | Sinks | Params | Fires from | Question |
| --- | --- | --- | --- | --- | --- |
| `page_view` | browser | ga4 | `page_path`: pathname<br>`page_type`: `home`, `story`, `day`, `week`, `calendar`, `data`, `subscribe`, `about`, `other` | `apps/web/src/components/PageViewTracker.tsx` | Which pages and page types do readers reach? |
| `channel_landing` | browser | ga4, posthog | `channel`: `extension`, `telegram`, `email`, `facebook`, `youtube`, `rss`, `share`, `other`<br>`page_type`: `home`, `story`, `day`, `week`, `calendar`, `data`, `subscribe`, `about`, `other`<br>`page_path`: pathname<br>`utm_medium?`: code slug<br>`utm_campaign?`: code slug<br>`utm_content?`: code slug | `apps/web/src/components/PageViewTracker.tsx` | Which channel, campaign and slot brings readers in, and to which page? |
| `nav_click` | browser | ga4, posthog | `to`: `/`, `/weeks`, `/calendar`, `/models`, `/papers`, `/about`, `/brand`, `/mcp`, `/data`, `/data/algo`, `/data/runs`, `/contribute`, `/release`, `/changelog`, `/privacy`, `/terms`, `/sign-in`, `/ios`, `app_store`, `testflight`, `extension`, `telegram`, `github`, `duyet.net`, `anyrouter.dev`<br>`placement`: `header`, `header_menu`, `timeline_menu`, `phone_menu`, `footer`, `subscribe_page`, `tab_bar`, `story_end`, `home_rail`, `ios_page`, `story_page` | `apps/web/src/components/AppStoreInstall.tsx`<br>`apps/web/src/components/HomeRail.tsx`<br>`apps/web/src/components/NewsFooter.tsx`<br>`apps/web/src/components/header/HeaderAuth.tsx`<br>`apps/web/src/components/header/HeaderNav.tsx`<br>`apps/web/src/components/header/TabBar.tsx`<br>`apps/web/src/components/header/TimelineMenu.tsx`<br>`apps/web/src/components/header/lib.ts`<br>`apps/web/src/components/story-page/StoryPage.tsx`<br>`apps/web/src/components/subscribe/ChromeChannel.tsx`<br>`apps/web/src/components/subscribe/McpChannel.tsx`<br>`apps/web/src/routes/ios.tsx` | `to` is one of `NAV_TARGETS` (route path like `/weeks`, or a bare name like `github`, never an href or query). Which navigation links get used, from which placement? |
| `channel_click` | browser | ga4, posthog | `channel`: `extension`, `telegram`, `email`, `facebook`, `youtube`, `rss`, `share`, `other`<br>`placement`: `header`, `header_menu`, `timeline_menu`, `phone_menu`, `footer`, `subscribe_page`, `tab_bar`, `story_end`, `home_rail`, `ios_page`, `story_page`<br>`lang?`: `vi`, `en` | `apps/web/src/components/HomeRail.tsx`<br>`apps/web/src/components/NewsFooter.tsx`<br>`apps/web/src/components/header/FollowEmail.tsx`<br>`apps/web/src/components/header/lib.ts`<br>`apps/web/src/components/story-page/StoryEndCard.tsx`<br>`apps/web/src/components/subscribe/ChromeChannel.tsx`<br>`apps/web/src/components/subscribe/FacebookChannel.tsx`<br>`apps/web/src/components/subscribe/TelegramChannel.tsx` | Which follow or install CTA, in which placement, gets clicked? |
| `rss_subscribe` | browser | ga4, posthog | `target`: `copy`, `feedly`, `inoreader`, `newsblur`, `feed`<br>`lang`: `vi`, `en` | `apps/web/src/components/subscribe/RssChannel.tsx` | On the RSS tab, which feed language gets copied or opened, and in which reader? |
| `mcp_install` | browser | ga4, posthog | `target`: `cursor`, `vscode`, `vscode-insiders`, `lmstudio`, `claude-ai`, `claude-code` | `apps/web/src/components/mcp/McpInstallButtons.tsx` | Which MCP client do readers add the AI;DR server to, by deeplink or by copying the URL or command? |
| `topic_filter` | browser | ga4, posthog | `tag`: feed label<br>`from`: `nav`, `trending`, `search` | `apps/web/src/components/CategoryNav.tsx`<br>`apps/web/src/components/SearchBox.tsx`<br>`apps/web/src/components/TrendingChips.tsx` | Which topics do readers filter by, and from where? |
| `older_days_gated` | browser | ga4, posthog | `from`: `grid`, `list` | `apps/web/src/components/grid/LoadMore.tsx` | How often does a signed-out reader reach for older days and get the sign-in prompt, in the grid or the list? |
| `search` | browser | ga4, posthog | `query_len`: integer ≥ 0 | `apps/web/src/components/SearchBox.tsx` | Do readers run a full search? |
| `tldr_toggle` | browser | ga4, posthog | `view`: `image`, `rows2`, `rows3` | `apps/web/src/components/TldrSection.tsx` | Do readers prefer the image, 2-row or 3-row TL;DR? |
| `calendar_open` | browser | ga4, posthog | `placement`: `popover`, `sheet` | `apps/web/src/components/header/CalendarButton.tsx` | Do readers browse past editions? |
| `intro_video_open` | browser | ga4, posthog | `placement`: `header`, `phone_menu` | `apps/web/src/components/header/IntroVideo.tsx` | Does the intro video get opened? |
| `story_view` | browser | ga4, posthog | `item_id`: item id (hex)<br>`via`: `row`<br>`page_type`: `home`, `story`, `day`, `week`, `calendar`, `data`, `subscribe`, `about`, `other` | `apps/web/src/components/StoryRow.tsx` | Which stories get opened, how, and on which page? |
| `source_click` | browser | ga4, posthog | `item_id`: item id (hex)<br>`placement`: `row`, `dialog`, `sources`<br>`len?`: `very_short`, `short`, `medium`<br>`v?`: integer ≥ 0 | `apps/web/src/components/LeadStory.tsx`<br>`apps/web/src/components/ShareWeekButton.tsx`<br>`apps/web/src/components/StoryRow.tsx`<br>`apps/web/src/components/story-dialog/DialogHeader.tsx`<br>`apps/web/src/components/story-page/StoryPage.tsx`<br>`apps/web/src/components/story-page/StorySourceLine.tsx`<br>`apps/web/src/components/story/StorySources.tsx` | Is the summary enough, or do readers go to the source? |
| `summary_length_set` | browser | ga4, posthog | `to`: `very_short`, `short`, `medium`<br>`from`: `very_short`, `short`, `medium`<br>`placement`: `customize` | `apps/web/src/components/prefs/Customize.tsx` | Which summary length do readers choose, and from which one? |
| `summary_rate` | browser | ga4, posthog | `item_id`: item id (hex)<br>`len`: `very_short`, `short`, `medium`<br>`v?`: integer ≥ 0<br>`vote`: `up`, `down` | `apps/web/src/components/report/SummaryRating.tsx` | Is the summary at this length useful to readers? |
| `media_open` | browser | ga4, posthog | `item_id?`: item id (hex)<br>`media`: `thumb`, `image`, `video`<br>`index?`: integer ≥ 0 | `apps/web/src/components/StoryThumb.tsx`<br>`apps/web/src/components/story-page/StoryMedia.tsx`<br>`apps/web/src/components/story/MediaGallery.tsx` | Is story media worth its bytes? |
| `prefs_change` | browser | ga4, posthog | `pref`: `bg`, `theme`, `font`, `fontSize`, `density`, `reset`, `tldrCount`, `bilingualDialog`, `sections.trending`, `sections.tldr`, `sections.days`, `sections.categories`, `layout`, `accent`, `highlight`, `headFont`, `bilingual`, `bilingualFirst`, `tldrCols`, `tldrView`, `newsCols`, `thumbs`, `votes`, `sidebar`, `summaries`, `feedDays`, `infiniteDays`, `look`, `skin`<br>`pref_value?`: `default`, `cream`, `gray`, `dark`, `black`, `auto`, `light`, `sans`, `serif`, `dense`, `compact`, `medium`, `comfortable`, `relaxed`, `spacious`, `airy`, `8`, `12`, `16`, `on`, `off`, `newspaper`, `yellow`, `blue`, `green`, `rose`, `violet`, `topic`, `one`, `none`, `vi`, `en`, `1`, `2`, `3`, `image`, `rows2`, `rows3`, `7`, `night`, `bilingual`, `aidr` | `apps/web/src/components/HomeSections.tsx`<br>`apps/web/src/components/TldrSection.tsx`<br>`apps/web/src/components/header/LayoutSwitch.tsx`<br>`apps/web/src/components/prefs/Customize.tsx`<br>`apps/web/src/components/story-dialog/DialogHeader.tsx` | Which reader settings get changed, and to what? |
| `lang_change` | browser | ga4, posthog | `lang`: `vi`, `en` | `apps/web/src/routes/__root.tsx` | How often do readers switch language, and to which? |
| `subscribe_submit` | browser | ga4, posthog | `source`: `news`, `extension` | `apps/web/src/lib/subscribe-post.ts` | Who starts an email signup, from which form? |
| `subscribe_success` | browser | ga4, posthog | `source`: `news`, `extension` | `apps/web/src/lib/subscribe-post.ts` | Which forms turn into a signup request? |
| `subscribe_error` | browser | ga4, posthog | `source`: `news`, `extension`<br>`reason`: `invalid`, `rate_limited`, `network`, `server` | `apps/web/src/lib/subscribe-post.ts` | Why do signups fail? |
| `web_vitals` | browser | ga4, posthog | `metric_name`: `LCP`, `CLS`, `INP`, `FCP`, `TTFB`<br>`value`: integer ≥ 0<br>`metric_value`: number<br>`metric_rating`: `good`, `needs-improvement`, `poor`<br>`metric_id?`: code slug<br>`navigation_type`: `navigate`, `reload`, `back-forward`, `back-forward-cache`, `prerender`, `restore`, `soft-navigation`<br>`edge_cache`: `HIT`, `STALE`, `R2`, `MISS`, `none`<br>`page_path`: pathname | `apps/web/src/lib/analytics/web-vitals.ts` | Are Core Web Vitals healthy, by edge cache state? |

## Extension events

The Chrome extension has no analytics SDK (its privacy policy forbids one). It sends each event as a GET to `/api/extension`, tagged `ref=extension` and the `utm_*` params listed under Outgoing link tags, with the event name and its params joined into `utm_content`. The route ignores the query and returns the release JSON, so these events reach no vendor and exist only in Cloudflare request logs. Rows are `EXTENSION_EVENTS` in the registry file. Where a name matches a web event, the param set is the extension's own: `prefs_change` uses `to` where the web row uses `pref_value`, and `channel_click` has no `placement`.

| Event | Params | Fires from | Question |
| --- | --- | --- | --- |
| `page_view` | none | `apps/extension/js/newtab.js` | How often is the extension's new tab opened? |
| `lang_change` | `lang`: `vi`, `en` | `apps/extension/js/newtab.js` | How often do new-tab readers switch language, and to which? |
| `prefs_change` | `pref`: `categories`, `trending`, `tldr`, `days`<br>`to`: `on`, `off` | `apps/extension/js/settings-panel.js` | Which new-tab sections do readers turn on or off? |
| `channel_click` | `channel`: `chrome`, `telegram`, `email`<br>`to`: code slug | `apps/extension/js/newtab.js`<br>`apps/extension/js/track.js` | Which follow or install link on the new tab gets clicked? |

## iPhone app events

The iPhone app has no analytics SDK and talks to no third party. It posts a batch of these events to `POST /api/e` (`worker/ios-events.ts`), which keeps only the names and params below and forwards them to the website's PostHog project. Rows are `IOS_EVENTS` in the registry file; the Swift side is `apps/ios/AIDRKit/Sources/AIDRKit/AnalyticsEvent.swift`, and a test fails when the two lists differ. Every event carries `platform: "ios"` and `app_version`, a random install id as `distinct_id` (not the IDFA, the IDFV or the account id), `$process_person_profile: false` and `$geoip_disable: true`. The same project holds the website's events, so website dashboards filter on `platform`. A reader can turn the sending off in Settings, which deletes the id. `on` is `on` or `off`.

| Event | Params | Question |
| --- | --- | --- |
| `app_open` | `surface`: `cold`, `warm` | How often is the app opened from cold start versus resumed? |
| `story_open` | `surface`: `feed`, `today`, `weeks`, `calendar`, `notification`, `search` | Which app screen do readers open stories from? |
| `read_original` | none | Is the summary enough, or do app readers go to the original? |
| `open_aidr_page` | none | How often does a reader open the story's page on aidr.today? |
| `share` | `kind`: `link`, `image`, `text` | Which way do readers share a story: link, image or text? |
| `like` | `dir`: `up`, `down`, `clear` | Do app readers like stories, and take it back? |
| `language_switch` | `to`: `vi`, `en` | Which language do app readers switch to? |
| `notify_toggle` | `kind`: `daily`, `instant`, `trending`, `weekly`, `paper`, `models`<br>`on`: `on`, `off` | Which notification kinds do readers turn on or off? |
| `signin` | `step`: `start`, `done` | How many readers start sign-in in the app, and finish it? |
| `timeline_switch` | `to`: `news`, `papers`, `models` | Which timeline do app readers switch to: news, papers or models? |
| `interview` | `step`: `start`, `done`, `skip` | How many readers start the taste test, finish it, or skip it? |
| `taste_signal` | `kind`: `like`, `unlike`, `hide`, `unhide`, `less`, `open`, `read` | Which kind of signal teaches the taste profile: like, hide, show less or open? |
| `explain_feedback` | `kind`: `simple`, `why`, `terms`<br>`provenance`: `prepared`, `on_device`<br>`helpful`: `yes`, `no` | Do readers find the prepared and on-device explain answers helpful? |

## Vendor automatic events

These are sent by vendor scripts without a `track()` call, so they are not registry rows and app code cannot change their params. The list is `VENDOR_EVENTS` in `apps/web/src/lib/analytics/vendor-events.ts`.

| Vendor | Event | Fires | Handling |
| --- | --- | --- | --- |
| posthog | `$pageview` | On load and on every history change. | Kept; this is why `page_view` goes to GA4 only. URL properties are sanitized in `before_send`. |
| posthog | `$autocapture` | On clicks, form changes and submits on interactive elements. | Kept; link hrefs and page URLs are sanitized in `before_send`. |
| posthog | `$exception` | On uncaught errors and unhandled rejections (`capture_exceptions`). | Kept; page URLs are sanitized in `before_send`. |
| ga4 | `session_start, first_visit, user_engagement` | Sent by gtag.js on its own for every session. | Kept. They carry the sanitized `page_location`. |
| ga4 | `scroll, click, view_search_results, form_start, form_submit` | Enhanced Measurement: 90% scroll, outbound clicks, site search, form interactions. | Must be off in GA4 Admin, see GA4 Enhanced Measurement below. App code cannot change what they send. |
| ga4 | `page_view (history change)` | Enhanced Measurement: page changes based on browser history. | Must be off in GA4 Admin. The app sends its own `page_view` on every route change. |
| jitsu | `page` | Once per full page load, queued through `jitsuQ`. | p.js runs with `data-init-only`, so only the app's call with a sanitized URL is sent. |

Seline loads only when `VITE_SELINE_TOKEN` is set and records its own page views. No custom event goes to it.

## GA4 custom dimensions

GA4 reports a param only after it is registered as a custom dimension, and registration is not retroactive. Register these in GA4 Admin > Custom definitions before deploying a change that adds one. A param shared by several events is one dimension, and its values are the union across those events.

| Parameter | Scope | Values | Events |
| --- | --- | --- | --- |
| `channel` | Event | `extension`, `telegram`, `email`, `facebook`, `youtube`, `rss`, `share`, `other` | `channel_landing`, `channel_click` |
| `edge_cache` | Event | `HIT`, `STALE`, `R2`, `MISS`, `none` | `web_vitals` |
| `from` | Event | `nav`, `trending`, `search`, `grid`, `list`, `very_short`, `short`, `medium` | `topic_filter`, `older_days_gated`, `summary_length_set` |
| `lang` | Event | `vi`, `en` | `channel_click`, `rss_subscribe`, `lang_change` |
| `len` | Event | `very_short`, `short`, `medium` | `source_click`, `summary_rate` |
| `media` | Event | `thumb`, `image`, `video` | `media_open` |
| `metric_name` | Event | `LCP`, `CLS`, `INP`, `FCP`, `TTFB` | `web_vitals` |
| `metric_rating` | Event | `good`, `needs-improvement`, `poor` | `web_vitals` |
| `page_type` | Event | `home`, `story`, `day`, `week`, `calendar`, `data`, `subscribe`, `about`, `other` | `page_view`, `channel_landing`, `story_view` |
| `placement` | Event | `header`, `header_menu`, `timeline_menu`, `phone_menu`, `footer`, `subscribe_page`, `tab_bar`, `story_end`, `home_rail`, `ios_page`, `story_page`, `popover`, `sheet`, `row`, `dialog`, `sources`, `customize` | `nav_click`, `channel_click`, `calendar_open`, `intro_video_open`, `source_click`, `summary_length_set` |
| `pref` | Event | `bg`, `theme`, `font`, `fontSize`, `density`, `reset`, `tldrCount`, `bilingualDialog`, `sections.trending`, `sections.tldr`, `sections.days`, `sections.categories`, `layout`, `accent`, `highlight`, `headFont`, `bilingual`, `bilingualFirst`, `tldrCols`, `tldrView`, `newsCols`, `thumbs`, `votes`, `sidebar`, `summaries`, `feedDays`, `infiniteDays`, `look`, `skin` | `prefs_change` |
| `pref_value` | Event | `default`, `cream`, `gray`, `dark`, `black`, `auto`, `light`, `sans`, `serif`, `dense`, `compact`, `medium`, `comfortable`, `relaxed`, `spacious`, `airy`, `8`, `12`, `16`, `on`, `off`, `newspaper`, `yellow`, `blue`, `green`, `rose`, `violet`, `topic`, `one`, `none`, `vi`, `en`, `1`, `2`, `3`, `image`, `rows2`, `rows3`, `7`, `night`, `bilingual`, `aidr` | `prefs_change` |
| `reason` | Event | `invalid`, `rate_limited`, `network`, `server` | `subscribe_error` |
| `source` | Event | `news`, `extension` | `subscribe_submit`, `subscribe_success`, `subscribe_error` |
| `target` | Event | `copy`, `feedly`, `inoreader`, `newsblur`, `feed`, `cursor`, `vscode`, `vscode-insiders`, `lmstudio`, `claude-ai`, `claude-code` | `rss_subscribe`, `mcp_install` |
| `via` | Event | `row` | `story_view` |
| `view` | Event | `image`, `rows2`, `rows3` | `tldr_toggle` |
| `vote` | Event | `up`, `down` | `summary_rate` |

## Outgoing link tags

`channel_landing` reads the UTM params below from the landing URL. Every aidr.today link we post carries all four, built by `apps/web/worker/utm.ts` (the video scripts use `videos/daily-news/scripts/site-links.mjs`, and YouTube descriptions get theirs in `yt-meta.py`). `apps/web/worker/__tests__/outbound-links.test.ts` renders each surface and fails on an untagged aidr.today link. Third-party URLs, URLs that already have `utm_*`, and links with a subscriber token (settings, unsubscribe, feedback) are never tagged. `lang` is kept as its own param.

| Channel | `utm_source` | `utm_medium` | `utm_campaign` | `utm_content` |
| --- | --- | --- | --- | --- |
| Email digest | `email` | `digest` | `digest-YYYY-MM-DD`, `weekly-YYYY-Www` | `lead`, `s2`..., `cta`, `header`, `view-in-browser`, `lang-switch`, `video`, `channel-*`, `footer-data`, `footer-subscribe` |
| Email welcome, notes | `email` | `welcome`, `notes` | same as medium | `cta`, `header`, `body`, `footer-*` |
| Telegram (posts, day videos, release videos) | `telegram` | `social` | `digest-YYYY-MM-DD`, `story`, `release-vX.Y.Z` | `button-<id8>`, `link-<id8>` on a story post, `button`, `link`, `preview` on a digest |
| Facebook (posts, Reels) | `facebook` | `social` | `digest-YYYY-MM-DD` or `story` | `post-<id8>` on a story post, `post`, `reel` |
| YouTube descriptions | `youtube` | `video` | `digest-YYYY-MM-DD`, `weekly-YYYY-Www`, `release-vX.Y.Z` | `long`, `short` |
| RSS feed | `rss` | `feed` | `story` | `item`, `channel` |
| Extension | `extension` | `newtab` | `aidr_ext` | placement (`brand`, `tldr`, ...) |

`social` is GA4's default-channel-group medium for Organic Social, and `video` with source `youtube` is Organic Video. Email keeps the mail kind as medium, and the edition is the campaign. The RSS `<guid>` stays the untagged permalink, so readers do not re-show items. A story post's `utm_content` ends in `<id8>`, the first 8 characters of the story id (the id in its permalink). The platform's own post id does not exist until the post is sent, so `notifications.message_id` maps (channel, story) to it. Per-post story opens are `item_reads` for that channel and story, the same rows the Top stories card shows. `post_stats` holds the reach and clicks Facebook reports per post and day (`worker/notify/facebook-insights.ts`); `worker/notify/youtube-stats.ts` fills the same table with each day video's view count (in `impressions`, `clicks` NULL) from the Worker's own YouTube OAuth token. Telegram views cannot be read with the Bot API, so that channel is not filled. /data shows the latest row per post under "Posts by channel".

Public API, MCP and `llms.txt` permalinks stay untagged: they are canonical ids that agents cite, not links a reader clicks in a channel.

## GA4 Enhanced Measurement

Turn these off in GA4 Admin > Data streams > Enhanced measurement:

- Page changes based on browser history events. `page_view` is sent by the app on every route change, so this would count each one twice. It also reads the raw URL, including `?q=`.
- Site search. It copies `?q=` into `search_term`, which puts reader search text in GA4.
- Outbound clicks. `source_click` already records source-link clicks with the item id.
- Form interactions. `form_submit` copies the form's URL, including `?q=`, into `form_destination`.

App code cannot change what these send, because they read the browser URL themselves.

PostHog captures its own `$pageview`, so `page_view` goes to GA4 only.

## GA4 destination

Every app event goes to one measurement id, `GA_MEASUREMENT_ID` (`VITE_MEASUREMENT_ID`, default `G-HXJPPQVYQN`, in `apps/web/src/lib/analytics/measurement-id.ts`). The app configures it with `send_page_view: false` and names it in each event's `send_to`.

The Cloudflare Google tag gateway, when it is on for the zone, puts its own `gtag('config', '<id>')` at the top of `<head>`. That id gets gtag.js's automatic hits (its page_view, `session_start`, `user_engagement`, and the Enhanced Measurement events its stream has on), but none of the app's events. To use one property for everything, point the gateway and `VITE_MEASUREMENT_ID` at the same id, or turn the gateway off. `GA4_PROPERTY_ID`, which the /data Audience sync reads, must be the property that owns this measurement id.

After a deploy, check the `tid` of the app's hits with `.agents/skills/verify-aidr/bin/verify-aidr drive ga4-tid`. It loads a campaign URL in headless Chrome and fails unless `channel_landing` goes to `GA_MEASUREMENT_ID` and no app event goes to another id.

## Page URLs

The app hands every vendor a sanitized page URL. GA4 `page_location` and `page_referrer`, PostHog URL properties and autocaptured link hrefs, and the Jitsu page event keep only the query params in `SAFE_PARAMS` (`apps/web/src/lib/analytics/url-privacy.ts`). Search text (`q`) and the subscribe tokens are dropped. An inline `<head>` script moves a subscribe token out of the URL before any vendor script runs.

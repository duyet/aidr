# Prompt ledger, December 2026

Status (2026-12-14, chore/plans-sweep): PARTIAL. Most prompts are done; open items are iOS (iPad, share extension, on-device AI) and owner-only items; the owner-queue job and the daily code-review step landed on this branch (sweep).

Item status (2026-12-14):
- DONE: W01-W06, W08-W10, W12, W14-W17, W19-W26, W28, W29, W32-W39, W42 and I01, I02, I04, I05, I07, I10-I30, I35: evidence in the ledger (spot-checked).
- SUPERSEDED: W04 and W30, per the ledger.
- DONE: W07 stacked bar (`DitherCharts.tsx:44-60`), W13 30-day range (`system-queries.ts:190`), W11 ranking explainer constants, W18 email keyword colour (`worker/mail/render.ts`).
- IN FLIGHT: W27 Cloudflare account move (PR #1090): branch chore/new-cf-account; merge and zone move are owner steps.
- OWNER-ONLY: W31 Chrome Web Store publish: `manifest.json` is 0.1.30; needs the owner's signed-in Chrome (`aidr-cws-release`).
- OWNER-ONLY: W40 daily video posts: #635 and the missing `GITHUB_ALERT_TOKEN`.
- DONE: W41 release pages and film: `releases/v0.1.20.ts` to `v0.1.23.ts`, `videos/releases/v0.1.23*`.
- OWNER-ONLY: W43 all issues, CI green: open needs-owner issues remain.
- DONE: I03 push backend: `worker/push/{apns,consume,devices,jobs}.ts`.
- OWNER-ONLY: I03 switching push on and iOS registration: APNs key and `PUSH_ENABLED`.
- OWNER-ONLY: I06 sign-in: product decision.
- OPEN: I08 on-device Foundation Models: folded into ios-explain-phase2.
- OPEN: I09 share extension: no `AIDRShare` target in `project.yml`.
- OWNER-ONLY: I12 App Store submission: console action.
- OPEN: I31 iPad layout: `TARGETED_DEVICE_FAMILY: "1"`, portrait only.
- DONE: I32-I34 three iOS lanes: ef522bb3 (ios-read-like), 3db54899 (ios-r1-design), 4b31b246 (ios-r1-reliability) are on master.
- OWNER-ONLY: X01 other repos: not in this repo.
- DONE: Automation: deploy-lag live-smoke check, `local:lanes` watch and `sweep` subcommand, `local:release` job.
- OWNER-ONLY: Automation Stop hook `session-end-check.sh`: needs a tracked `.claude/settings.json` (Claude Code config change).
- DONE: Automation `local:owner-queue` weekly digest job (373113d4, sweep).
- DONE: Automation daily `/code-review` step 0 in the issue-loop playbook (6231ae0d, sweep).
- OWNER-ONLY: Automation prompt-ledger extractor and monthly job: reads private prompt logs.
- SUPERSEDED: Automation routing lines in AGENTS.md: chore/no-prose-2026-12 moved rules into checks.
- DONE: Re-prompt lanes A, B, C, E; lane D OWNER-ONLY (W31); lanes F, G, H, I OPEN (I31, I09, I08, I03 iOS half).

Goal: find every ask the owner typed into Claude Code and opencode for this repo, say which are finished, write a re-prompt for each one that is not, and automate what the owner keeps asking for.

Made read-only on 2026-12-03 (UTC) at master `99cfe89d`. Inputs: 66 Claude Code prompts (2026-11-15 to 12-03) and 97 opencode prompts (2026-09-18 to 09-24). 33 opencode entries are subagent briefs or background-task notices the tool wrote, not the owner. That leaves 130 owner prompts.

Evidence is a file and line, a commit, an issue, a workflow run, or a live request. "Inferred" means the code path was read but the result was not seen on the real surface. Source tags: `cc` is Claude Code, `oc` is opencode.

## Summary counts

| Status | Asks |
|---|---|
| DONE | 58 |
| PARTIAL | 4 |
| NOT DONE | 7 |
| IN FLIGHT | 3 |
| OWNER-BLOCKED | 4 |
| OBSOLETE | 2 |
| OUT OF REPO | 1 |
| **Total distinct asks** | **79** |

- Open work an agent can do now: W07, W11, W13, W18, W31, W41, W43, I03, I08, I09, I31.
- Waiting on the owner: W27, W40, I06, I12. The steps are under "Owner queue".
- IN FLIGHT rows are the three unmerged iOS lanes. They are not counted as missing.
- OUT OF REPO was not checked. It needs the other repositories.
- Not counted as asks: 4 questions ("how to manage subscribers", "can you push the IPA to my iPhone", "is the build ready", "have you changed to Jev yet"), slash commands with no ask (`/compact`, `/reload-skills`, one skill install), and one-word acks.

**Red at this head, not caused by this file.** run b4bb0577 failure: Lint, test, types > Lint / deploy b4bb0577 failure: CI / Lint, test, types > Lint. Local master is 1 commit ahead of origin (`99cfe89d style(ui): format the package README`), which reads like the fix for a format failure but is not pushed. Production does not have batch A until Deploy Web Worker is green.

### What the owner repeats

Counted over the 130 owner prompts. One prompt can match more than one row.

| Repeated ask | Prompts | Days |
|---|---|---|
| `/pstack:poteto-mode` typed as a prefix | 27 | 6 |
| deploy or redeploy | 15 | 8 |
| resume, continue, "keep building" | 11 | 9 |
| verify, validate, "make sure" | 10 | 6 |
| release, latest build, publish | 9 | 7 |
| review, then fix what the review found | 9 | 6 |
| commit and push (`cp`, "commit everything") | 7 | 5 |
| merge all branches or PRs | 7 | 5 |
| fix all issues, CI all green | 7 | 5 |
| use lanes or parallel subagents | 7 | 5 |
| the same /data chart change (bar chart) | 6 | 2 |
| `/pstack:unslop`, `/ios-design` | 5 | 4 |

## Ledger

| ID | Ask | Source | Status | Evidence |
|---|---|---|---|---|
| W01 | Jev SystemOne client and the review gates for submissions and suggestions | oc 09-18 | DONE | `apps/web/worker/systemone.ts:166`, `submissions.ts:382`, `suggestions.ts:540`, `wrangler.toml:311` |
| W02 | Jev in scoring and other decision steps | oc 09-18, 09-19, 09-20 | DONE | `worker/llm.ts:1504` calls `callSystemOne` in the score step; `AlgoTab.tsx:185` |
| W03 | Jev explained on /data (LLM tab) and on /about | oc 09-18, 09-19, 09-22 | DONE | `LlmTab.tsx:12` (`JevDecisionsCard`); live `curl https://aidr.today/about` contains "JEV" |
| W04 | Hunt for more data sources | oc 09-18 | OBSOLETE | Open-ended, no target. Sources were added since (`feat/hf-trending-source`, `d32506ce`) |
| W05 | "Updated ..." in the footer and in the AI;DR card links to /data | oc 09-18, 09-24 | DONE | `NewsFooter.tsx:148`, `TldrSection.tsx:256` |
| W06 | Items per day is a full-width bar chart | oc 09-18 x2, 09-19 x3 | DONE | `DitherCharts.tsx:51` (`BarChart`), `OverviewTab.tsx:102,116` |
| W07 | Items per day is a stacked bar: fetched, added | oc 09-18, 09-19 | NOT DONE | `DitherCharts.tsx:44-60` draws one series (`items`). `src/lib/system-queries.ts:487-495` already has a published query and a fetched query |
| W08 | Tokens per day is a (stacked) bar chart with a total row in the tooltip; LLM calls merged into that card | oc 09-18 x3, 09-19 x2 | DONE | `DitherCharts.tsx:241-255` (`stackType="stacked"`, `showTotal`), `:217` (calls in the card) |
| W09 | Last run tile sits next to Subscribers | oc 09-18 | DONE | `OverviewTab.tsx:85-95` |
| W10 | User submissions row has a logo on /data?tab=sources | oc 09-18 | DONE | `SourcesIngestTable.tsx:149-162` (`sourceIconUrl`). Inferred from code, the row was not viewed live |
| W11 | "How stories are scored" shows real values that follow the config | oc 09-18 | PARTIAL | Model chains come from the API (`RankingCard.tsx:2-7`). The formula and its constants are typed into JSX (`RankingExplainer.tsx:17-55`), so a change in `worker/ranking.ts` does not reach the card |
| W12 | CI runs D1 migrations | oc 09-18 | DONE | `.github/workflows/migrate-d1.yml`, `deploy-web.yml` migrate job (`ecb2b50d`) |
| W13 | Every /data chart uses a 30-day range | oc 09-19 | NOT DONE | `system-queries.ts:487,495` (`-14 days`), `OverviewTab.tsx:102`, `TokenBurnCard.tsx:16-17`. PLAN.md B8 says the token table keeps only 7 days, so the labels are wrong today too |
| W14 | Fix React error #418 (hydration) on the homepage | oc 09-19 | DONE | Inferred. No commit names #418. Later hydration fixes: `bf996072`, `8046c37b`. Not re-tested in a browser in this pass |
| W15 | Tell the owner about each new subscriber (Telegram or email) | oc 09-19 | DONE | `worker/subscribe/owner-notify.ts:58`, `handlers.ts:397` |
| W16 | New /data?tab=algo tab with the ranking card, pipeline and AnyRouter note | oc 09-22 x2 | DONE | `AlgoTab.tsx`, `SystemPage.tsx:94`; live 200 |
| W17 | Digest email: lighter, compact, thumbnails | oc 09-22 | DONE | `worker/mail/render.ts:613,752` |
| W18 | Digest email: color the keywords like the website | oc 09-22 | NOT DONE | A search for keyword, topic or highlight in `apps/web/worker/mail/render.ts` and `content.ts` has no hit |
| W19 | /data renders a static shell and each card loads its own data | oc 09-22 | DONE | `useSystemData` per card (`OverviewTab.tsx:100`, `RankingCard.tsx:3`) |
| W20 | Sources tab: volume as a column, Items with a number bar | oc 09-22 x2 | DONE | `SourcesIngestTable.tsx:136-152` |
| W21 | `X-Title: AI;DR` on AnyRouter calls | oc 09-22 | DONE | `worker/llm.ts:588-589`, `systemone.ts:210-211`, test `llm.test.ts:2146` |
| W22 | Public API is cached | oc 09-22 | DONE | `src/routes/api/public.ts:2,38` (ETag and Cache-Control) |
| W23 | Extension header matches the web header, dropdown on mobile, version bump | oc 09-24 x2 | DONE | `apps/extension/newtab.html:69-84`, `1709408a` |
| W24 | Skills that validate the website, the extension and the Telegram flow | oc 09-24 | DONE | `verify-aidr drive` takes homepage, extension, telegram, analytics and all (`--help` output) |
| W25 | Analytics: page view and per-channel tracking | oc 09-24 | DONE | `src/lib/analytics/events.ts:234`, `worker/utm.ts:84` |
| W26 | Audit why most stories had no image | oc 09-24 | DONE | `worker/image-coverage.ts:1-25` (per-source coverage check with measured baselines) |
| W27 | Can AI;DR move to a Cloudflare Free plan account? Audit everything | cc 11-26 | OWNER-BLOCKED | PR #1090 (open since 10-28) moves the account. Its body says merge only after the zone is in the new account and the final D1 copy is done |
| W28 | Top padding above the date line on /date/... | cc 11-28 | DONE | `4f2ab031 fix(web): add space above the story list on day pages`; live 200 |
| W29 | Chrome extension looks the same as the web UI; simple rows, default settings, hide-right-column | cc 11-25, 11-28 | DONE | `7d152a63`, `fb45a635`, `1709408a`; `apps/extension/js/settings.js:30-73` |
| W30 | Hide thumbnails in the extension's ranked list | cc 11-25 | OBSOLETE | Superseded by a later ask: `7a92807b feat(today): show thumbs and mark stories that moved (#1182)`; `settings.js:73` `thumbs: true` |
| W31 | Publish the new extension to the Chrome Web Store | cc 11-25 | NOT DONE | Measured 12-03: Google's update service returns `version="0.1.22"` for `cagjehdlblcobkghgbbilnpefelbmpcg`. `apps/extension/manifest.json` is 0.1.29. `STORE.md` still names 0.1.21 |
| W32 | Story share images served from R2 | cc 11-25 | DONE | `.github/workflows/og-cards.yml` (bucket `aidr-og`, og.aidr.today), `wrangler.toml:62-63` |
| W33 | A story opens in a right-side drawer and the page behind it is blurred | cc 11-25 x2 | DONE | `src/components/StoryDialog.tsx:99` (`backdrop-blur-sm`) |
| W34 | YouTube token that does not die: broker, refresh, secrets in the Worker | cc 11-25 | DONE | `worker/youtube-token.ts`, `youtube-auth.ts`, `.github/workflows/youtube-token.yml` (4 green daily runs) |
| W35 | Use less KV | cc 11-25 | DONE | `062d7a70`, `5688f6b9`; `wrangler.toml` has no `kv_namespaces` |
| W36 | Redesign v2: compact, normal and newspaper layouts in the menu, bilingual body, relaxed home spacing, simpler buttons, all pages | cc 11-15 to 11-17 (13 prompts) | DONE | `plans/redesign-v2.md`, `src/lib/prefs.ts:45`, `header/WideRow.tsx:27` |
| W37 | Remove "đọc trong 60 giây" | cc 11-15 | DONE | `rg "60 giây" apps/web/src apps/extension` finds only an unrelated changelog line |
| W38 | Story page: Read next starts beside the sources and sticks on scroll | cc 11-15 | DONE | `story-page/StoryPage.tsx:354` |
| W39 | Daily video flow redesigned, video in the feed, run starts early in the day | cc 12-03 | DONE | `worker/daily-reel-dispatch.ts`, `ddc4e136`, `src/components/DayVideo.tsx`, `docs/decisions/daily-video-flow.md`. `git cherry master feat/video-flow` marks all 4 commits as already in master |
| W40 | A daily video actually posts every day | cc 12-03, issues #635 #962 | OWNER-BLOCKED | `gh run list --workflow daily-reel.yml`: 6 of 6 scheduled runs failed, 11-28 to 12-03, in "YouTube upload did not post". #962 lists three owner steps: re-mint the token, set `YOUTUBE_BROKER_URL`, give `GITHUB_ALERT_TOKEN` Actions write |
| W41 | A release page and a release film for every web release | standing rule, cc 11-25, oc 09-18 | PARTIAL | Pages and films stop at v0.1.18 (`src/content/releases/`, `videos/releases/`). Tags go to `web-v0.1.22`. PR #1192 (0.1.23) has been open since 12-01 |
| W42 | release-please tracks each component on its own | cc 11-28 | DONE | `.github/release-please-{web,extension,ios,email}.json` |
| W43 | Address all open issues, merge all PRs, keep master CI green | oc 09-19, 09-24, cc 11-25, 12-02 (7 prompts) | PARTIAL | 30 open issues, 20 `needs-owner`, 1 `auto-fix`. Master run at `b4bb0577`: run b4bb0577 failure: Lint, test, types > Lint / deploy b4bb0577 failure: CI / Lint, test, types > Lint. Local master is 1 commit ahead of origin |
| I01 | Native iPhone reader: cache, offline, preloaded images, pulls the aidr API | cc 11-28 x3 | DONE | `AIDRKit/Sources/AIDRKit/ContentCache.swift`, `ImagePipeline.swift`, `APIClient.swift`, `a5e1657e` |
| I02 | Local notifications: daily, edition ready, trending, weekly, with a thumbnail | cc 11-28, 12-03 x2 | DONE | `NotifyScheduler.swift:346-402` (`UNNotificationAttachment`), `342d1d2` |
| I03 | Push like Telegram when a trending story lands (server sends it) | cc 12-03 | NOT DONE | `plans/ios-improve-2026-12/README.md` plans 004, 005, 012 are TODO. No push module under `apps/web/worker`. No migration 0080. The app never registers a device token (`AppStore/review-2026-12.md`) |
| I04 | Trending highlighted in the app, new and moved stories marked | cc 12-01, 12-03 | DONE | `Today/TrendingStrip.swift`, `AIDRKit/.../RankBoard.swift`, `ff2206f7` |
| I05 | Filter content | cc 11-28 x2 | DONE | `Today/FilterChips.swift` |
| I06 | Sign up and sign in | cc 11-28 | OWNER-BLOCKED | Owner said no sign-in in v1 (cc 11-28 10:13). `feat/ios-clerk` is held for Sign in with Apple |
| I07 | Day video plays in the app | cc 11-28 | DONE | `Brief/BriefVideoPage.swift`, `BriefPlayer.swift` |
| I08 | On-device work with Apple Foundation Models | cc 11-28 | NOT DONE | No `import FoundationModels` under `apps/ios`. `plans/ios-app.md:18,46` lists it as Phase 2 |
| I09 | Contribute a link quickly from the app | cc 11-28, 12-03 | PARTIAL | In-app sheet exists (`Contribute/ContributeSheet.swift`). No share extension target (`project.yml:18-77` has app, unit tests, UI tests only), so a link cannot be sent from Safari or X. The in-app account-deletion row is pending (`AppStore/checklist.md:55`, X3b) |
| I10 | Share a story as an image with a background | cc 11-28 | DONE | `AIDRKit/.../ShareCardView.swift`, `ShareCardStyle.swift`, `Share/ShareComposer.swift` |
| I11 | CI builds an IPA for Sideloadly and uploads to TestFlight; reuse one certificate | cc 11-28 x3, 12-02 | DONE | `.github/workflows/ios.yml:204-292,311-339`, `scripts/ci-signing.mjs`; release `ios-v0.1.12` (12-03 18:50) |
| I12 | App Store submission ready | cc 11-28 | OWNER-BLOCKED | The pack is written (`apps/ios/AppStore/*`). Every box in `checklist.md` is unchecked: enrollment, DSA status, listing and a real-device walk are owner steps |
| I13 | Bundle id `oneni.aidr.app` | cc 11-28 | DONE | `apps/ios/project.yml:45` |
| I14 | Reader settings: mode, text size, font, accent, layout | cc 11-28 | DONE | `AIDRKit/.../ReaderPrefs.swift:9-66` |
| I15 | Tap a story to read it in full; "Đọc tiếp" opened a blank page | cc 11-28, 12-03 | DONE | `ec10411 feat(ios): open on a Feed tab, fix Read more, add Contribute` |
| I16 | App icon and launch screen | cc 11-28 x2 | DONE | `apps/ios/scripts/make-app-icon.py`. Look not judged here |
| I17 | Weeks and Calendar tabs | cc 11-28 | DONE | `App/RootView.swift:47-51` |
| I18 | Background fetch and a "last updated" line | cc 11-28 | DONE | `Notifications/BackgroundRefresh.swift:31-37`, `AIDRKit/.../BriefFreshness.swift` |
| I19 | System font by default | cc 11-28 | DONE | `ReaderPrefs.swift:30` (`sans` is the system face). Inferred |
| I20 | API counts which client pulls: iOS, extension, web | cc 11-28 | DONE | `worker/client-usage.ts`, `7a085578` |
| I21 | Performance tests tracked over time, a report artifact, a changelog | cc 11-28 | DONE | `apps/ios/scripts/perf-history.py`, `perf-budgets.json`, branch `ios-metrics`, `scripts/ship-report`, `apps/ios/CHANGELOG.md` |
| I22 | Feed pages with thumbnails and no loud backgrounds | cc 11-29, 12-01 | DONE | `1e9525f7`, `ff2206f7`, `45ad1746` |
| I23 | Tab renamed Feed and opened at launch | cc 12-03 | DONE | `RootView.swift:17,44` |
| I24 | Settings: simpler language rows, language first, footnote removed, style cards redone | cc 12-02, 12-03 | DONE | `ee5e9bf`, `6094ef6`; `AIDRUITests/SettingsJourneyTests.swift:279-283` asserts the footnote is gone |
| I25 | Weekly edition cards, week swipe with motion, day highlights, week banner | cc 12-03 | DONE | `44da7d2`, `Archive/ArchiveCards.swift`, `CalendarTab.swift` |
| I26 | Swipe to the previous and next story | cc 12-01 | DONE | `94f2ade`, `bedc4e0`, `Today/StoryNavigation.swift` |
| I27 | Story picture runs under the status bar | cc 12-01 | DONE | `Story/StoryScreen.swift:91,259` |
| I28 | Compact sources, no floating aidr.today or share button | cc 12-02 | DONE | `d246a44`, `Story/StoryActions.swift:28,83`, `StorySourcesSheet.swift` |
| I29 | Vietnamese reader gets a Tiếng Việt and English switch on a story | cc 12-02 | DONE | `Story/StoryLanguageSwitch.swift` |
| I30 | Gallery: small pictures strip and full screen | cc 12-03 | DONE | `f901424`, `ea6cc40`, `Story/GalleryFilmstrip.swift` |
| I31 | iPad layout | cc 12-03 | NOT DONE | `apps/ios/project.yml:50` `TARGETED_DEVICE_FAMILY: "1"`, `:40` portrait only. No `horizontalSizeClass` or `userInterfaceIdiom` on master or in the three lanes |
| I32 | Hide read stories on the Feed, like a story | iOS goal 12-03 | IN FLIGHT | `feat/ios-read-like` (4 commits ahead of master) |
| I33 | R1 design review fixes | cc 11-28, 12-01 | IN FLIGHT | `feat/ios-r1-design` (6 ahead) |
| I34 | Release build has no test hooks, Release smoke on CI | App Store review F3 | IN FLIGHT | `feat/ios-r1-reliability` (11 ahead) |
| I35 | "Fix all and release" the iOS app | cc 12-01 x2, 12-02, 12-03 | DONE | `7acff2fd chore(ios): release 0.1.12 (#1219)`, `apps/ios/version.txt` 0.1.12 |
| X01 | AnyRouter app uses `oneni.anyr.app`; other repos switch their iOS workflows to the reused certificate and get the secrets | cc 11-28, 12-02 | OUT OF REPO | Not checked. `/home/duyet/project/anyrouter` has no iOS project or workflow. The app lives in another checkout |

## Re-prompts by lane

Each lane is a branch with no PR, landed with `pnpm ship <branch>` (AGENTS.md). Lanes in one wave share no file. No lane deploys, writes remote D1, syncs secrets or merges a web, extension or email release-please PR.

| Lane | Asks | Runs on | Start |
|---|---|---|---|
| A data-charts | W07, W13, W11 | web only | now |
| B mail-keywords | W18 | web only | now |
| C release-pages | W41 | web and video render, Opus for the films | now |
| D cws-publish | W31 | owner's Chrome | now, owner present |
| E push-backend | I03 (server half) | web only, owner deploys | now |
| F ios-ipad | I31 | iOS CI (macOS) | after all three iOS lanes merge |
| G ios-share-ext | I09 | iOS CI (macOS) | after F (both edit `project.yml`) |
| H ios-on-device | I08 | iOS CI (macOS) | after all three iOS lanes merge |
| I ios-push | I03 (app half) | iOS CI (macOS) | after E is deployed and `feat/ios-r1-reliability` merges |

A, B, C, D and E can run together. F and H can run together. G waits for F. Lane A replaces PLAN.md unit B8, which owns the same files. Lanes E and I are iOS plans 004 and 005, which already exist: do not write new plans for them.

### Lane A: data-charts (web only, now)

> Goal: the /data charts match what the owner asked for five times in September and never got in full. Read `apps/web/ALGORITHM.md` only if you touch a query the pipeline also reads.
>
> Gaps, with evidence:
> 1. Items per day draws one series. `apps/web/src/components/system/DitherCharts.tsx:44-60` maps `d.count` to `items`. The owner asked for a stacked bar: fetched against added (published). `apps/web/src/lib/system-queries.ts:487-495` already runs one query for published and one for fetched.
> 2. The range is 14 days (`system-queries.ts:487,495`, `OverviewTab.tsx:102`, `TokenBurnCard.tsx:16-17`, `DitherCharts.tsx:263`). The owner asked for 30 days on every chart. PLAN.md B8 found the token table keeps only 7 days, so "14 days" is already wrong for tokens. Measure first: run the token query against local D1 and read the retention rule in `worker/llm-call-log.ts`. If 30 days of token rows cannot be kept without a migration, show 30 days for items and label the token chart with the real window. Do not write a migration in this lane. Say which you chose.
> 3. `RankingExplainer.tsx:17-55` types the formula constants (1.5, √10, 0.6 + 0.4, 36h, 3.25) into JSX. Export the constants from `apps/web/worker/ranking.ts` (or the shared module the web already imports) and render them, so a ranking change reaches the card. Do not change any value: this is display only, so no `algorithm.ts` entry is needed. If a value must change, stop.
>
> Files you own: `apps/web/src/components/system/{DitherCharts,OverviewTab,TokenBurnCard,RankingExplainer,RankingCard}.tsx`, their tests (`OverviewTab.test.tsx`, `token-burn.test.tsx`, `algo-tab-dedupe.test.ts`), `apps/web/src/components/system/token-burn.ts`, `apps/web/src/lib/system-queries.ts`, `apps/web/src/routes/api/system.activity.ts`. Export-only edits to `apps/web/worker/ranking.ts`.
>
> Tests that must fail before and pass after: Items per day renders two stacked series; the subtitle names the window the query really uses; changing an exported ranking constant changes the explainer text.
>
> Verify: `pnpm exec biome lint` on the touched files, `pnpm --filter @aidr/web exec vitest run src/components/system`, `pnpm --filter @aidr/web check-types`. After the deploy: `curl -s https://aidr.today/api/system/activity | jq '.itemsPerDay | length'` shows the new window, and a screenshot from `verify-aidr screenshot --path '/data'`.

### Lane B: mail-keywords (web only, now)

> Goal: the daily digest email colors its key names the way the website does. Asked on 2026-09-22 with the email redesign. Thumbnails and the compact layout shipped (`apps/web/worker/mail/render.ts:613,752`). The keyword color did not: `rg -i "keyword|topic|highlight" apps/web/worker/mail/render.ts apps/web/worker/mail/content.ts` has no hit.
>
> Read first: `plans/redesign-v2.md` "Topic color" (plain colored text, no underline, no background, darker ink in light mode for 4.5:1), the website's highlighter (`apps/web/src/components` and `packages/libs`, search `highlight`), and the extension's port of it (`apps/extension/js/highlight.js`). Reuse that function. Do not write a second matcher.
>
> Files you own: `apps/web/worker/mail/render.ts`, `apps/web/worker/mail/content.ts`, `apps/web/worker/__tests__/mail.test.ts`.
>
> Rules: inline styles only, Gmail-safe. Dark mode keeps contrast. Subject, preheader, unsubscribe link and `List-Unsubscribe` stay byte-identical. EN and VI never fall back to each other.
>
> Verify: a render test that asserts a known key name is wrapped in a colored span in both languages and that plain text is untouched; `pnpm --filter @aidr/web exec vitest run worker/__tests__/mail.test.ts`; then the `aidr-email-review` skill on today's edition, EN and VI. Nothing ships below 8/10, and the Gmail clip-size row must still pass.

### Lane C: release-pages (web and video, now)

> Goal: every web release has its page and its film. The standing rule says so, and the pages stop at v0.1.18 while tags go to `web-v0.1.22` and PR #1192 (0.1.23) is open. Evidence: `ls apps/web/src/content/releases` ends at `v0.1.18.ts`; `ls videos/releases` ends at `v0.1.18-vi-9x16`; `git tag -l 'web-v*'`.
>
> Follow `.agents/skills/aidr-release/SKILL.md` and `aidr-release-notes`. One page for each of v0.1.19, v0.1.20, v0.1.21, v0.1.22, range = previous page's `compare.head` to the tag. Skip a version only when nothing a reader can see shipped in its range, and say so. Build the v0.1.23 page on the same branch so it publishes when the owner merges #1192. One film for the newest reader-visible version (EN and VI, 16:9 and 9:16), designed by an Opus session per the skill. Older versions get a page without a film unless the owner asks.
>
> Files you own: new `apps/web/src/content/releases/v0.1.19.ts` to `v0.1.23.ts`, the `RELEASES` registry file and its test, new folders under `videos/releases/`, screenshots the skill writes. Check that every ranking, prompt or model-chain change in each range has an EN and VI entry in `algorithm.ts`. If one is missing, report it. Do not edit `algorithm.ts` in this lane.
>
> Gates: never merge #1192. A film ships only at 8/10 on `aidr-video-review`. Copy goes through `aidr-unslop`. A YouTube upload or a Facebook post is a message outside the run: stop and hand the owner the file and the caption.
>
> Verify: `pnpm --filter @aidr/web exec vitest run src/routes/-release.test.tsx src/routes/-release-index.test.tsx`; after deploy `curl -s -o /dev/null -w '%{http_code}' https://aidr.today/release/v0.1.22` is 200.

### Lane D: cws-publish (owner's Chrome, now)

> Goal: Chrome Web Store serves the current extension. Measured on 2026-12-03: `curl -s 'https://clients2.google.com/service/update2/crx?response=updatecheck&acceptformat=crx3&prodversion=140.0&x=id%3Dcagjehdlblcobkghgbbilnpefelbmpcg%26uc'` returns `version="0.1.22"`. `apps/extension/manifest.json` is 0.1.29. Seven releases, including the web-parity UI the owner asked to publish on 11-25, never reached readers.
>
> Follow `.agents/skills/aidr-cws-release/SKILL.md`: `pnpm --filter @aidr/web pack-cws`, check `manifest.json` is at the zip root, refresh the listing screenshots for the new UI, upload and submit through the owner's signed-in Chrome. Stop at any password or verification prompt.
>
> Files you own: `apps/extension/STORE.md` (it still says 0.1.21), `apps/extension/store/**`.
>
> Verify: the same curl returns 0.1.29 once the review passes. Until then, report the dashboard status ("Pending review") and the submit time.

### Lane E: push-backend (web only, now; owner deploys)

> Goal: the Worker sends an APNs push when a trending story is posted, as Telegram gets one. Asked on 12-03 ("support notification, similar to telegram, when adding some more trending news"). Today the app has local notifications only, and they fire only when iOS grants a background refresh.
>
> Execute `plans/ios-improve-2026-12/004-apns-push-backend.md` as written. It is self-contained. Changes since it was written: migrations 0080 and 0081 are no longer both free (`ls apps/web/migrations` ends at `0081_notifications_posted_idx.sql`), so take the next free number and add the rollback note the same way `25cbdb3a` did. PLAN.md batch A changed `worker/notify/telegram.ts` and `worker/owner-alerts.ts`: run the plan's drift check first.
>
> Files you own: the plan's file list (new `apps/web/worker/push/**`, the migration, the device-token route, `wrangler.toml` push vars with `PUSH_ENABLED = "false"`, tests, `docs/decisions/apns-transport.md`).
>
> Stops: the first send, the migration on remote D1 and the APNs key are owner steps. Finish with the switch off and the probe command written down.
>
> Verify: the plan's vitest files and `pnpm --filter @aidr/web check-types`.

### Lane F: ios-ipad (iOS CI, after the three iOS lanes merge)

> Goal: the app installs on iPad and uses the width. Asked on 12-03. Evidence: `apps/ios/project.yml:50` `TARGETED_DEVICE_FAMILY: "1"`, `:40` portrait only, and no `horizontalSizeClass` or `userInterfaceIdiom` anywhere under `apps/ios`, on master or in `feat/ios-r1-design`, `feat/ios-r1-reliability`, `feat/ios-read-like`.
>
> Wait until those three branches are on master: they own `RootView.swift`, `Today/*`, `Archive/*`, `StoryScreen.swift` and `project.yml`.
>
> Load the `ios-design` and `liquid-glass-design` skills and read `apps/ios/DESIGN.md`. Smallest change that reads well: device family `"1,2"`, all orientations on iPad; a capped reading column for Today, Story, Day and Week in regular width; a two-column story list or a sidebar only where it helps; the Feed pager and share card keep their phone aspect, centered. Add the iPad listing screenshots to `AppStore/screenshots.md` and `check-screenshots.py`, because the store then requires them.
>
> Files you own: `apps/ios/project.yml`, `apps/ios/AIDR/App/RootView.swift`, new `apps/ios/AIDR/App/AdaptiveLayout.swift`, the screen files that need the column cap, one new UI journey on an iPad simulator, `apps/ios/scripts/pick-simulator.py` and its test if the picker cannot choose an iPad, `apps/ios/AppStore/{screenshots.md,check-screenshots.py,app-store-connect.md}`.
>
> Verify: `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios drive` on a `feat/ios-ipad` branch, with the iPad journey's screenshots in the run artifacts. Look at them (`Read` the PNGs): no stretched rows, no clipped tab bar.

### Lane G: ios-share-ext (iOS CI, after lane F)

> Goal: a reader sends a link to AI;DR from Safari, X or any share sheet, and the app has the account-deletion path App Review asks for. Evidence: `apps/ios/project.yml:18-77` has three targets (app, unit tests, UI tests) and no extension; the in-app sheet (`AIDR/Contribute/ContributeSheet.swift`) only takes a pasted link; `apps/ios/AppStore/checklist.md:55` lists the in-app deletion row as pending (X3b), and `review-2026-12.md` F1 calls it a 5.1.1(v) risk.
>
> Build a Share Extension that takes a URL, reuses `ContributeLink.parse` and `ContributeLink.submit` (move them into AIDRKit so both targets import them), and opens `https://aidr.today/submit?lang=..&url=..`. Add a "Delete account" row in Settings that opens `https://aidr.today/account` (the web route has deletion: `apps/web/src/routes/account.tsx`).
>
> Files you own: new `apps/ios/AIDRShare/**`, `apps/ios/project.yml` (new target, second bundle id `oneni.aidr.app.share`), `apps/ios/scripts/ci-signing.mjs` (second App ID and profile), `AIDR/Contribute/ContributeSheet.swift`, new `AIDRKit/Sources/AIDRKit/ContributeLink.swift` and its test, `AIDR/Settings/SettingsScreen.swift` (one row), `AppStore/{checklist.md,review-notes.md,privacy.md}`.
>
> Stops: a new App ID in the developer account is an owner step if the API key lacks the role. Report it and leave the target building unsigned.
>
> Verify: unit tests for the moved parser, `verify-aidr-ios drive`, and the unsigned IPA contains `PlugIns/AIDRShare.appex` (`unzip -l`).

### Lane H: ios-on-device (iOS CI, after the three iOS lanes merge)

> Goal: small AI tasks run on the phone with Apple Foundation Models. Asked in the first iOS prompt on 11-28. Evidence: no `import FoundationModels` under `apps/ios`; `plans/ios-app.md:18,46` specs it as Phase 2 and it was never started.
>
> Build what the plan names and no more: "Explain simply" and "Why it matters" on a story, gated on `SystemLanguageModel.default.availability`, hidden when unavailable, never a required path. The model reads only the story's own title and summary in the column on screen. No network call. Label the output as written on the device.
>
> Files you own: new `apps/ios/AIDR/Intelligence/**`, new `apps/ios/AIDRKit/Sources/AIDRKit/OnDevicePrompt.swift` and its test (prompt building is pure and testable; the model call is not), one insertion point in `AIDR/Story/StoryScreen.swift`, `apps/ios/AppStore/{privacy.md,review-notes.md}`.
>
> Verify: unit tests for the prompt builder; `verify-aidr-ios drive` shows the story screen unchanged on a simulator without the model. The feature itself needs a real device with Apple Intelligence: say plainly that this part is unverified and give the owner the three taps to check it on TestFlight.

### Lane I: ios-push (iOS CI, after lane E is deployed and `feat/ios-r1-reliability` merges)

> Execute `plans/ios-improve-2026-12/005-apns-ios-registration.md`, then `012-push-edition-weekly.md` once 004's transport probe is recorded as working in `docs/decisions/apns-transport.md`. 001 (notification reliability) goes first if it is still TODO. Files and verification are in each plan. They share `RootHost.swift`, `NotifyScheduler.swift` and `DebugHooks.swift` with the reliability lane, which is why this waits.

### Owner queue (no agent can finish these)

| Ask | What the owner does | Evidence |
|---|---|---|
| W40 daily video | Re-mint the YouTube token and publish the OAuth consent screen; set repo variable `YOUTUBE_BROKER_URL`; give Worker secret `GITHUB_ALERT_TOKEN` Actions read and write | #962 last comment, `docs/decisions/daily-video-flow.md:165-177`, 6 failed runs |
| W27 Cloudflare account | Move the zone, make the final D1 copy, then merge #1090 | PR #1090 body |
| W41 web release | Merge #1192 (0.1.23) | AGENTS.md: a human merges it |
| W43 issues | Decide the 20 `needs-owner` issues | `gh issue list --label needs-owner` |
| I12 App Store | Enrollment, DSA status, listing fields, real-device walk | `apps/ios/AppStore/checklist.md` sections 4 to 7 |
| I06 sign-in | Say whether v2 gets Clerk with Sign in with Apple | `feat/ios-clerk` |
| X01 other repos | Name the repositories. One agent per repo then copies `apps/ios/scripts/ci-signing.mjs` and the six `ASC_*` and `IOS_DIST_*` secrets | not checked |

## Automation

What exists: herdr-desk runs `desk:github-issues`, `local:bugsink` (every 3 h), `local:monitor` (watch, 30 min) and `local:issue-loop` (every 2 h) from `.herdr-desk.json`. GitHub runs `issue-intake.yml` every 2 h, `youtube-token.yml` and `live-budget.yml` daily. A push to master deploys. Each proposal below extends one of those. None is applied: this file is the only thing written.

| The owner keeps typing | Why it still needs typing | Change |
|---|---|---|
| "cp", "commit everything", "deploy" | A session can end with commits that are not pushed (true right now: 1 ahead) or with a dirty tree | **Stop hook.** New `scripts/session-end-check.sh`: exit 2 with a one-line reason when master is ahead of origin, the tree has tracked changes, or the latest `Deploy Web Worker` run for origin/master is red. Exit 2 on a `Stop` hook hands the reason back to the agent, which then runs `pnpm ship`. Wire it in a tracked `.claude/settings.json`: `{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"bash scripts/session-end-check.sh"}]}]}}` |
| "redeploy", "is it live", "verify" | `monitor` checks health and `verify-aidr doctor`, not whether production runs master's commit | **Extend `issue-loop.mjs monitor`** with a `[live-smoke deploy-lag]` check: origin/master is more than 45 minutes old and no green `Deploy Web Worker` run has its sha. Same dedupe and auto-close as the two checks it has. Add the test beside the others in `issue-loop.test.mjs` |
| "merge all", "resume everything", "resume dead subagents", "latest build" | Nothing watches lane branches. Three iOS lanes sit unmerged and the owner has to ask | **New watch job `local:lanes`.** Add an `issue-loop.mjs lanes` subcommand that prints one NDJSON event per `feat/*` or `fix/*` branch that is ahead of master: `{branch, ahead, ci: green|red|running|none, lastCommitAgeMin}`. Add to `.herdr-desk.json`: `{"id":"local:lanes","label":"Lanes","agentName":"lanes-desk","playbook":".agents/skills/aidr-issue-loop/lanes.md","agent":{"ladder":["claude"],"permission":"yolo"},"maxChildren":2,"schedule":[],"watch":{"command":["node",".agents/skills/aidr-issue-loop/scripts/issue-loop.mjs","lanes"],"intervalSec":900,"timeoutSec":120,"maxPending":6}}`. `lanes.md`: green and idle for 30 minutes means `pnpm ship <branch>` through `ship-root` and the same wait, smoke and revert steps as the issue loop (steps 6 and 7 of `playbook.md`); red means one fix child on that branch; two lanes that touch one file merge one at a time |
| "release", "release new app", "run the release film" | The iOS release PR rule is in AGENTS.md but nothing applies it. Web release pages stopped at v0.1.18 because nobody asked | **New job `local:release`**, `"schedule":"30 2 * * *"`, playbook `.agents/skills/aidr-release/desk.md`. Steps: (1) iOS: when master has a `feat(ios)` or `fix(ios)` commit since the last `ios-v*` tag and `ios` is green on master, merge the open `chore(ios): release` PR (AGENTS.md allows exactly this) and dispatch `ios.yml -f release_tag=...`. (2) Web: for each `web-v*` tag with no `src/content/releases/vX.ts`, run lane C's steps. (3) Never merge the web, extension or email PR; send one notice that names the PR waiting for the owner. (4) Extension: compare the store version (the curl in lane D) with `manifest.json` and, when behind, notify that `aidr-cws-release` needs the owner's Chrome |
| "fix all tickets", "address all issues", "CI all green" | The loops already fix what is safe. What is left is 20 `needs-owner` issues that only pile up | **Weekly owner digest.** Add `{"id":"local:owner-queue","label":"Owner queue","playbook":".agents/skills/aidr-issue-loop/owner-queue.md","schedule":"0 1 * * 1","maxChildren":1}`. The playbook lists each `needs-owner` issue with the one decision it needs and the cost of waiting, sorted by age, and sends it with `issue-loop.mjs notify`. An issue the owner answers in a comment loses `needs-owner` and re-enters triage |
| "review", "fix according to the review" | Review runs only when asked | **Step 0 in `.agents/skills/aidr-issue-loop/playbook.md`**, once a day (state file in the job's run folder): run `/code-review` over `git diff $(git rev-list -1 --before='24 hours ago' origin/master)..origin/master`, file each real finding as `[review <sha7> <file>]` through the intake dedupe, and let triage label it `auto-fix` or `needs-owner` |
| "pull feedback" | Already automatic: intake files TestFlight crashes, tester feedback and failed uploads every 2 h (`issue-intake.yml:10,45-47`) | No change. Feedback issues that ask for a design change are `needs-owner` and reach the owner through the weekly digest above |
| "clean worktrees" | The loop removes only its own. The repo has about 280 local branches not merged into master, 29 merged ones and 8 worktrees | **`issue-loop.mjs sweep`**, called from playbook step 7: `git worktree prune`; remove a worktree whose tree is clean and whose branch is merged; delete a local branch when `git cherry master <branch>` shows no `+` line. It never deletes a branch with a commit master lacks. The first run prints the list of those for the owner. Deleting them is the owner's call |
| `/pstack:poteto-mode` 27 times, `/ios-design`, `/pstack:unslop` | The working style is typed per prompt | **Routing lines in `AGENTS.md` "Rules that bite"**: "Work in poteto-mode style without being asked. Load `ios-design` before any SwiftUI screen change. Run `aidr-unslop` on any copy a reader sees." A skill marked `disable-model-invocation` cannot be loaded by a hook, so the rule goes where every agent already reads |
| "use lanes", "directly on main, no PRs", "save tokens" | Already the rule (AGENTS.md ship rule, `pstack-models.md`) | No change |
| The same /data chart change six times in two days | The change was made, then lost or half done, and no test held it | Lane A adds the tests: stacked series, real window in the label. General rule for agents: a visual ask the owner repeats gets a test that names the chart type |
| "daily video must post" | The watchdog and the token check exist and report correctly. The blocker is three owner steps | Put #962's three steps first in the weekly owner digest until `daily-reel.yml` is green two days in a row |
| "search all my prompts, what is not done" | This file was built by hand from two exports in a scratch folder | Commit the extractor as `scripts/prompt-ledger/extract.mjs` (reads `~/.claude/projects/-home-duyet-project-aidr/*.jsonl` and the opencode store, drops tool-written prompts, writes JSON outside the repo). Add a monthly job `local:prompt-ledger` (`"schedule":"0 3 1 * *"`) whose playbook re-checks every row that is not DONE and updates this table. Prompts are private: the job writes statuses and evidence, never prompt text beyond the short ask already here |

Order to apply: the Stop hook and the deploy-lag check first (they close "cp" and "deploy", the two most repeated asks), then `local:lanes`, then `local:release`, then the rest. Each is one small branch. `local:lanes` and `local:release` merge and release without a person, which the owner's "autonomous review and merge" rule already allows, but they should run with `DRY_RUN=1` for one day first.

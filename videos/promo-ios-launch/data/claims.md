# Claims and where each comes from

| On screen or spoken | Source |
|---|---|
| "One edition a day. Already ranked." / "Mỗi ngày một bản tin, đã xếp hạng sẵn." / cover "Today's AI news, already ranked." | `apps/ios/AppStore/metadata.en.md` promotional text: "One ranked edition of AI news each day"; `metadata.vi.md`: "Mỗi ngày một bản tin AI đã xếp hạng" |
| "You're caught up." / "hết tin hôm nay" | The app's own end screen, "You're all caught up" / "Hết rồi!" (`assets/shots/*-09-caughtup.webp`) |
| "Read it in minutes." / "Đọc vài phút" | The Feed cover in the app reads "8 stories · 2 min read" (iOS UI-test screenshot `brief-cover-en.png`, 2026-12-04). The film gives no number |
| "In English and Vietnamese." | Metadata promotional text |
| "AI;DR for iPhone", `aidr.today/ios` | Marketing URL in the metadata; the page answers 200 and links to TestFlight (checked 2026-12-04) |
| "Now in TestFlight beta" / "Đang thử nghiệm trên TestFlight" | The app is in TestFlight and not on the App Store |
| Headlines, figures and pictures inside the phone | The App Store fixture stories (sample content shipped in the app's screenshot fixtures). They are not real news and the film makes no claim about them |

## Later cuts (tour, news, hook)

| On screen or spoken | Source |
|---|---|
| Every headline, figure and picture inside a phone | Simulator screenshots of the app on the live edition of 2026-12-05 (iOS UI tests, run 47468683483). `data/edition-2026-12-05.json` is `GET https://aidr.today/api/public` from later the same day; the edition refreshes every 30 minutes, so its order differs from the 02:37 UTC captures |
| "AI made news seventy times today." / "Hôm nay có bảy mươi tin AI." / the count to 70 / cover "70 AI headlines." / tour cover "Every AI story of the day, ranked." (the store caption for the Today screen, `apps/ios/AppStore/screenshots.md`) | The Today header in the capture: "Saturday, Dec 5, 2026 · 70 stories" (`today-top-en`), "70 tin" (`today-top-vi`). The number is the day's count when the capture was taken |
| "You only need the top eight." / "8" / "Two minutes, and you're caught up." / hook "Here's today's top eight." / "Read all eight in two minutes. Done." / cover "Today's top 8 in 2 minutes." | The Feed cover in the capture: "8 stories · 2 min read" (`brief-cover-en`), "8 tin · 2 phút đọc" (`brief-cover-vi`); the end screen "You're all caught up" / "Hết rồi!" |
| "Each one ranked, with its source." | Today rows are numbered 01, 02, 03; the story page shows "aidr.today ↗ · 3 sources" / "3 nguồn", and each "Read next" row names its publisher (`story-summary-*`) |
| "Swipe through the day's AI news." / "Lướt hết tin AI hôm nay." | Feed cover: "Swipe up to read" / "Vuốt lên để đọc" |
| "Top stories first. Search any topic." / "Tin chính lên đầu. Tìm theo chủ đề." | Today's numbered rows (the list is the same for every reader; nothing is personalised); the topic chips (`today-chip-*`: Regulation 14) and search (`today-search-*`: 336 results for "ai") |
| "Share any story as a picture." | Story menu "Share as image" and its sheet (`story-share-composer-*`); the card is the app's exported PNG |
| "Go back a week, or any day." | Weeks tab and Calendar tab (`archive-weeks-*`, `archive-calendar-*`) |
| "Arrives at the time you pick." / "Tin đến đúng giờ bạn chọn." | Settings text in the capture: "The daily edition arrives at the time you pick" (`settings-storage-en`), "Giờ nhận 07:00" (`settings-notify-vi`). Notifications are local and can arrive late; the film makes no "instant" promise |
| "Reads offline." / "Mất mạng vẫn đọc được." | `today-offline`: "Offline · saved 5:04 AM"; Settings: "Bản tin và bài viết lưu trên iPhone để đọc khi không có mạng" |
| "English · Tiếng Việt" | Settings language control (`settings-language-first-en`, `settings-language-switched-vi`) |
| "Sign-in is optional." / "Không bắt buộc đăng nhập." | Settings: "Optional. Everything in the app works without an account." / "Không bắt buộc. Mọi tính năng vẫn dùng được khi chưa đăng nhập." |
| "Try the beta." / "Beta's open." / "Try it at aidr.today/ios" / "Now in TestFlight beta" | The app is in TestFlight and in App Review, not on the App Store; https://aidr.today/ios links to the beta |

Not in the film: the App Store, a price word, sign-in, user counts, quotes, ratings.

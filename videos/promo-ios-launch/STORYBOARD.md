# Storyboard

A 27 s TV spot. One idea: AI news never stops, you can. No feature list and no UI callouts; the real app screens inside a 3D iPhone are the hero. Times in seconds at 30 fps on a 120 BPM grid (beat 0.5 s, bar 2 s). Every cut sits on a beat (`S` in `scripts/build.mjs`). Word cues come from `assets/voice/<lang>/*.words.json`.

| Time | Ground | Shot | Voice | Motion and sound |
|---|---|---|---|---|
| 0 to 2 | Ink | The iPhone is on frame 0 with the Today list rushing up its screen, faster and faster; columns of the same list rush past behind it. The line sets in EB Garamond word by word; "AI" is on frame 0 | "AI news never stops." | Music low-passed. Riser peaks on 2.0 |
| 2 to 4 | Yellow | Match cut: the same phone in the same place; the list has stopped on today's ranked stories; glare crosses the glass | "You can." (italic; "You" is set on the cut, "can." rises on its word) | Thud on the cut, music opens. Parking ease, 3.5% push, slow rig turn |
| 4 to 8 | Paper | Phone left, type right. The screen pages up on the line's own words: calendar on "a day", Today list on "Already", then the story at 7.0 | "One edition a day. Already ranked." | Thud on the cut, a swipe sound under each page. Marker sweep behind "ranked." |
| 8 to 9 | Ink | Close, tilted pass across the story the phone just opened; the last lines fade into the ground | (music) | Thud and whoosh |
| 9 to 10 | Ink | Match cut on the beat to the share card, scaled so its headline has the story headline's left edge and width | (music) | Thud |
| 10 to 11 | Ink | The wall: the app's screens on a tilted plane, dimmed, the Feed lit and raised in the middle; in place on the first frame, drifting | (music) | Thud and a light swish |
| 11 to 13.5 | Yellow | Type left, phone right. The Feed pages to "You're all caught up" on "You're" | "Read it in minutes. You're caught up." | Thud on the cut, swipe under the page. Marker behind "caught up." |
| 13.5 to 15 | Yellow | Punch in on the check and "You're all caught up"; the type stays | (line ends) | Thud on 13.5, glare |
| 15 to 17 | Ink | Two phones rise either side of a yellow semicolon: one language each, Today list | "In English and Vietnamese." | Thud and whoosh, 0.1 s stagger |
| 17 to 19 | Ink | Both screens page to the same story in each language | (music) | Swipe as the pages move, 0.2 s after 17.0 |
| 19 to 21 | Paper | One phone turns to face the lens while its screen cuts through seven screens on the eighth notes, from the Today list to "caught up", which holds for the last beat; a yellow disc grows behind it into the end card | (music, thinned) | Thud on the cut, a 60 ms tap on each screen, riser peaks on 21.0 |
| 21 to 27 | Yellow | End card: logo, `aidr.today/ios` on the first frame, "AI;DR for iPhone", "Now in TestFlight beta", the phone at an angle with the Today list. A yellow-on-ink copy of `/ios` wipes in on "slash" | "AIDR for iPhone. AIDR dot today slash iOS." | Hard cut on the drop: a sub hit that starts on the cut and is gone in 0.5 s, and a sting. Tap on "slash". Music fades over the last 1.2 s |

Vietnamese cut: same beats. Lines: "Tin AI không ngừng nghỉ. Bạn thì được nghỉ." / "Mỗi ngày một bản tin, đã xếp hạng sẵn." (calendar on "Mỗi", Today list on "đã") / "Đọc vài phút là hết tin hôm nay." (caught up on "hết") / "Bằng tiếng Việt và tiếng Anh." / "AI;DR cho iPhone. aidr.today/ios".

Covers (`cover/index.html` per cut): yellow field, the hook in EB Garamond ("Today's AI news, already ranked." / "Tin AI hôm nay, đã xếp hạng sẵn."), one phone in 3D with the ranked Today list, an ink pill with the logo, "TestFlight beta" and the link.

## Later cuts (`scripts/cuts.mjs`)

Every phone screen is a real capture of the app on the 5 December 2026 edition (`assets/live/`). Cuts sit on beats; word cues come from `assets/voice/<cut>/<lang>/*.words.json`. A change inside one screen (a tab, a filter, a sheet) is a swap on one frame. When the Feed pages or a story is pushed, the two captures slide inside a window and the status bar and tab bar stay put.

### tour, 27 s (Vietnamese 27.5 s), 120 BPM

| Time | Ground | Shot | Voice or caption | Motion and sound |
|---|---|---|---|---|
| 0 to 3 | Yellow | Phone on frame 0 with the Feed cover; it pages to story 01 at 1, then 02 at 2 | "Swipe through the day's AI news." | A page flick under each swipe |
| 3 to 8 | Paper | Today list; rows 01 to 03 lift off the glass. Search arrives with a punch-in as the voice says "Search"; at 6.5 the Regulation chip filters the list | "Top stories first." / "Search any topic." | Hit on the cut, pop on the lift, a blip on each swap |
| 8 to 11.5 | Ink | A story; at 9 the Share as image sheet; at 9.5 the blue background; at 10 the exported card leaves the sheet and takes the phone's place as the phone leaves the frame | "Share any story as a picture." | Slam, page, blip, the shutter click on the card |
| 11.5 to 15.5 | Yellow | Weeks; the Calendar tab on "or"; at 14 a day's edition, then a punch-in on it | "Go back a week, or any day." | Hit, a page flick on each swap, pop on the punch-in |
| 15.5 to 17.5 | Paper | Settings, punched in on the daily edition's time; the phone comes up from below | Caption: "Arrives at the time you pick." | Chime on the cut |
| 17.5 to 19 | Ink | English: Today with "Offline · saved 5:04 AM", and that line lifts off the screen. Vietnamese: Settings, "Nội dung đã lưu". The phone comes from the left | Caption: "Reads offline." | Hit, pop on the lift |
| 19 to 20.5 | Yellow | Settings language control: System, then at 19.5 Tiếng Việt and the whole sheet turns Vietnamese. The phone comes from the right | Caption: "English", then "Tiếng Việt" on the switch | Slam, blip on the switch |
| 20.5 to 22 | Paper | Settings, the Sign in row and "Optional. Everything in the app works without an account." The phone comes down from above | Caption: "Sign-in is optional." | Hit |
| 22 to 27 | Yellow | End card: `aidr.today/ios` on the first frame, then the logo, the phone with the Feed cover, "AI;DR for iPhone", "Now in TestFlight beta" | "Try the beta. AIDR dot today slash iOS." | Swell peaking on the cut, sub drop, sting, blip on "slash" |

Vietnamese lines: "Lướt hết tin AI hôm nay." / "Tin chính lên đầu." / "Tìm theo chủ đề." / "Biến tin thành ảnh để chia sẻ." / "Xem lại từng tuần, từng ngày." / "Dùng thử bản beta. aidr.today/ios". Captions: "Tin đến đúng giờ bạn chọn." / "Mất mạng vẫn đọc được." / "English", then "Tiếng Việt" / "Không bắt buộc đăng nhập." The Vietnamese Feed has one swipe (cover to story 01).

### news, 17 s (Vietnamese 18.5 s), 120 BPM

| Time | Ground | Shot | Voice | Motion and sound |
|---|---|---|---|---|
| 0 to 2.5 | Ink | Columns of the Today list's rows rush up the frame, moving on frame 0 and faster into the cut; a yellow count runs from 31 and reaches 70 as the voice says it | "AI made news seventy times today." | A rush that builds and ends on the cut, a tap as the count lands |
| 2.5 to 5.5 | Yellow | Match cut: "8" where the count was; the phone slams in with the Feed cover ("8 stories · 2 min read"); its four top stories lift off the glass four frames apart | "You only need the top eight." | Slam, two pops |
| 5.5 to 9 | Paper | Today list in the phone; rows 01, 02, 03 leave their places in the list as cards, half a beat apart; "source." gets the marker. At 7.5 cards 02 and 03 go and story 01 opens in the phone beside its card (9:16: all three go); from 8 the phone moves in on the row with "3 sources" | "Each one ranked, with its source." | Hit, page flicks, a swipe on the open, a pop on the move |
| 9 to 12 | Yellow | The Feed pages from its cover to a story at 9.5, then to "You're all caught up" on "caught"; punch in on the check at 11 | "Two minutes, and you're caught up." | Slam, two page flicks, chime |
| 12 to 17 | Ink | End card in yellow on ink | "Beta's open. AIDR dot today slash iOS." | Swell, drop, sting, blip |

Vietnamese lines: "Hôm nay có bảy mươi tin AI." / "Bạn chỉ cần tám tin đầu." / "Tin nào cũng xếp hạng, có dẫn nguồn." / "Hai phút là đọc xong." / "Bản beta đã mở. aidr.today/ios".

### hook, 12.4 s (Vietnamese 13.2 s), 150 BPM (beat 0.4 s)

| Time | Ground | Shot | Voice | Motion and sound |
|---|---|---|---|---|
| 0 to 2.4 | Paper | The list's rows rush past full frame, faster and faster; the question builds in two rows of yellow blocks, each block on its spoken word, "Still" on frame 0, and stays whole | "Still scrolling for AI news?" | A rush that builds and ends on the cut, a tap per block |
| 2.4 to 5.2 | Yellow | Hard cut; the music drops out for a quarter of a second. "Stop." is on the first frame; the phone slams in with the Feed cover; the four top stories lift off the glass one a beat and stay up | "Stop." / "Here's today's top eight." | Slam, four pops on the beats |
| 5.2 to 6.4 | Paper | Close pass on the Feed cover: "8 stories · 2 min read" and the rows under it; "eight" gets the marker | "Read all eight" | Hit |
| 6.4 to 7.6 | Ink | Close pass on a Feed story (Vietnamese: the story page); "in" is spoken on the cut | "in two minutes." | Slam |
| 7.6 to 8.8 | Yellow | Close pass on "You're all caught up" | "Done." | Hit |
| 8.8 to 12.4 | Paper | End card with the "caught up" screen; `/ios` gets its yellow block on "slash" | "Try it at AIDR dot today slash iOS." | Drop, sting, blip |

Vietnamese lines: "Còn lướt tìm tin AI à?" / "Dừng lại." / "Đây là tám tin đầu." / "Đọc hết tám tin trong hai phút." / "Xong." / "Dùng thử tại aidr.today/ios".

Covers: tour on yellow ("Every AI story of the day, ranked."), news on ink ("70 AI headlines. You need 8."), hook on paper ("Today's top 8 in 2 minutes."), each with one phone, the logo pill, "TestFlight beta" and the link.

Grain over everything: an SVG noise tile stepped to a new offset every second frame.

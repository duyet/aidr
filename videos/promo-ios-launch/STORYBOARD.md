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

Grain over everything: an SVG noise tile stepped to a new offset every second frame.

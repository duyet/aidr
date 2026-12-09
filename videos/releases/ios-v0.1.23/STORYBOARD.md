# Storyboard: iPhone 0.1.23 release film

The film runs 11 s at 30 fps over a 120 BPM bed. Text sits on the paper side, and a colour field sits behind the phone: the right part of the frame in 16:9, the lower part in 9:16. Every cut is hard and lands on the half-beat grid. The line and the phone are on screen from the first frame of each cut. Camera points are [x, y, zoom] on the 1206x2622 shot (`film.json`).

| # | Time | Picture | On screen | Voice | Sound |
|---|---|---|---|---|---|
| 1 | 0 to 2.5 | Yellow field. The peek shot opens close (1.2x) on the preview card. At 1.37 s, as "open" is spoken, the camera pulls out to the whole screen and shows the menu under the card. | Peek first. (marker on "Peek" at 0.9 s) | See the story before you open it. | thump on frame 0, tick on the marker, swish on the pull-out (1.5 s) |
| 2 | 2.5 to 5.25 | Ink field. The story page settles up from below, opened close (1.2x, left-aligned) on the picture's inline credit and the headline. At 2.7 s it pulls out to 1.04x on the lower page: headline, summary and hashtag chips. | Go deeper. (marker at 3.07 s) | Then go as deep as you like. | thump on the cut, swish on the pull-out, tick |
| 3 | 5.25 to 7.75 | Yellow field. The #regulation tag screen opens close (1.25x, left-aligned) on its title. As "Find" is spoken (6.1 s), it pulls out to the whole list. | Pull one thread. (marker at 5.8 s) | Pull one thread. Find every story. | thump, tick, swish on the pull-out (6.13 s) |
| 4 | 7.75 to 11 | Paper. The logo tile lands, then "AI;DR for iPhone", aidr.today with its marker, then "What's new, Dec 9, 2026". | AI;DR for iPhone / aidr.today | Get the app at AI DR dot today. | thump and struck chord as the tile lands, tick on the marker (8.83 s) |

Captions show the spoken words in ink on the paper side, never over the app: bottom left in 16:9 (y 880), and between the line and the phone in 9:16 (y 500, inside the safe zone). The close has no burned-in caption because the address is on screen. Its words stay in `captions-en.srt`.

Cover: the peek shot, still close on the card, with "Peek before you open" at 1.37 s and the captions hidden.

Holds: each scene root pushes 3% linear over its section. Arrivals use the parking ease, which covers 15% of the remaining distance per frame.

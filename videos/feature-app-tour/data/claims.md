# Claims on screen and in the voice

| Claim                         | Source                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| "128 AI stories today"        | Today screen of the recording at 0 s: "128 stories · 15 in the brief · updated 1m ago"                                   |
| "gives you fifteen"           | Same line: "15 in the brief"                                                                                             |
| "It reads them all"           | The ingest ranks every story of the day into the brief (`apps/web/ALGORITHM.md`); the 128 to 15 count is on screen       |
| Hook headlines                | `data/public.json`, https://aidr.today/api/public for 2026-12-18; English titles only, the wrongful-death title left out |
| "Tap a story ... next one"    | The recording shows "Pull for next story" and "Release to open" at 9.0 s and 12.6 s                                      |
| "Or swipe through the Feed"   | The Feed tab shows "Swipe up to read"; the cards count 01 / 08                                                           |
| "Like a story with the heart" | The heart turns red at 17.9 s; the app labels it "Liked" (`StoryLikeButton.swift`)                                       |
| `aidr.today/ios`              | The owner's post                                                                                                         |

Not claimed: price, "free", availability outside the App Store page.

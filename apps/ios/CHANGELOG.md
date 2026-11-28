# Changelog

## 0.1.0 (build 1)

- First build. The Today tab shows the AI;DR edition: category chips with counts,
  the day block, and the 8 numbered digest rows with thumbnails. Names are blue
  and figures amber, the same as on aidr.today.
- Opens instantly from the last edition saved on the phone, then refreshes.
  Pull down to refresh. With no network it keeps the saved edition and says
  it is offline.
- Vietnamese when the phone is set to Vietnamese, English otherwise.
- Weeks, Calendar and AI;DR tabs are placeholders.
- App icon: the site's AI;DR wordmark on a warm yellow gradient with a soft
  shadow. The dark version puts the website header's yellow AI;DR pill on
  warm black; the tinted version is a grayscale cut of the same pill.
- Text uses the iOS system font (SF Pro) for sharper display and native
  Dynamic Type. The font setting offers SF Pro, New York (serif) and SF Pro
  Rounded; the bundled Inter and Newsreader files are gone.
- The AI;DR tab sits next to Today.
- Calendar loads a month in one request (/api/calendar) instead of one per day.
- Changing a preference (look, text size, font, accent) keeps your place: the
  open story, the scroll position and the Settings sheet stay where they are.
- Launch screen: the AI;DR logo tile on the page color instead of a blank
  screen.
- CI uploads master builds to TestFlight once the App Store Connect secrets are set.
- Story page redesigned like a magazine page: the picture shows whole over a blurred copy of itself (a link card keeps its text), pulls down into a stretchy header, then a big tight headline, the AI;DR summary in a readable column, sources as cards and tags. One calm glass bar replaces the tab bar: Read the source, and a Share menu (link, copy AI;DR, image).
- Thumbnails everywhere share one look: rounded, hairline border, soft shadow, shown whole over a blurred copy, and a topic-colored gradient with the topic glyph while loading or when the picture is blank. Row thumbnails load through the site's /api/thumb (small, cached, and the publisher never sees the reader); bigger pictures are decoded and cached off the main thread.
- Today rows sit on a surface tinted from their topic (a soft glow in dark). Every row opens the full story, zooming out of its thumbnail; a digest bullet with no story opens its day page. Filters, digest views and Show more spring into place, with light haptics.
- Style presets at the top of Settings, each with a live preview: iOS, Newspaper, E-ink (no color, no motion, gray pictures) and Night (warm text, dimmed pictures). Change one choice after a preset and it reads Custom. E-ink and Night are also looks in Appearance.
- "Updated 1m ago" on Today counts from the last fetch on this phone. The switch track in Settings is dark enough to read. "Send a test now" is for debug builds only.
- The AI;DR tab keeps going after today: yesterday's edition, then the day before,
  each opened by a day page ("Thứ Sáu, 27/11 · 54 tin"). The next day loads while
  you read, and days you have seen open offline.
- The day video is a full-screen vertical page: it plays muted when you reach it,
  a tap turns sound on, and it stops when you leave. Where the video cannot play,
  the poster stays with "Watch on YouTube".
- The end of the brief says "Read 3 of the last 7 days" with a quiet row of dots,
  not a streak. Page changes tick softly. The Aa button reads on any image.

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

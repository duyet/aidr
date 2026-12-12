# Topic picker

Readers choose topics (or a role preset) in the browser. After the top 3 stories, stories about their topics move up; "Only my topics" hides the rest. The AI;DR digest is the same for everyone. Choices live in `localStorage`, never on the server.

## Sub-features

- `topics-prompt`: a first visit with no topics and no dismissal shows "Bạn quan tâm chủ đề nào?" / "What do you follow?" fixed over `/`, never in server HTML.
- `topics-picker`: role buttons, a multi-select topic group and the "Only my topics" switch, in the prompt and in Customize.
- `topics-empty`: when "Only my topics" empties the feed, a note offers the way out.

## How to get to it (user POV)

- First visit to `/` (bottom-right card on desktop, bottom sheet on a phone).
- Customize (Aa button), Topics section.

## Driving it with verify-aidr

Preconditions:

- `verify-aidr doctor` reports `ok: true`; a Chrome binary (`CHROME_BIN`, or the Playwright headless shell found automatically).

- **Prompt.** Run `.agents/skills/verify-aidr/bin/verify-aidr drive topics`. Server HTML must not hold the prompt; the hydrated DOM dump must. Evidence: `topics-home-dom.html`, `topics-home-mobile.png`.
- **Look.** Read `topics-home-mobile.png` for the card over the feed.
- **Chips and switch.** Clicking needs a browser session with input, which this lever does not have. Say "chips not driven" rather than reporting them verified; the unit coverage is `apps/web/src/lib/interests.ts` tests.

## Gotchas

- Each drive uses a fresh Chrome profile, so the prompt always shows; a real reader who dismissed it never sees it again.
- Do not score or rank-check the order from HTML: topics change nothing server-side.
- Before the first topic is chosen the feed order is identical to a signed-out reader's.

# AI;DR design system

The single source of truth for how aidr.today looks. It is a warm reader:
warm paper and ink neutrals, Inter, spacing instead of divider lines, soft
round buttons, and one yellow signal. It has a light theme and a dark theme,
three layouts (compact, comfortable, newspaper), works on phones, and looks
the same on every page. The approved redesign and its prototype are
`plans/redesign-v2.md` and `plans/redesign-v2/reference.html`.

Token values live in `packages/ui/tokens.css`. The Chrome extension gets a
byte copy, and `apps/web/src/styles.css` keeps matching blocks; the
`tokens.test.mjs` test fails if they drift. Change a color in all three by
editing `tokens.css`, running `pnpm --filter @aidr/ui sync-tokens`, and
copying the block into `styles.css`.

## Themes

- The site is light until the reader picks a mode (next-themes with
  `DEFAULT_THEME` from `@aidr/libs/reader-view`, system mode enabled, class
  `.dark` on `<html>`). The iPhone app follows the system by default.
- A reader's own choice in Customize (Mode, Background) overrides it and is
  kept in `localStorage`.
- Reader backgrounds: paper (`default`), `gray` and `black` are offered;
  `cream` still loads for readers who saved it. `cream` and `gray` are light
  pages, `black` is the dark theme on `#000` with a `#0b0b0b` panel and a
  `#151515` sunk surface. `styles.css` pins the light text steps on `cream`
  and `gray` so they keep 4.5:1.

## Color tokens

| Role                        | Token                    | Dark        | Light       |
| --------------------------- | ------------------------ | ----------- | ----------- |
| Canvas (page)               | `--background`           | `#1f1e1d`   | `#ffffff`   |
| Panel (cards, popovers)     | `--card`, `--popover`    | `#262624`   | `#ffffff`   |
| Sunk (soft fills, hover)    | `--muted`, `--secondary` | `#30302e`   | `#f5f5f3`   |
| Fg (titles, labels)         | `--foreground`           | `#f5f4ee`   | `#1f1e1d`   |
| Body (long text)            | `--body`                 | `#d6d4cc`   | `#3d3d3a`   |
| Mute (meta, captions)       | `--muted-foreground`     | `#a19f96`   | `#64635d`   |
| Quiet (one step under mute) | `--quiet-foreground`     | `#9c9a92`   | `#66655f`   |
| Line (the few lines left)   | `--border`               | `#ffffff1a` | `#1f1e1d1a` |
| Line 2 (inputs)             | `--input`                | `#ffffff33` | `#1f1e1d33` |
| Signal (logo mark, dot)     | `--signal`, `--brand`    | `#f5c518`   | `#f5c518`   |
| Ink on signal               | `--signal-ink`           | `#0a0a0a`   | `#0a0a0a`   |
| CTA (primary button)        | `--primary`              | `#f5f4ee`   | `#1f1e1d`   |
| Ink on CTA                  | `--primary-foreground`   | `#1f1e1d`   | `#ffffff`   |
| Accent text (links)         | `--accent`               | `#f5c518`   | `#8f4300`   |
| Focus ring                  | `--ring`                 | `#f5c518`   | `#b45309`   |
| Keyword: numbers            | `--kw-num`               | `#f5c518`   | `#8f4300`   |
| Keyword: entities           | `--kw-entity`            | `#a0c3ec`   | `#1d4ed8`   |

Rules:

- Yellow is the brand mark and the default accent. Never use `#f5c518` for
  text on a light surface (1.6:1). Use `--accent` or `--kw-num` there.
- The spec's light mute is `#6b6a64`. It moved to `#64635d`, and quiet to
  `#66655f`, because the gray reader background reuses the light text steps
  (`contrast-tokens.test.ts`): `#6b6a64` is 4.25:1 on `#e4e4df`, and the green
  topic count mixed from quiet has to clear 4.5:1 there too. Dark quiet is
  `#9c9a92` for the same reason on the `#30302e` sunk surface.
- Lines are translucent so they stay visible on every reader background.
- Tailwind names: `bg-background`, `bg-card`, `bg-muted`, `text-foreground`,
  `text-body`, `text-muted-foreground`, `border-border`, `border-input`,
  `bg-signal`, `text-signal-ink`, `text-kw-num`, `text-kw-entity`.

### Contrast (WCAG, text needs 4.5:1)

| Text                             | Canvas | Panel | Sunk | Other       |
| -------------------------------- | ------ | ----- | ---- | ----------- |
| Dark mute `#a19f96`              | 6.27   | 5.71  | 4.98 | black 7.92  |
| Dark quiet `#9c9a92`             | 5.91   | 5.38  | 4.69 | black 7.45  |
| Dark kw-num / accent `#f5c518`   | 10.21  | 9.30  | 8.11 | black 12.88 |
| Dark kw-entity `#a0c3ec`         | 9.12   | 8.31  | 7.25 |             |
| Light mute `#64635d`             | 6.03   | 6.03  | 5.52 | gray 4.72   |
| Light quiet `#66655f`            | 5.85   | 5.85  | 5.36 | gray 4.58   |
| Light kw-num / accent `#8f4300`  | 7.07   | 7.07  | 6.48 | gray 5.54   |
| Light kw-entity `#1d4ed8`        | 6.70   | 6.70  | 6.14 | gray 5.25   |
| Light ring `#b45309` (needs 3:1) | 5.02   | 5.02  | 4.60 | gray 3.94   |

The accent choices (below) are checked the same way in
`contrast-tokens.test.ts`.

## Accent

A reader picks the accent in Customize: yellow (default), blue, green, rose or
violet. It recolors the logo mark (`--signal`, `--signal-ink`), links
(`--accent`, `--editorial-accent`) and the focus ring (`--ring`) only.
`.app-shell[data-accent]` sets them; `.dark .app-shell[data-accent]` sets the
dark values. Every light value is at least 4.5:1 on canvas, panel, sunk, cream
and gray, and every dark value on canvas, panel, sunk and black.

| Accent | Light text and ring  | Dark text and ring | Mark      | Ink on mark |
| ------ | -------------------- | ------------------ | --------- | ----------- |
| yellow | `#8f4300`, `#b45309` | `#f5c518`          | `#f5c518` | `#0a0a0a`   |
| blue   | `#1d4ed8`            | `#8db4ff`          | `#4c8dff` | `#ffffff`   |
| green  | `#0e7044`            | `#5bd39a`          | `#2bb673` | `#04140c`   |
| rose   | `#b0264a`            | `#ff8da8`          | `#f0527a` | `#ffffff`   |
| violet | `#6a3fd0`            | `#bba2ff`          | `#8b5cf6` | `#ffffff`   |

Green is one step darker than the prototype's `#117a4a`, which is 4.21:1 on
the gray background.

## Topic color

Each story category keeps its existing color pair (`src/lib/topic-color.ts`,
checked by `category-contrast.test.ts`). `topicStyle()` in `src/lib/topic.ts`
sets the pair as `--tc-light`/`--tc-dark` on an element, and two classes paint
with it:

- `.topic-dot`: the dot on each row and tag. Decorative; the label beside
  it is the text. Home category chips use a topic glyph (`CategoryIcon`)
  tinted with the same `--tc-light` / `--tc-dark` variables instead of a dot.
- `.topic-ink`: a key name as plain colored text, no underline and no
  background. Text mixes the hue 70% with the foreground, so light mode gets
  the darker ink and keeps 4.5:1.

The highlight pref (`data-highlight`) changes both: `topic` (default) uses
the topic color, `one` uses the accent, `none` paints the ink in the
foreground and the dot in mute. Unselected category-chip glyphs follow the
same `one` and `none` colors; a selected chip keeps its topic tint. `topicLabel()` gives the localized category
name (Vietnamese in VI mode: Chính sách, Sản phẩm, Model, Ngành, Nghiên cứu,
Chip, Gọi vốn, Tác nhân, Dữ liệu, and the extension's names for the rest).

## Type

One family: **Inter** (variable, `wght` 100 to 900, `opsz` pinned to 14),
self-hosted through `scripts/subset-fonts.ts` as one file with latin, the
whole Vietnamese alphabet and Latin Extended-A. `font-display: optional` with
a metric-matched "Inter Fallback" (Arial at 107%). See `src/fonts.css`.

- `--content-font-sans`, `--editorial-font-sans`: Inter. Body and UI, weights
  400 to 700.
- `--editorial-font-heading`: Inter. Page titles (`PAGE_TITLE`) and the lead
  story are weight 700, -0.03em, line height 1.1 to 1.15 (owner decision,
  2026-12-23); 1.1 is the tightest that keeps stacked Vietnamese marks apart.
  Smaller headings use 600. `font-heading` and `font-serif` (an older name kept for
  the same role) both resolve to it. The headline font pref (`data-head-font`)
  and the newspaper layout point it at the serif.
- `--reader-font-serif`: Newsreader, when a reader picks the serif for
  headlines or body in Customize, and for the newspaper layout.
- `--editorial-font-mono`: the system mono, for eyebrows and `kbd`. No mono
  file ships, and system monos such as DejaVu Sans Mono lack the stacked
  Vietnamese capitals ("ĐỀ" draws as "ĐÊ`"). So on Vietnamese pages an
  uppercase mono label (`font-mono uppercase`) is set in Inter by one rule
  in `styles.css`. A JetBrains Mono subset would cost 28,468 B at one
  weight, over the 60,000 B font budget.
- Italics are synthesized (no italic file ships). Avoid long italic runs.

Scale (about 8%, then 7%, under the previous one):

| Use                             | Desktop                          | Phone (under 700px) |
| ------------------------------- | -------------------------------- | ------------------- |
| Page title (`PAGE_TITLE`)       | 24px / 1.2, 700, -0.02em         | 20px (day 17px)     |
| Story headline                  | 28px / 1.15, 600, -0.02em        | 22px                |
| Lead headline (home)            | 24px / 1.28, 700, -0.02em        | 22px                |
| Brief card headline             | 16px / 1.4, 600, -0.01em         | 17px                |
| Brief row headline (list)       | 15px / 1.35, 600, -0.01em        | 15px                |
| AI;DR summary (story main text) | 16.5px / 1.65                    | 16.5px              |
| Body                            | 13 to 14px, body color           | 13 to 14px          |
| Row title                       | 13.5px / 1.4, 500 (13px compact) | 13.5px              |
| Meta, labels, nav               | 12.5px                           | 12.5px              |
| Buttons                         | 13px                             | 13px                |
| Section label                   | 12.5px, uppercase, +0.07em       | 12.5px              |

Numbers in rows and stats use `tabular-nums`. `styles.css` exposes the sizes
that change by layout as `--headline-size`, `--lead-title-size`,
`--list-title-size` and `--summary-size` on `.app-shell`.

## No lines

No divider lines between rows, sections, the header or the footer. Spacing
and a hover tint (`--muted`) separate things. The exceptions:

- the AI;DR card keeps its production look, hairlines included;
- form controls keep an outline only where they need 3:1 against their
  surface (`--input`);
- focus rings.

## Spacing and radii

- Base unit 4px. Use 4, 8, 12, 16, 24, 32.
- Compact first (owner, 2026-12-23: "too much or too big"). Before adding a
  control or a larger size, look for one to remove. One title size per page,
  pictures never wider than 300px beside text, 32px controls.
- Home spacing is the same in every layout: section gaps 24px
  (`--home-section-gap`), rows 6px vertical (`--home-row-pad`), 40px row
  thumbnails (`--home-thumb-size`), a 48px gap to the rail and 36px between
  rail blocks (`--home-rail-gap`). Under 700px: 20px, 6px, 32px and 28px.
- Lists on other pages use `--row-pad` and `--thumb-size`, set by layout.
- Max content width 1080px. The rail is 300px (`--rail-width`).
- Side gutter 16px on phones, 24px from 640px, 32px from 1024px.
- Radii: buttons, chips and pills `999px`; panels `10px` (`--radius`,
  `rounded-lg`); images `10px`, thumbnails `6px`; the logo mark `4px`. The
  newspaper layout sets `--radius` to 2px, so panels go square and pills stay
  round.

## Layouts

The `layout` pref, on `.app-shell` as `data-layout`. The choice is
in Customize ("Aa"), on its first view.

| Layout            | `--row-pad` | `--list-title-size` | `--thumb-size` | Notes                                                                                                                                       |
| ----------------- | ----------- | ------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| compact (default) | 7px         | 13px                | 44px           | Lead headline 21px, 30px chips.                                                                                                             |
| comfortable       | 15px        | 13.5px              | 52px           | The roomier list.                                                                                                                           |
| newspaper         | 12px        | 16.5px              | hidden         | Serif masthead and headlines, justified text, a drop cap on the story summary, the ranked list in 2 or 3 columns, square corners, no rules. |

Newspaper helpers in `styles.css` do nothing in the other layouts:
`.np-only` (shown only in newspaper), `.np-hide`, `.np-masthead` with
`.np-masthead-title` and `.np-masthead-date`, `.np-columns` (`--news-cols`
columns, one under 700px, no column rule), `.np-justify` and `.drop-cap`.

## Home: the brief is the page

Home (compact and comfortable layouts) opens with the brief, and shows each
story once. The newspaper layout, a search (`?q=`) and the Daily feed section
set to off keep the older list (`FeedDays`) with the AI;DR card.

- **Head of the card** (`BriefHead`, the Mix view): the day as the page title,
  a button one day back, the feed view control (in Aa on phones), then two
  switches: photos, text or titles, and 8, 12 or 16 stories. Under them, the
  topic chips with their counts, and up to two trending names. Only names we
  know show there, never a piece of a headline. A chip filters the brief and
  the page under it.
- **One header row** (`HomeHead`) in the List and Grid views, and with no
  brief: the day, "8 stories in the brief" (read out but not drawn on phones),
  a button one day back, and "All topics", which opens the topic chips. With a
  filter on, the button names the topic.
- **Order.** The brief, the day's video, then "More today": every other story
  as the compact `StoryRow` list, numbered on from the brief, two columns from
  900px. A list shows 20 rows; "Show N more" opens the rest in place, and is a
  link to the day page without JavaScript. A row with no picture has no tile. Then the sidebar sections as a three-column strip (`HomeRail strip`),
  the earlier days, and Load more.
- **Brief, Mix view** (`HomeBrief`, `DetailCard`, `DetailStory`). Story 1 runs
  across the card: number, topic, headline, summary, an 84px picture (76px on
  phones), and its key facts in a soft box, beside it from 900px and under it
  before that. The others have up to two facts on one line and a 60px picture
  (64px on phones), in columns (AI;DR columns in Customize, one under 760px).
  Each column is its own list, so an open story never moves the one beside it.
  Hairlines part the stories. The line under each has the first source, "+N",
  the age and the views.
- **Open in place.** A plain click on a story opens the rest of it there, over
  280ms (at once with reduced motion): what is left to say, the facts not shown
  above, the original headline, every source as a link (accounts on X behind
  "N on X"), "Read the story", which opens the dialog, and the less and hide
  buttons. Several can be open. The headline is a real link with
  `aria-expanded`, so a modified click, or no JavaScript, goes to the story
  page. The closed text is in the HTML, hidden from focus and screen readers.
- **Photos, text, titles** (`briefView`). Photos has 92px pictures. Titles has
  only the topic and headline; the summary moves into the open part. The head
  script hides the brief until a saved choice is drawn.
- **Brief, List and Grid views** (`BriefRows`): number in the accent, full
  headline, source line, picture. From 700px a list row also carries one line
  of the brief's sentence. On a phone the sentence shows with "AI;DR as: 3
  rows" in Customize. Customize also holds the count and the day card view.
- **Your order** (`arrangeBrief` in `src/lib/taste.ts`). The first three stories
  are the same for everyone. The others follow the reader's topics and reading,
  before the cut to 8, 12 or 16. Hidden stories are left out. A story that
  moved up says why in its line, such as "You follow Agents & tools". "Only my
  topics" does not filter the brief. What a visit teaches counts on the next
  load, so nothing moves while it is read. Hiding counts at once.
- **Text.** The card prints the short headline, summary and facts written for it
  in the reader's language. A story without them yet has its own title and the
  brief's sentence, and no facts. In Vietnamese a story with no Vietnamese title
  uses the brief's sentence instead, never English.
- **No brief** (section off, or none yet): the lead story, six picture cards
  (3 columns from 960px, 2 from 700px, rows under 700px), then the list.
- **Pictures.** The headline is the one link, stretched over the row or card.
  A card with no picture shows its topic glyph on a wash of the topic color,
  as the iPhone app does, never its share card: that card repeats the headline
  beside it. The meta line never wraps; a long host is cut.
- **Whole day in the page data.** `shapeHomepageFeed` keeps every story of the
  newest day, so "Show N more" fetches nothing. The lead and the cards carry their summaries (`getItemsByIds`);
  the rest stay collapsed (`lazyDetail`).
- **Earlier days.** Load more fetches `/api/feed?days=1&before=<oldest>` and
  shows one day (date heading, cards, list). A day with no stories steps the
  cursor back. Only a signed-in reader loads: a signed-out press opens an
  inline prompt with links to `/sign-in` and `/sign-up` (Clerk's own forms,
  returning to the page) and fetches nothing. Clerk is not mounted on the
  home page for a visitor with no session cookie, so the prompt does not
  open a modal (that would remount the page). The gate is a UI rule: the feed
  API stays public.

Other page-wide prefs on `.app-shell`: `data-thumbs` (`.row-thumb` hides when
`off`), `data-summaries` (`.row-summary` shows when `on`, and always in
newspaper), `data-tldr-cols` (`.tldr-grid` uses `--tldr-cols`, one column under
760px), `data-news-cols` and `data-head-font`. Dialogs, drawers and popovers
portal to `<body>`, outside `.app-shell`, so they do not see these values.

## Day page

The date is the navigation: an arrow each side of the centred date, the year
and story count under it. Then "Brief" and "All stories" (two views of the same
page, both in the HTML) and "Share", a panel with the day card, the text to
post and the link. The day's video, the weekly edition and the live feed link
sit under the stories.

## Models and Weeks

- **Models** lists releases by day first. Filters sit behind one button, and
  the leaderboards are one row you swipe. The intro and credits close the page.
- **Weeks** opens with the newest issue: its picture beside its top three
  stories and one button, then a one-line sign-up panel, then past issues as rows. The
  calendar lives in Calendar.

## Components

- **Header**: a 52px bar (48px in compact), canvas color, no line under it.
  Logo mark (20px yellow square with ";" in ink) plus "AI;DR" in Inter 600.
  Nav links (Today, Weeks, Calendar, each with an icon) in mute, the current
  page in fg (`aria-current="page"`). One primary button with the logo mark
  and "AI;DR". Under 700px the bar holds the logo, search and Aa; the AI;DR
  menu is the last tab of the bottom tab bar.
- **Buttons**: three styles, all 32px high, 13px, weight 500, fully round,
  with the same focus ring. Icons are lucide-react at 15px, 2px stroke, beside
  a label (only the header Aa and the topics prompt's close are icon-only).
  - `.btn-primary`: `--primary` fill and `--primary-foreground` text. One per
    area.
  - `.btn-soft`: the secondary action, `--muted` fill, no border.
  - `.btn-link`: accent-colored text with an icon. Most secondary actions
    (copy, share, show more, read source, follow) are links.
    On touch screens each gets an invisible 44px tap box.
- **Chips** (`.chip`): soft `--muted` fill, no border, 12.5px, `--chip-h` high.
  A topic chip is dot, localized name, then a `.chip-count`. The selected chip
  (`aria-pressed="true"`) inverts to `--primary` and `--primary-foreground`.
  Segmented switches, the search box and inputs use the same soft fill.
- **AI;DR summary**: on the story page the summary is the main text. A small
  "AI;DR" label sits above it, the text is 16.5px/1.65 in fg, and there is no
  box or numbered list. It is not repeated as a second paragraph.
- **Panel**: `--card` fill, 10px radius, 16px padding. Use it for grouped
  tools, not for body text.
- **Rows**: spacing and a hover tint, no line between rows. Number, a
  two-line title, topic dot, source, time, thumbnail.
- **Keyword highlights**: `.kw-num` for numbers, money and percentages,
  `.kw-entity` for companies, products and people. Color plus weight 600,
  no background, no underline. Use at most a few per title or paragraph. A
  model name keeps its whole version ("GPT-5.6", not "GPT") and every version
  has the color of its family.
  `KeywordText` (`lib/keyword-highlight.ts`) applies them everywhere a
  title or AI;DR bullet is shown.
- **Vote thumb**: a compact 14px glyph and count; on touch screens
  (`pointer: coarse`) an invisible 44px box around it takes the tap.

## Focus and keyboard

- Every interactive element shows a 2px ring in `--ring` on
  `:focus-visible`, offset 2px: yellow in dark, amber in light, or the
  reader's accent. The base layer in `styles.css` sets it, and the shared
  `Button` uses `ring-2 ring-ring ring-offset-2`.
- Never remove the outline without putting a ring in its place.
- A keyboard-highlighted row or panel (j/k navigation) uses the same ring,
  with a 6px radius, and scrolls into view. The mouse hover never shows it.
- Shortcuts are listed behind `?` in one `ShortcutSheet`, with a list per
  page (story page, home feed). A "? Shortcuts" hint sits in the page's
  meta row. Hide `kbd` hints on touch devices (`@media (hover: none)`).

## Responsive

- The phone breakpoint is 700px. The story grid goes to one column under
  900px, and the AI;DR card to one column under 760px.
- Every touch target is at least 44px on phones. A 32px button or chip gets
  there with `.tap`, an invisible box around it, not by growing.
- A floating panel sits above the phone tab bar, never on it.
- A small picture loads the stored thumbnail (`thumbRouteUrl`), never the
  publisher's file: those run to 2 MB each.
- No horizontal scroll at 320px and up. Long words and URLs wrap
  (`overflow-wrap: anywhere`).
- Respect `env(safe-area-inset-*)` on the bars.
- `prefers-reduced-motion: reduce` turns off the button and chip transitions;
  new motion must do the same.

## Writing

Plain English and plain Vietnamese. Short labels. No long dashes.

## Design tests

- `src/lib/ab.ts` lists the running tests. Version A is the page as it is, B is
  the change. A browser keeps the version it drew.
- iPhone tests are `IOS_AB_TESTS` there and `AIDRKit/ABTest.swift` in the app.
  They share the table and the card. Only a release build draws and counts, only
  with Share anonymous usage on; launch with `-aidr.ab.<test> b` to see B.
- Set the version before paint: a CSS rule on `html[data-ab~=name]`, or a panel
  that only the client shows. Nothing may move or flash.
- Count people only: a real tap, key or scroll first, then one "seen" and at
  most one "goal" per browser.
- Fix the number of visitors before the test starts. `/data?tab=audience` names
  a winner only after that. Then build the winner in and delete the test.

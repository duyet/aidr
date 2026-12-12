import AIDRKit
import SwiftUI

/// The brief: the lead story, then the numbered rows under "The brief". Each
/// story shows once. A row opens the story it cites; a bullet that cites none
/// opens the day page.
struct DigestSection: View {
  let store: TodayStore
  let feed: Feed
  let lang: Lang
  /// The trending tag picked in the topic sheet: only rows with it show. The
  /// reader's topics never narrow the brief.
  let tag: String?

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @State private var marks: [String: RankMark] = [:]

  var body: some View {
    let prefs = prefsStore.prefs
    let full = TodayDigest.rows(feed, lang: lang)
    let order = full.compactMap(\.itemId)
    // "Show more" steps through TodayDigest.steps; until then the reader's count.
    let limit = store.digestLimit ?? prefs.digestCount
    let all = TodayDigest.unique(TodayDigest.rows(feed, lang: lang, tag: tag))
    let rows = TodayDigest.shown(feed, lang: lang, tag: tag, limit: limit)
    let items = feed.itemsById
    let compact = prefs.layout == .compact
    let thumbs = ThumbURL.digest(feed, lang: lang, base: ThumbSource.base)
    VStack(alignment: .leading, spacing: 0) {
      if full.isEmpty {
        Text(lang == .vi ? "Chưa có AI;DR tiếng Việt cho hôm nay." : "No AI;DR for today yet.")
          .font(.inter(14, relativeTo: .body))
          .foregroundStyle(Palette.mutedForeground)
          .padding(Spacing.lg)
      } else if rows.isEmpty {
        // A tag that no row of the brief carries: say so, not a blank brief
        // with no lead story. The stories with it are listed under the brief.
        Text(lang == .vi ? "Không có tin nào trong bản tin mang thẻ này." : "No story in the brief has this tag.")
          .font(.inter(14, relativeTo: .body))
          .foregroundStyle(Palette.mutedForeground)
          .padding(Spacing.lg)
          .accessibilityIdentifier("digest-no-tag-match")
      } else {
        if let lead = rows.first {
          DigestLink(row: lead, day: feed.tldr?.date, thumb: thumbs[lead.rank], lang: lang, neighbors: order, zoomSource: false) {
            DigestLead(row: lead, item: lead.itemId.flatMap { items[$0] }, learned: feed.learnedKeywords, lang: lang)
          }
        }
        if rows.count > 1 { briefHeader(more: rows.count - 1) }
        ForEach(rows.dropFirst()) { row in
          DigestLink(row: row, day: feed.tldr?.date, thumb: thumbs[row.rank], lang: lang, neighbors: order) {
            if compact {
              DigestRowView(
                row: row, learned: feed.learnedKeywords, thumb: thumbs[row.rank],
                mark: row.itemId.flatMap { marks[$0] }, category: row.itemId.flatMap { items[$0]?.category },
                lang: lang)
            } else {
              DigestStoryRow(
                row: row, item: row.itemId.flatMap { items[$0] }, learned: feed.learnedKeywords,
                mark: row.itemId.flatMap { marks[$0] }, lang: lang)
            }
          }
          .transition(.opacity.combined(with: .scale(scale: 0.97, anchor: .top)))
        }
        if all.count > limit {
          Button {
            withAnimation(Motion.spring) { store.digestLimit = TodayDigest.next(after: limit) }
          } label: {
            Label(lang == .vi ? "Xem thêm" : "Show more", systemImage: "chevron.down")
              .labelStyle(TrailingIconLabelStyle())
              .font(.inter(13.5, .medium, relativeTo: .footnote))
              .foregroundStyle(Palette.accent)
              .frame(minHeight: 44)
              .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
          .padding(.horizontal, Spacing.lg)
          .accessibilityIdentifier("digest-more")
        }
      }
    }
    .animation(Motion.spring, value: rows.map(\.rank))
    .onChange(of: order, initial: true) { _, ids in
      // The brief shows climbs only: "New" is for the ranked list.
      marks = RankBoard.marks(list: "digest-\(lang.rawValue)", date: feed.tldr?.date ?? "", ids: ids)
        .filter { $0.value != .fresh }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("today-digest")
  }

  private func briefHeader(more: Int) -> some View {
    HStack(alignment: .firstTextBaseline) {
      Text(lang == .vi ? "Bản tin" : "The brief")
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.foreground)
      Spacer(minLength: Spacing.md)
      Text(lang == .vi ? "\(more) tin nữa" : "\(more) more")
        .font(.inter(13, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.top, Spacing.xl)
    .padding(.bottom, Spacing.xs)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
    .accessibilityIdentifier("brief-header")
  }
}

struct TrailingIconLabelStyle: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 4) {
      configuration.title
      configuration.icon.font(.system(size: 11, weight: .semibold))
    }
  }
}

/// A digest row that opens the first story it cites, or the day page when it cites none.
private struct DigestLink<Row: View>: View {
  let row: DigestRow
  /// The edition date, yyyy-MM-dd.
  let day: String?
  /// The row's /api/thumb picture, if its story has one.
  let thumb: URL?
  let lang: Lang
  /// The digest's stories in order. A digest story can be from the day before,
  /// outside today's ranked list, so the story screen pages through these.
  var neighbors: [String] = []
  /// The lead has its own source: its picture.
  var zoomSource = true
  @ViewBuilder let label: Row

  @Environment(\.storyOpener) private var opener
  @Environment(AppState.self) private var appState

  private func open() {
    switch row.target(day: day) {
    case .story(let id):
      if neighbors.contains(id) { appState.storyIDs = neighbors }
      opener?.open(.story(id: id))
    case .day(let date): opener?.open(.day(date: date))
    case nil: break
    }
  }

  var body: some View {
    Button {
      open()
    } label: {
      label.contentShape(Rectangle())
    }
    .buttonStyle(PressableRowStyle())
    .modifier(ZoomSource(id: zoomSource ? (row.itemId ?? "digest-\(row.rank)") : nil))
    .scrollFade()
    // A bullet that cites no story opens the day page, so it has no preview.
    .storyPeek(id: row.itemId.flatMap { $0.isEmpty ? nil : $0 }, lang: lang, title: row.text, thumbURL: thumb,
      open: { open() })
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isButton)
    .accessibilityIdentifier("digest-row-\(row.rank)")
  }
}

private struct ZoomSource: ViewModifier {
  let id: String?

  func body(content: Content) -> some View {
    if let id { content.storyZoomSource(id: id) } else { content }
  }
}

/// "● Regulation · [mark] The Verge · 4h" under a headline, with the dot in the category's color.
struct DigestMetaLine: View {
  let item: Item
  var mark: RankMark?
  let lang: Lang

  var body: some View {
    MetaLine(meta: TodayFormat.rowMetaParts(item, now: .now, lang: lang)) {
      if let mark { RankMarkText(mark: mark, lang: lang) }
    }
  }
}

/// The bullet as a sentence: names and figures in their inks, "+2" when it cites more stories.
private func bulletText(_ row: DigestRow, learned: [String], size: CGFloat) -> AttributedString {
  var out = KeywordInk.attributed(
    row.text, tags: row.tags, learned: learned, plain: .inter(size, relativeTo: .body),
    strong: .inter(size, .semibold, relativeTo: .body))
  if row.extraCount > 0 {
    var more = AttributedString("  +\(row.extraCount)")
    more.swiftUI.font = .mono(11)
    more.swiftUI.foregroundColor = Palette.mutedForeground
    out += more
  }
  return out
}

/// The first story: its picture when it has one, meta line, serif headline, then
/// the whole bullet sentence. A bullet that cites no story is the headline.
private struct DigestLead: View {
  let row: DigestRow
  let item: Item?
  let learned: [String]
  let lang: Lang

  var body: some View {
    let title = item?.title(in: lang)
    VStack(alignment: .leading, spacing: Spacing.md) {
      if let url = row.thumbnail {
        StoryPicture(
          url: url, boxAspect: 16.0 / 9.0, glyph: TopicGlyph.symbol(forCategory: row.category), maxPixel: 900,
          radius: Radius.picture
        )
        .storyZoomSource(id: row.itemId ?? "digest-\(row.rank)")
      }
      if let item { DigestMetaLine(item: item, lang: lang) }
      if let title, let item {
        Text(
          KeywordInk.attributed(
            title, tags: item.tags, learned: learned,
            plain: .headline(24, .semibold, relativeTo: .title2),
            strong: .headline(24, .bold, relativeTo: .title2))
        )
        .lineSpacing(2)
        .frame(maxWidth: .infinity, alignment: .leading)
        Text(bulletText(row, learned: learned, size: 15))
          .lineSpacing(3)
          .frame(maxWidth: .infinity, alignment: .leading)
      } else {
        Text(
          KeywordInk.attributed(
            row.text, tags: row.tags, learned: learned,
            plain: .headline(24, .semibold, relativeTo: .title2),
            strong: .headline(24, .bold, relativeTo: .title2))
        )
        .lineSpacing(2)
        .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.top, Spacing.md)
    .padding(.bottom, Spacing.xs)
  }
}

/// A row of the brief: its rank, the cited story's headline, and its meta line.
/// A bullet that cites no story shows its full text.
private struct DigestStoryRow: View {
  let row: DigestRow
  let item: Item?
  let learned: [String]
  let mark: RankMark?
  let lang: Lang

  var body: some View {
    HStack(alignment: .top, spacing: Spacing.md) {
      Text(String(format: "%02d", row.rank))
        .font(.mono(12, weight: .medium))
        .foregroundStyle(Palette.mutedForeground)
        .frame(width: 22, alignment: .leading)
        .padding(.top, 5)
      VStack(alignment: .leading, spacing: 6) {
        Text(headline)
          .lineSpacing(2)
          .frame(maxWidth: .infinity, alignment: .leading)
        if let item { DigestMetaLine(item: item, mark: mark, lang: lang) }
      }
    }
    .modifier(RowChrome(topic: row.topicColor, flat: true))
  }

  private var headline: AttributedString {
    guard let item, let title = item.title(in: lang) else {
      return bulletText(row, learned: learned, size: 15)
    }
    return KeywordInk.attributed(
      title, tags: item.tags, learned: learned,
      plain: .headline(17, .medium, relativeTo: .body), strong: .headline(17, .semibold, relativeTo: .body))
  }
}

/// The dense row of the Compact layout: the bullet in up to three lines, its
/// category, and a 64 pt picture.
struct DigestRowView: View {
  let row: DigestRow
  let learned: [String]
  var thumb: URL?
  var mark: RankMark?
  var category: String?
  var lang: Lang = .en

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    HStack(alignment: .top, spacing: Spacing.md) {
      Text(String(format: "%02d", row.rank))
        .font(.mono(12, weight: .medium))
        .foregroundStyle(Palette.mutedForeground)
        .padding(.top, 3)
      VStack(alignment: .leading, spacing: 6) {
        Text(bulletText(row, learned: learned, size: 15))
          .lineSpacing(2)
          // Three lines, and all of it at accessibility sizes.
          .lineLimit(typeSize.isAccessibilitySize ? nil : 3)
          .frame(maxWidth: .infinity, alignment: .leading)
        if kicker != nil || mark != nil { meta }
      }
      if thumb != nil {
        StoryPicture(
          url: thumb, boxAspect: 1,
          glyph: TopicGlyph.symbol(forCategory: category ?? row.category), maxPixel: 288, radius: Radius.picture
        )
        .frame(width: 64)
      }
    }
    .modifier(RowChrome(topic: row.topicColor, flat: true))
  }

  /// The story's category in the reader's language, as the story screen names
  /// it, with the category's color. Tags are English slugs and say nothing in
  /// Vietnamese, so they are not shown.
  private var kicker: (label: String, color: TopicColor?)? {
    guard let category = category ?? row.category, !category.isEmpty else { return nil }
    guard lang == .en || Topic.isKnownCategory(category) else { return nil }
    return (label: Topic.label(category, lang: lang), color: Topic.color(forCategory: category))
  }

  /// "● Models" under the bullet.
  private var meta: some View {
    HStack(spacing: 6) {
      if let kicker {
        Circle()
          .fill(kicker.color.map(Palette.topic) ?? Palette.mutedForeground)
          .frame(width: 6, height: 6)
        Text(kicker.label)
          .font(.inter(12, .medium, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(1)
      }
      if let mark { RankMarkText(mark: mark, lang: lang) }
    }
  }
}

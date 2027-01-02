import AIDRKit
import SwiftUI

struct DigestSection: View {
  let store: TodayStore
  let feed: Feed
  let lang: Lang
  let tag: String?
  var columns: Int? = nil
  var width: CGFloat = 0

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.dynamicTypeSize) private var typeSize
  @State private var marks: [String: RankMark] = [:]

  var body: some View {
    let prefs = prefsStore.prefs
    let full = TodayDigest.rows(feed, lang: lang)
    let order = full.compactMap(\.itemId)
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
        Text(lang == .vi ? "Không có tin nào trong bản tin mang thẻ này." : "No story in the brief has this tag.")
          .font(.inter(14, relativeTo: .body))
          .foregroundStyle(Palette.mutedForeground)
          .padding(Spacing.lg)
          .accessibilityIdentifier("digest-no-tag-match")
      } else {
        // Only rows with a headline of their own differ between the versions.
        // A row with a short card shows its summary in both, so it is not part of the test.
        let tested = !compact && rows.dropFirst().contains {
          $0.card == nil && $0.itemId.flatMap { items[$0]?.title(in: lang) } != nil
        }
        let sentence = tested && AnalyticsClient.shared.abVariant(.sentence) == .b
        if rows.count > 1 {
          briefHeader(more: columns == nil ? rows.count - 1 : nil)
            .onScrollVisibilityChange { visible in
              if visible, tested { AnalyticsClient.shared.abSeen(.sentence) }
            }
        }
        if let columns {
          LazyVGrid(columns: FeedGrid.items(width: width, columns: columns), spacing: Spacing.md) {
            ForEach(rows) { row in
              digestRow(
                row, items: items, thumbs: thumbs, order: order, compact: compact,
                sentence: row.card == nil ? sentence : prefs.summaries && !compact, card: true,
                leads: row.id == rows.first?.id)
            }
          }
          .padding(.horizontal, Spacing.lg)
        } else {
          if let lead = rows.first {
            DigestLink(
              row: lead, day: feed.tldr?.date, thumb: thumbs[lead.rank], lang: lang, neighbors: order, zoomSource: false
            ) {
              DigestLead(row: lead, item: lead.itemId.flatMap { items[$0] }, learned: feed.learnedKeywords, lang: lang)
            }
          }
          ForEach(rows.dropFirst()) { row in
            digestRow(
              row, items: items, thumbs: thumbs, order: order, compact: compact,
              sentence: row.card == nil ? sentence : prefs.summaries, card: false
            )
            .transition(.opacity.combined(with: .scale(scale: 0.97, anchor: .top)))
          }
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
      marks = RankBoard.marks(list: "digest-\(lang.rawValue)", date: feed.tldr?.date ?? "", ids: ids)
        .filter { $0.value != .fresh }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("today-digest")
  }

  private func digestRow(
    _ row: DigestRow, items: [String: Item], thumbs: [Int: URL], order: [String], compact: Bool, sentence: Bool,
    card: Bool, leads: Bool = false
  ) -> some View {
    DigestLink(row: row, day: feed.tldr?.date, thumb: thumbs[row.rank], lang: lang, neighbors: order) {
      if card || !compact {
        DigestStoryRow(
          row: row, item: row.itemId.flatMap { items[$0] }, learned: feed.learnedKeywords,
          mark: row.itemId.flatMap { marks[$0] }, sentence: sentence, lang: lang, card: card, leads: leads)
      } else {
        DigestRowView(
          row: row, learned: feed.learnedKeywords, thumb: thumbs[row.rank],
          mark: row.itemId.flatMap { marks[$0] }, category: row.itemId.flatMap { items[$0]?.category },
          lang: lang)
      }
    }
  }

  private func briefHeader(more: Int?) -> some View {
    Group {
      if typeSize.isAccessibilitySize {
        VStack(alignment: .leading, spacing: 2) {
          briefTitle
          briefMore(more)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      } else {
        HStack(alignment: .firstTextBaseline) {
          briefTitle
          Spacer(minLength: Spacing.md)
          briefMore(more)
        }
      }
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.top, Spacing.xl)
    .padding(.bottom, Spacing.xs)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
    .accessibilityIdentifier("brief-header")
  }

  private var briefTitle: some View {
    Text(lang == .vi ? "Bản tin" : "The brief")
      .font(.inter(13, .semibold, relativeTo: .footnote))
      .foregroundStyle(Palette.foreground)
  }

  @ViewBuilder private func briefMore(_ more: Int?) -> some View {
    if let more {
      Text(lang == .vi ? "\(more) tin nữa" : "\(more) more")
        .font(.inter(13, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
    }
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

private struct DigestLink<Row: View>: View {
  let row: DigestRow
  let day: String?
  let thumb: URL?
  let lang: Lang
  var neighbors: [String] = []
  var zoomSource = true
  @ViewBuilder let label: Row

  @Environment(\.storyOpener) private var opener
  @Environment(AppState.self) private var appState
  @State private var pressBegan: Date?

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
      let held = pressBegan.map { Date().timeIntervalSince($0) } ?? 0
      pressBegan = nil
      guard RowActivation.opens(held: held) else { return }
      open()
    } label: {
      label.contentShape(Rectangle())
    }
    .buttonStyle(MenuRowStyle(began: $pressBegan))
    .modifier(ZoomSource(id: zoomSource ? (row.itemId ?? "digest-\(row.rank)") : nil))
    .storyPeek(id: row.itemId.flatMap { $0.isEmpty ? nil : $0 }, lang: lang, title: row.headline, thumbURL: thumb,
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

private func bulletText(_ row: DigestRow, text: String? = nil, learned: [String], size: CGFloat) -> AttributedString {
  var out = KeywordInk.attributed(
    text ?? row.text, tags: row.tags, learned: learned, plain: .inter(size, relativeTo: .body),
    strong: .inter(size, .semibold, relativeTo: .body))
  if row.extraCount > 0 {
    var more = AttributedString("  +\(row.extraCount)")
    more.swiftUI.font = .mono(11)
    more.swiftUI.foregroundColor = Palette.mutedForeground
    out += more
  }
  return out
}

private struct DigestLead: View {
  let row: DigestRow
  let item: Item?
  let learned: [String]
  let lang: Lang

  var body: some View {
    let title = TodayDigest.title(row, item: item, lang: lang)
    VStack(alignment: .leading, spacing: Spacing.md) {
      if let url = row.thumbnail {
        StoryPicture(
          url: url, boxAspect: 16.0 / 9.0, glyph: TopicGlyph.symbol(forCategory: row.category), maxPixel: 900,
          radius: Radius.picture, adaptsToPicture: true
        )
        .storyZoomSource(id: row.itemId ?? "digest-\(row.rank)")
      }
      if let item { DigestMetaLine(item: item, lang: lang) }
      if let title {
        Text(
          KeywordInk.attributed(
            title, tags: item?.tags ?? row.tags, learned: learned,
            plain: .headline(24, .semibold, relativeTo: .title2),
            strong: .headline(24, .bold, relativeTo: .title2))
        )
        .lineSpacing(2)
        .frame(maxWidth: .infinity, alignment: .leading)
        if let detail = TodayDigest.detail(row, item: item, lang: lang) {
          Text(bulletText(detail, learned: learned, size: 15))
            .lineSpacing(3)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        if let facts = row.card?.facts, !facts.isEmpty {
          KeyFacts(facts: facts)
            .padding(.top, Spacing.xs)
        }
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

private struct DigestStoryRow: View {
  let row: DigestRow
  let item: Item?
  let learned: [String]
  let mark: RankMark?
  var sentence = false
  let lang: Lang
  var card = false
  /// The first story of the grid, which shows its strongest facts.
  var leads = false

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    if card { cardBody } else { rowBody }
  }

  private var cardBody: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      // No picture still draws the topic tile, so a card next to one with a picture has no empty half.
      StoryPicture(
        url: row.thumbnail, boxAspect: 16.0 / 9.0, glyph: TopicGlyph.symbol(forCategory: row.category), maxPixel: 600,
        radius: Radius.picture, topic: row.topicColor)
      Text(String(format: "%02d", row.rank))
        .font(.mono(12, weight: .medium))
        .foregroundStyle(Palette.mutedForeground)
      Text(headline)
        .lineSpacing(2)
        .lineLimit(row.card != nil || typeSize.isAccessibilitySize ? nil : 3)
        .frame(maxWidth: .infinity, alignment: .leading)
      if row.card != nil, sentence { summary }
      if leads, let facts = row.card?.facts, !facts.isEmpty {
        KeyFacts(facts: Array(facts.prefix(2)))
          .padding(.vertical, Spacing.xs)
      }
      if let item { DigestMetaLine(item: item, mark: mark, lang: lang) }
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background { RowBackground(topic: row.topicColor) }
  }

  private var rowBody: some View {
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
        if sentence { summary }
        if let item { DigestMetaLine(item: item, mark: mark, lang: lang) }
      }
    }
    .modifier(RowChrome(topic: row.topicColor, flat: true))
  }

  /// The card's summary is short and shows whole. The brief's sentence keeps to two lines.
  @ViewBuilder private var summary: some View {
    if TodayDigest.title(row, item: item, lang: lang) != nil,
      let detail = TodayDigest.detail(row, item: item, lang: lang)
    {
      Text(bulletText(detail, learned: learned, size: 14))
        .foregroundStyle(Palette.mutedForeground)
        .lineSpacing(2)
        .lineLimit(row.card != nil || typeSize.isAccessibilitySize ? nil : 2)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private var headline: AttributedString {
    guard let title = TodayDigest.title(row, item: item, lang: lang) else {
      return bulletText(row, learned: learned, size: 15)
    }
    return KeywordInk.attributed(
      title, tags: item?.tags ?? row.tags, learned: learned,
      plain: .headline(17, .medium, relativeTo: .body), strong: .headline(17, .semibold, relativeTo: .body))
  }
}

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
        Text(bulletText(row, text: row.headline, learned: learned, size: 15))
          .lineSpacing(2)
          .lineLimit(row.card != nil || typeSize.isAccessibilitySize ? nil : 3)
          .frame(maxWidth: .infinity, alignment: .leading)
        if kicker != nil || mark != nil || (row.views ?? 0) > 0 { meta }
      }
      if thumb != nil, !typeSize.isAccessibilitySize {
        StoryPicture(
          url: thumb, boxAspect: 1,
          glyph: TopicGlyph.symbol(forCategory: category ?? row.category), maxPixel: 288, radius: Radius.picture
        )
        .frame(width: 64)
      }
    }
    .modifier(RowChrome(topic: row.topicColor, flat: true))
  }

  private var kicker: (label: String, color: TopicColor?)? {
    guard let category = category ?? row.category, !category.isEmpty else { return nil }
    guard lang == .en || Topic.isKnownCategory(category) else { return nil }
    return (label: Topic.label(category, lang: lang), color: Topic.color(forCategory: category))
  }

  @ViewBuilder private var meta: some View {
    if typeSize.isAccessibilitySize {
      MetaLine(
        meta: RowMeta(topic: kicker?.label, viewLabel: ViewCountFormat.full(row.views ?? 0, lang: lang)), size: 12
      ) {
        if let mark { RankMarkText(mark: mark, lang: lang) }
      }
    } else {
      metaRow
    }
  }

  private var metaRow: some View {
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
      if let views = ViewCountFormat.short(row.views ?? 0, lang: lang) {
        ViewCountMark(text: views, label: ViewCountFormat.full(row.views ?? 0, lang: lang) ?? views)
          .font(.inter(12, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
      }
    }
  }
}

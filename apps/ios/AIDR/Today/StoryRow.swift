import AIDRKit
import SwiftUI

/// One story in the ranked list or in search results: highlighted title,
/// "• Category · host · 9 giờ", optional summary and thumbnail, on a surface
/// tinted from its topic. Opens the story, zooming out of the thumbnail. The
/// lead story of the newspaper layout is a big picture over its headline.
struct StoryRow: View {
  let story: TodayStory
  let learned: [String]
  let lang: Lang
  /// "ranked-row-3" / "search-result-3".
  let identifier: String
  /// "ranked" / "search": which list, so a story in two lists has two zoom sources.
  var place = "ranked"
  var isLead = false
  /// 1-based place in the ranked list. Search rows leave it off.
  var rank: Int? = nil
  /// The list this row belongs to, so a swipe on the story can move along it.
  var neighbors: [String] = []
  var mark: RankMark? = nil

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(AppState.self) private var appState
  @Environment(\.storyOpener) private var opener

  private var prefs: ReaderPrefs { prefsStore.prefs }
  private var newspaper: Bool { prefs.layout == .newspaper }
  /// The publisher's picture, for the lead card, which is big enough to need it.
  private var imageURL: URL? { story.item.imageUrl.flatMap(URL.init(string:)) }
  /// Row thumbnails come from /api/thumb: smaller, cached by the site, and the publisher never sees the reader.
  private var thumbURL: URL? { ThumbURL.url(base: ThumbSource.base, itemId: story.id, image: story.item.imageUrl) }
  private var topic: TopicColor { Topic.color(forCategory: story.item.category) }
  private var glyph: String { TopicGlyph.symbol(forCategory: story.item.category) }
  private var origin: String { "\(place)-\(story.id)" }
  private var showsThumb: Bool { prefs.thumbnails && thumbURL != nil }

  var body: some View {
    Button {
      if !neighbors.isEmpty { appState.storyIDs = neighbors }
      opener?.open(.story(id: story.id), origin)
    } label: {
      Group {
        if isLead && newspaper { lead } else { row }
      }
      .modifier(RowChrome(topic: topic, comfortable: prefs.layout == .comfortable, flat: true))
      .contentShape(Rectangle())
    }
    .buttonStyle(PressableRowStyle())
    .scrollFade()
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isButton)
    .accessibilityIdentifier(identifier)
  }

  private var row: some View {
    HStack(alignment: .top, spacing: 12) {
      if let rank {
        Text("\(rank)")
          .font(.mono(15, weight: .semibold))
          .foregroundStyle(Palette.topic(topic))
          .frame(width: 22, alignment: .trailing)
          .padding(.top, 1)
      }
      text(titleSize: 16, lines: 3)
        .zoomSourceUnless(showsThumb, origin)
      if showsThumb {
        StoryPicture(url: thumbURL, boxAspect: 1, topic: topic, glyph: glyph, maxPixel: 288, radius: 12)
          .frame(width: 64)
          .zoomSource(origin)
      }
    }
  }

  private var lead: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      if prefs.thumbnails, imageURL != nil {
        StoryPicture(
          url: imageURL, boxAspect: 16.0 / 9.0, topic: topic, glyph: glyph, maxPixel: 900, radius: 12
        )
        .zoomSource(origin)
      }
      text(titleSize: 26, lines: 5)
        .zoomSourceUnless(prefs.thumbnails && imageURL != nil, origin)
    }
  }

  private func text(titleSize: CGFloat, lines: Int) -> some View {
    VStack(alignment: .leading, spacing: prefs.layout == .compact ? 3 : 6) {
      Text(title(size: titleSize))
        .lineSpacing(newspaper ? 1 : 2)
        .lineLimit(lines)
        .frame(maxWidth: .infinity, alignment: .leading)
      if let second = story.secondTitle {
        Text(second)
          .font(.inter(13.5, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(1)
      }
      if let summary = story.summary {
        Text(summary)
          .font(.inter(13, relativeTo: .footnote))
          .lineSpacing(2)
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(2)
      }
      meta
    }
  }

  /// Names and figures in the title take the reader's highlight color: the
  /// story's category ink, the accent, or none.
  private func title(size: CGFloat) -> AttributedString {
    let ink: Color? =
      switch prefs.effectiveHighlight {
      case .topic: Palette.topic(Topic.color(forCategory: story.item.category))
      case .one: Palette.accent
      case .none: nil
      }
    func face(_ weight: InterFont) -> Font {
      newspaper ? .headline(size, weight, relativeTo: .headline) : .inter(size, weight)
    }
    var out = AttributedString()
    for segment in Highlight.keywords(story.title, tags: story.item.tags, learned: learned) {
      var piece = AttributedString(segment.text)
      if segment.kind == nil || ink == nil {
        piece.swiftUI.font = face(.regular)
        piece.swiftUI.foregroundColor = Palette.foreground
      } else {
        piece.swiftUI.font = face(.semibold)
        piece.swiftUI.foregroundColor = ink
      }
      out += piece
    }
    return out
  }

  private var meta: some View {
    HStack(spacing: 6) {
      if let category = story.item.category, !category.isEmpty {
        Circle().fill(Palette.topic(Topic.color(forCategory: category))).frame(width: 6, height: 6)
      }
      Text(metaLine)
        .font(.inter(12.5, relativeTo: .caption))
        .foregroundStyle(Palette.mutedForeground)
        .lineLimit(1)
      if let mark {
        Text(mark == .fresh ? (lang == .vi ? "Mới" : "New") : (lang == .vi ? "Lên" : "Up"))
          .font(.mono(10, weight: .semibold))
          .foregroundStyle(Palette.accent)
          .padding(.horizontal, 6)
          .padding(.vertical, 1)
          .background(Palette.accent.opacity(0.15), in: Capsule())
      }
    }
  }

  private var metaLine: String {
    var parts: [String] = []
    if let category = story.item.category, !category.isEmpty { parts.append(category) }
    if let host = TodayFormat.host(story.item.url) { parts.append(host) }
    if let date = story.item.publishedDate {
      parts.append(TodayFormat.ago(date, now: .now, lang: lang, short: true))
    }
    return parts.joined(separator: " · ")
  }
}

extension View {
  /// `zoomSource` for the part of a row that has no thumbnail to zoom from.
  @ViewBuilder func zoomSourceUnless(_ hasThumb: Bool, _ id: String) -> some View {
    if hasThumb { self } else { zoomSource(id) }
  }
}

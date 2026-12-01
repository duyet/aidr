import AIDRKit
import SwiftUI

/// One story in the ranked list or in search results: highlighted title,
/// "• Category · host · 9 giờ", optional summary and thumbnail, flat on the
/// page. Opens the story, zooming out of the thumbnail. The lead story of the
/// newspaper layout is a big picture over its headline. Outside Today, where
/// no opener is set, the row is a plain navigation link.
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
    Group {
      if let opener {
        Button {
          if !neighbors.isEmpty { appState.storyIDs = neighbors }
          opener.open(.story(id: story.id), origin)
        } label: {
          label
        }
      } else {
        NavigationLink(value: Route.story(id: story.id)) { label }
          .simultaneousGesture(TapGesture().onEnded {
            if !neighbors.isEmpty { appState.storyIDs = neighbors }
          })
      }
    }
    .buttonStyle(PressableRowStyle())
    .scrollFade()
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isButton)
    .accessibilityIdentifier(identifier)
  }

  private var label: some View {
    Group {
      if isLead && newspaper { lead } else { row }
    }
    .modifier(RowChrome(topic: topic, comfortable: prefs.layout == .comfortable, flat: true))
    .contentShape(Rectangle())
  }

  private var row: some View {
    HStack(alignment: .top, spacing: 12) {
      if let rank {
        Text("\(rank)")
          .font(.mono(15, weight: .semibold))
          .foregroundStyle(Palette.mutedForeground)
          .frame(width: 22, alignment: .trailing)
          .padding(.top, 1)
      }
      text(titleSize: 16, lines: 3)
        .zoomSourceUnless(showsThumb, origin)
      if showsThumb {
        StoryPicture(url: thumbURL, boxAspect: 1, glyph: glyph, maxPixel: 288, radius: 12)
          .frame(width: 64)
          .zoomSource(origin)
      }
    }
  }

  private var lead: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      if prefs.thumbnails, imageURL != nil {
        StoryPicture(
          url: imageURL, boxAspect: 16.0 / 9.0, glyph: glyph, maxPixel: 900, radius: 12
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

  /// Names and figures in the title take the same two keyword inks as the
  /// digest, so the list reads in one voice, not a color per topic.
  private func title(size: CGFloat) -> AttributedString {
    // With highlights off, keywords keep the regular weight too.
    let strong: InterFont = prefs.effectiveHighlight == .none ? .regular : .semibold
    func face(_ weight: InterFont) -> Font {
      newspaper ? .headline(size, weight, relativeTo: .headline) : .inter(size, weight)
    }
    var out = AttributedString()
    for segment in Highlight.keywords(story.title, tags: story.item.tags, learned: learned) {
      var piece = AttributedString(segment.text)
      switch segment.kind {
      case .num:
        piece.swiftUI.font = face(strong)
        piece.swiftUI.foregroundColor = Palette.keywordNumber
      case .entity:
        piece.swiftUI.font = face(strong)
        piece.swiftUI.foregroundColor = Palette.keywordEntity
      case nil:
        piece.swiftUI.font = face(.regular)
        piece.swiftUI.foregroundColor = Palette.foreground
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
      if let mark { RankMarkText(mark: mark, lang: lang) }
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

/// "New" or "↑3" at the end of a row's meta line, in the accent, with no
/// fill behind it. It stays whole when the meta line truncates.
struct RankMarkText: View {
  let mark: RankMark
  let lang: Lang

  var body: some View {
    Text(text)
      .font(.inter(12, .semibold, relativeTo: .caption))
      .foregroundStyle(Palette.accent)
      .fixedSize()
      .layoutPriority(1)
      .accessibilityLabel(label)
  }

  private var text: String {
    switch mark {
    case .fresh: lang == .vi ? "Mới" : "New"
    case .up(let places): "↑\(places)"
    }
  }

  private var label: String {
    switch mark {
    case .fresh: lang == .vi ? "Tin mới" : "New story"
    case .up(let places): lang == .vi ? "Lên \(places) hạng" : "Up \(places) places"
    }
  }
}

extension View {
  /// `zoomSource` for the part of a row that has no thumbnail to zoom from.
  @ViewBuilder func zoomSourceUnless(_ hasThumb: Bool, _ id: String) -> some View {
    if hasThumb { self } else { zoomSource(id) }
  }
}

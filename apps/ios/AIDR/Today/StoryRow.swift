import AIDRKit
import SwiftUI

/// One story in the ranked list or in search results: highlighted title,
/// "• Category · host · 9 giờ", optional summary and thumbnail, flat on the
/// page. Opens the story. The lead story of the
/// newspaper layout is a big picture over its headline. Outside Today, where
/// no opener is set, the row is a plain navigation link.
struct StoryRow: View {
  let story: TodayStory
  let learned: [String]
  let lang: Lang
  /// "ranked-row-3" / "search-result-3".
  let identifier: String
  var isLead = false
  /// 1-based place in the ranked list. Search rows leave it off.
  var rank: Int? = nil
  /// The list this row belongs to, so a swipe on the story can move along it.
  var neighbors: [String] = []
  var mark: RankMark? = nil
  /// The Telegram channel posted it as trending in the reader's language.
  var trending = false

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
  private var showsThumb: Bool { thumbURL != nil }

  private var marks: ReadingMarks { ReadingMarks.shared }

  var body: some View {
    let liked = marks.isLiked(story.id)
    let read = marks.isRead(story.id)
    Group {
      if let opener {
        Button {
          open(with: opener)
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
    .storyZoomSource(id: story.id)
    .scrollFade()
    .storyPeek(
      id: story.id, lang: lang, title: story.title, imageURL: imageURL, thumbURL: thumbURL,
      open: opener.map { opener in { open(with: opener) } })
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isButton)
    .accessibilityValue(Text(read ? (lang == .vi ? "Đã đọc" : "Read") : ""))
    .accessibilityAction(named: Text(likeAction(liked))) { marks.toggleLike(story.id) }
    .accessibilityIdentifier(identifier)
  }

  private func open(with opener: StoryOpener) {
    if !neighbors.isEmpty { appState.storyIDs = neighbors }
    opener.open(.story(id: story.id))
  }

  private func likeAction(_ liked: Bool) -> String {
    liked ? (lang == .vi ? "Bỏ thích" : "Unlike") : (lang == .vi ? "Thích" : "Like")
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
      if showsThumb {
        StoryPicture(url: thumbURL, boxAspect: 1, glyph: glyph, maxPixel: 288, radius: Radius.picture)
          .frame(width: 64)
      }
    }
  }

  private var lead: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      if imageURL != nil {
        StoryPicture(
          url: imageURL, boxAspect: 16.0 / 9.0, glyph: glyph, maxPixel: 900, radius: Radius.picture
        )
      }
      text(titleSize: 26, lines: 5)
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

  /// Names and figures in the title take the same keyword inks as the
  /// digest (one ink per name, KeywordColor), so a name looks the same in
  /// every list. A story
  /// already read keeps its place (Today never hides it) and only its title
  /// steps back, so the summary and meta line keep their contrast.
  private func title(size: CGFloat) -> AttributedString {
    // With highlights off, keywords keep the regular weight too.
    let strong: InterFont = prefs.effectiveHighlight == .none ? .regular : .semibold
    let read = marks.isRead(story.id)
    func face(_ weight: InterFont) -> Font {
      newspaper ? .headline(size, weight, relativeTo: .headline) : .inter(size, weight)
    }
    return KeywordInk.attributed(
      story.title, tags: story.item.tags, learned: learned, plain: face(.regular), strong: face(strong), muted: read)
  }

  private var meta: some View {
    MetaLine(meta: TodayFormat.rowMetaParts(story.item, now: .now, lang: lang)) {
      if isLead && newspaper { LeadCoverage(item: story.item, lang: lang) }
      if trending { TrendingBadge(lang: lang) }
      if let mark { RankMarkText(mark: mark, lang: lang) }
      if marks.isLiked(story.id) {
        Image(systemName: "heart.fill")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(StoryLikeButton.red)
          .accessibilityLabel(lang == .vi ? "Đã thích" : "Liked")
      }
    }
  }
}

/// On the lead: where else the story is covered, as a small stack of marks
/// and the count. Nothing when only one source covers it.
private struct LeadCoverage: View {
  let item: Item
  let lang: Lang

  var body: some View {
    let marks = SourceMarks.stack(item)
    let count = StoryDetail.sourceCount(item)
    if marks.count > 1 {
      HStack(spacing: 4) {
        SourceMarkStack(marks: marks, size: 14)
        Text("\(count)").font(.mono(12, weight: .medium))
      }
      .fixedSize()
      .layoutPriority(1)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(SourcesCapsule.label(count, lang: lang))
      .accessibilityIdentifier("lead-coverage")
    }
  }
}

/// "Trending" (the same word in Vietnamese) at the end of a row's meta line: the Telegram
/// channel posted this story as trending. It stays whole when the line truncates.
struct TrendingBadge: View {
  let lang: Lang

  var body: some View {
    HStack(spacing: 3) {
      Image(systemName: "flame.fill")
        .font(.system(size: 10, weight: .semibold))
        .accessibilityHidden(true)
      Text("Trending")
        .font(.inter(12, .semibold, relativeTo: .caption))
    }
    .foregroundStyle(Palette.accent)
    .fixedSize()
    .layoutPriority(1)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("trending-badge")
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

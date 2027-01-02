import AIDRKit
import SwiftUI

struct StoryRow: View {
  let story: TodayStory
  let learned: [String]
  let lang: Lang
  let identifier: String
  var isLead = false
  var rank: Int? = nil
  var neighbors: [String] = []
  var mark: RankMark? = nil
  var trending = false
  var card = false

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(AppState.self) private var appState
  @Environment(\.storyOpener) private var opener
  @Environment(\.dynamicTypeSize) private var typeSize
  @State private var pressBegan: Date?

  private var prefs: ReaderPrefs { prefsStore.prefs }
  private var newspaper: Bool { prefs.layout == .newspaper }
  private var imageURL: URL? { story.item.imageUrl.flatMap(URL.init(string:)) }
  private var thumbURL: URL? { ThumbURL.url(base: ThumbSource.base, itemId: story.id, image: story.item.imageUrl) }
  private var topic: TopicColor { Topic.color(forCategory: story.item.category) }
  private var glyph: String { TopicGlyph.symbol(forCategory: story.item.category) }
  private var showsThumb: Bool { thumbURL != nil && !typeSize.isAccessibilitySize }

  private var marks: ReadingMarks { ReadingMarks.shared }

  var body: some View {
    let liked = marks.isLiked(story.id)
    let read = marks.isRead(story.id)
    Group {
      if let opener {
        Button {
          let held = pressBegan.map { Date().timeIntervalSince($0) } ?? 0
          pressBegan = nil
          guard RowActivation.opens(held: held) else { return }
          open(with: opener)
        } label: {
          label
        }
        .buttonStyle(MenuRowStyle(began: $pressBegan))
      } else {
        NavigationLink(value: Route.story(id: story.id)) { label }
          .simultaneousGesture(TapGesture().onEnded {
            if !neighbors.isEmpty { appState.storyIDs = neighbors }
          })
      }
    }
    .storyZoomSource(id: story.id)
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
      if card {
        storyCard
      } else if isLead && newspaper {
        lead.modifier(RowChrome(topic: topic, comfortable: prefs.layout == .comfortable, flat: true))
      } else {
        row.modifier(RowChrome(topic: topic, comfortable: prefs.layout == .comfortable, flat: true))
      }
    }
    .contentShape(Rectangle())
  }

  private var storyCard: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      // The thumbnail is a 144 px square. A card this wide needs the real picture, as the brief cards use.
      StoryPicture(
        url: imageURL, boxAspect: 16.0 / 9.0, glyph: glyph, maxPixel: 600, radius: Radius.picture, topic: topic)
      if let rank {
        Text("\(rank)")
          .font(.mono(12, weight: .medium))
          .foregroundStyle(Palette.mutedForeground)
      }
      text(titleSize: 16, lines: 3)
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background { RowBackground(topic: topic) }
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
          url: imageURL, boxAspect: 16.0 / 9.0, glyph: glyph, maxPixel: 900, radius: Radius.picture,
          adaptsToPicture: true
        )
      }
      text(titleSize: 26, lines: 5)
    }
  }

  private func text(titleSize: CGFloat, lines: Int) -> some View {
    let whole = typeSize.isAccessibilitySize
    return VStack(alignment: .leading, spacing: prefs.layout == .compact ? 3 : 6) {
      Text(title(size: titleSize))
        .lineSpacing(newspaper ? 1 : 2)
        .lineLimit(whole ? nil : lines)
        .frame(maxWidth: .infinity, alignment: .leading)
      if let second = story.secondTitle {
        Text(second)
          .font(.inter(13.5, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(whole ? nil : 1)
      }
      if prefs.summaries, let summary = story.summary {
        Text(summary)
          .font(.inter(13, relativeTo: .footnote))
          .lineSpacing(2)
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(whole ? nil : 2)
      }
      meta
    }
  }

  private func title(size: CGFloat) -> AttributedString {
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
      let hearts = StoryLikes.shownCount(voteNet: story.item.voteNet, liked: marks.isLiked(story.id))
      if hearts > 0 {
        HStack(spacing: 3) {
          Image(systemName: marks.isLiked(story.id) ? "heart.fill" : "heart")
            .font(.system(size: 10, weight: .semibold))
          Text("\(hearts)")
            .font(.system(size: 11, weight: .semibold))
            .monospacedDigit()
        }
        .foregroundStyle(marks.isLiked(story.id) ? StoryLikeButton.red : Palette.mutedForeground)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(lang == .vi ? "\(hearts) lượt thích" : "\(hearts) hearts")
      }
    }
  }
}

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

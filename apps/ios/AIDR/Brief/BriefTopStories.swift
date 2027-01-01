import AIDRKit
import SwiftUI

struct BriefTopStories: View {
  let stories: [BriefStory]
  let lang: Lang
  let idPrefix: String
  /// Nil is the list. A number is how many cards go across.
  var columns: Int?
  let onOpen: (String) -> Void

  @Environment(\.horizontalSizeClass) private var widthClass
  @ScaledMetric(relativeTo: .body) private var titleHeight: CGFloat = 26
  @ScaledMetric(relativeTo: .body) private var cardText: CGFloat = 80

  var body: some View {
    if let columns {
      GeometryReader { geo in
        let space = CGSize(width: geo.size.width, height: geo.size.height - titleHeight)
        // The card's text, its padding above and below, and the gap under the picture.
        let text = cardText + Spacing.sm * 3
        if let grid = FeedLayout.pageGrid(
          space: space, columns: columns, stories: stories.count, text: text, spacing: Spacing.md)
        {
          cards(grid, columns: columns)
        } else {
          list
        }
      }
    } else {
      list
    }
  }

  private func cards(_ grid: FeedLayout.PageGrid, columns: Int) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      title.frame(height: titleHeight, alignment: .topLeading)
      LazyVGrid(
        columns: Array(repeating: GridItem(.flexible(), spacing: Spacing.md), count: columns), spacing: Spacing.md
      ) {
        ForEach(Array(stories.prefix(grid.count).enumerated()), id: \.element.pageId) { index, story in
          BriefTopRow(
            story: story, number: index + 1, lang: lang, idPrefix: idPrefix,
            card: BriefCardSize(aspect: (grid.cardWidth - Spacing.sm * 2) / grid.picture, text: cardText),
            onOpen: onOpen)
        }
      }
    }
  }

  private var title: some View {
    Text(lang == .vi ? "Tin chính" : "Top stories")
      .font(.inter(13, .semibold, relativeTo: .footnote))
      .foregroundStyle(Palette.mutedForeground)
  }

  private var list: some View {
    ViewThatFits(in: .vertical) {
      if DeviceName.isPad, widthClass == .regular {
        section(stories.prefix(BriefDeck.topCount))
        section(stories.prefix(6))
      }
      section(stories.prefix(BriefDeck.phoneTopCount))
      section(stories.prefix(3))
      section(stories.prefix(2))
      section(stories.prefix(1))
    }
    .frame(maxWidth: .infinity, alignment: .topLeading)
  }

  private func section(_ shown: ArraySlice<BriefStory>) -> some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      title
        .padding(.bottom, Spacing.xs)
      ForEach(Array(shown.enumerated()), id: \.element.pageId) { index, story in
        if index > 0 { Rectangle().fill(Palette.border).frame(height: 0.5) }
        BriefTopRow(story: story, number: index + 1, lang: lang, idPrefix: idPrefix, onOpen: onOpen)
      }
    }
  }
}

private struct BriefCardSize {
  let aspect: CGFloat
  let text: CGFloat
}

private struct BriefTopRow: View {
  let story: BriefStory
  let number: Int
  let lang: Lang
  let idPrefix: String
  var card: BriefCardSize?
  let onOpen: (String) -> Void

  var body: some View {
    Button { onOpen(story.pageId) } label: {
      if let card { cardBody(card) } else { rowBody }
    }
    .buttonStyle(.plain)
    .storyPeek(
      id: story.row.itemId, lang: lang, title: headline, imageURL: story.imageURL,
      thumbURL: story.backdropURL(base: ThumbSource.base),
      open: { onOpen(story.pageId) })
    .accessibilityLabel(headline)
    .accessibilityHint(lang == .vi ? "Mở tin này" : "Opens this story")
    .accessibilityIdentifier("\(idPrefix)-\(story.position)")
  }

  private var rowBody: some View {
    HStack(alignment: .top, spacing: Spacing.md) {
      BriefThumb(story: story)
      words(lines: 2)
        .fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 0)
    }
    .padding(.vertical, 10)
    .contentShape(Rectangle())
  }

  /// The same card as the grid on Today.
  private func cardBody(_ card: BriefCardSize) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      StoryPicture(
        url: story.imageURL, boxAspect: card.aspect, glyph: TopicGlyph.symbol(forCategory: story.row.category),
        maxPixel: 600, radius: Radius.picture, topic: story.row.topicColor)
      words(lines: 3)
        .frame(maxWidth: .infinity, minHeight: card.text, maxHeight: card.text, alignment: .topLeading)
    }
    .padding(Spacing.sm)
    .background { RowBackground(topic: story.row.topicColor) }
    .contentShape(Rectangle())
  }

  private func words(lines: Int) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      eyebrow
        .font(.inter(12, .medium, relativeTo: .caption))
        .lineLimit(1)
        .foregroundStyle(Palette.mutedForeground)
      Text(headline)
        .font(.inter(16, .medium, relativeTo: .body))
        .lineLimit(lines)
        .multilineTextAlignment(.leading)
        .foregroundStyle(Palette.foreground)
    }
  }

  private var eyebrow: Text {
    let place = Text(String(format: "%02d", number)).font(.mono(11, weight: .medium))
    guard let topic = story.row.topic else { return place }
    return Text("\(place) · \(Topic.label(topic, lang: lang))")
  }

  private var headline: String {
    BriefDeck.teaser(story.row.text, maxLength: 120) ?? story.row.text
  }
}

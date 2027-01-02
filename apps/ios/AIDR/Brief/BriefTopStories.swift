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
  @ScaledMetric(relativeTo: .body) private var wideSummary: CGFloat = 122
  @ScaledMetric(relativeTo: .body) private var narrowSummary: CGFloat = 145

  var body: some View {
    if let columns {
      GeometryReader { geo in
        let space = CGSize(width: geo.size.width, height: geo.size.height - titleHeight)
        let words = textHeight(cardWidth: (space.width - Spacing.md * CGFloat(columns - 1)) / CGFloat(columns))
        // The card's text, its padding above and below, and the gap under the picture.
        if let grid = FeedLayout.pageGrid(
          space: space, columns: columns, stories: stories.count, text: words + Spacing.sm * 3, spacing: Spacing.md)
        {
          cards(grid, columns: columns, text: words)
        } else {
          list
        }
      }
    } else {
      list
    }
  }

  /// Some story has a short summary to show under its headline.
  private var summaries: Bool { stories.contains { $0.row.card != nil } }

  /// Room for a whole headline and summary. A wide card needs fewer lines for them.
  private func textHeight(cardWidth: CGFloat) -> CGFloat {
    guard summaries else { return cardText }
    return cardWidth >= 360 ? wideSummary : narrowSummary
  }

  private func cards(_ grid: FeedLayout.PageGrid, columns: Int, text: CGFloat) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      title.frame(height: titleHeight, alignment: .topLeading)
      LazyVGrid(
        columns: Array(repeating: GridItem(.flexible(), spacing: Spacing.md), count: columns), spacing: Spacing.md
      ) {
        ForEach(Array(stories.prefix(grid.count).enumerated()), id: \.element.pageId) { index, story in
          BriefTopRow(
            story: story, number: index + 1, lang: lang, idPrefix: idPrefix,
            card: BriefCardSize(aspect: (grid.cardWidth - Spacing.sm * 2) / grid.picture, text: text),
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
        if summaries {
          section(stories.prefix(BriefDeck.topCount), summaries: BriefDeck.topCount)
          section(stories.prefix(6), summaries: 6)
        }
        section(stories.prefix(BriefDeck.topCount))
        section(stories.prefix(6))
      }
      if summaries {
        section(stories.prefix(3), summaries: 3)
        section(stories.prefix(BriefDeck.phoneTopCount), summaries: 1)
        section(stories.prefix(3), summaries: 1)
      } else {
        section(stories.prefix(BriefDeck.phoneTopCount))
      }
      section(stories.prefix(3))
      section(stories.prefix(2))
      section(stories.prefix(1))
    }
    .frame(maxWidth: .infinity, alignment: .topLeading)
  }

  /// `summaries` is how many rows, from the first, show the summary under the headline.
  private func section(_ shown: ArraySlice<BriefStory>, summaries: Int = 0) -> some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      title
        .padding(.bottom, Spacing.xs)
      ForEach(Array(shown.enumerated()), id: \.element.pageId) { index, story in
        if index > 0 { Rectangle().fill(Palette.border).frame(height: 0.5) }
        BriefTopRow(
          story: story, number: index + 1, lang: lang, idPrefix: idPrefix, showsSummary: index < summaries,
          onOpen: onOpen)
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
  var showsSummary = false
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
    .accessibilityLabel(spoken)
    .accessibilityHint(lang == .vi ? "Mở tin này" : "Opens this story")
    .accessibilityIdentifier("\(idPrefix)-\(story.position)")
  }

  private var rowBody: some View {
    HStack(alignment: .top, spacing: Spacing.md) {
      BriefThumb(story: story)
      words(lines: 2, summary: showsSummary)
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
      cardWords
        .frame(maxWidth: .infinity, minHeight: card.text, maxHeight: card.text, alignment: .topLeading)
    }
    .padding(Spacing.sm)
    .background { RowBackground(topic: story.row.topicColor) }
    .contentShape(Rectangle())
  }

  /// A summary that does not fit whole is left out, never cut.
  @ViewBuilder private var cardWords: some View {
    if story.row.card != nil {
      ViewThatFits(in: .vertical) {
        words(lines: 3, summary: true)
        words(lines: 3, summary: false)
      }
    } else {
      words(lines: 3, summary: false)
    }
  }

  /// `lines` holds for the brief's own sentence. A short headline is always shown whole.
  private func words(lines: Int, summary: Bool) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      eyebrow
        .font(.inter(12, .medium, relativeTo: .caption))
        .lineLimit(1)
        .foregroundStyle(Palette.mutedForeground)
      Text(headline)
        .font(.inter(16, .medium, relativeTo: .body))
        .lineLimit(story.row.card == nil ? lines : nil)
        .multilineTextAlignment(.leading)
        .foregroundStyle(Palette.foreground)
      if summary, let text = story.row.card?.summary {
        Text(text)
          .font(.inter(13.5, relativeTo: .footnote))
          .multilineTextAlignment(.leading)
          .foregroundStyle(Palette.mutedForeground)
      }
    }
  }

  private var eyebrow: Text {
    let place = Text(String(format: "%02d", number)).font(.mono(11, weight: .medium))
    guard let topic = story.row.topic else { return place }
    return Text("\(place) · \(Topic.label(topic, lang: lang))")
  }

  private var headline: String {
    story.row.card?.headline ?? BriefDeck.teaser(story.row.text, maxLength: 120) ?? story.row.text
  }

  private var spoken: String {
    guard showsSummary || card != nil, let summary = story.row.card?.summary else { return headline }
    return "\(headline). \(summary)"
  }
}

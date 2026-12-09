import AIDRKit
import SwiftUI

/// "TRENDING": up to five stories the AI;DR Telegram channel posted as
/// trending in the reader's language, newest first, as small cards that page
/// sideways. TodayPage leaves it out when there are none.
struct TrendingStrip: View {
  let stories: [TodayStory]
  let lang: Lang

  @Environment(AppState.self) private var appState
  @Environment(\.storyOpener) private var opener

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      HStack(spacing: 5) {
        Image(systemName: "flame.fill")
          .font(.system(size: 11, weight: .semibold))
          .foregroundStyle(Palette.accent)
          .accessibilityHidden(true)
        Text(lang == .vi ? "TRENDING" : "TRENDING NOW")
          .font(.mono(11, weight: .semibold))
          .tracking(1.1)
          .foregroundStyle(Palette.mutedForeground)
      }
      .padding(.horizontal, Spacing.lg)
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits(.isHeader)
      ScrollView(.horizontal) {
        HStack(alignment: .top, spacing: Spacing.sm) {
          ForEach(Array(stories.enumerated()), id: \.element.id) { index, story in
            Button {
              open(story)
            } label: {
              card(story)
            }
            .buttonStyle(PressableRowStyle())
            .storyPeek(
              id: story.id, lang: lang, title: story.title,
              imageURL: story.item.imageUrl.flatMap(URL.init(string:)),
              thumbURL: ThumbURL.url(base: ThumbSource.base, itemId: story.id, image: story.item.imageUrl),
              open: { open(story) })
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            .accessibilityIdentifier("trending-row-\(index + 1)")
          }
        }
        .padding(.horizontal, Spacing.lg)
      }
      .scrollIndicators(.hidden)
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("today-trending")
  }

  private func open(_ story: TodayStory) {
    appState.storyIDs = stories.map(\.id)
    opener?.open(.story(id: story.id))
  }

  private func card(_ story: TodayStory) -> some View {
    let shape = RoundedRectangle(cornerRadius: 14, style: .continuous)
    return HStack(alignment: .top, spacing: 10) {
      StoryPicture(
        url: ThumbURL.url(base: ThumbSource.base, itemId: story.id, image: story.item.imageUrl),
        boxAspect: 1, glyph: TopicGlyph.symbol(forCategory: story.item.category), maxPixel: 144, radius: 9
      )
      .frame(width: 44)
      Text(story.title)
        .font(.inter(14, .medium, relativeTo: .subheadline))
        .foregroundStyle(Palette.foreground)
        .lineLimit(3)
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(10)
    .frame(width: 264, alignment: .leading)
    .background(Palette.card, in: shape)
    .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
    .contentShape(shape)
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

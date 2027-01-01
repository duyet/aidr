import AIDRKit
import SwiftUI

struct BriefTopStories: View {
  let stories: [BriefStory]
  let lang: Lang
  let idPrefix: String
  let onOpen: (String) -> Void

  @Environment(\.horizontalSizeClass) private var widthClass

  var body: some View {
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
      Text(lang == .vi ? "Tin chính" : "Top stories")
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
        .padding(.bottom, Spacing.xs)
      ForEach(Array(shown.enumerated()), id: \.element.pageId) { index, story in
        if index > 0 { Rectangle().fill(Palette.border).frame(height: 0.5) }
        BriefTopRow(story: story, number: index + 1, lang: lang, idPrefix: idPrefix, onOpen: onOpen)
      }
    }
  }
}

private struct BriefTopRow: View {
  let story: BriefStory
  let number: Int
  let lang: Lang
  let idPrefix: String
  let onOpen: (String) -> Void

  var body: some View {
    Button { onOpen(story.pageId) } label: {
      HStack(alignment: .top, spacing: Spacing.md) {
        BriefThumb(story: story)
        VStack(alignment: .leading, spacing: 3) {
          eyebrow
            .font(.inter(12, .medium, relativeTo: .caption))
            .lineLimit(1)
            .foregroundStyle(Palette.mutedForeground)
          Text(headline)
            .font(.inter(16, .medium, relativeTo: .body))
            .lineLimit(2)
            .multilineTextAlignment(.leading)
            .foregroundStyle(Palette.foreground)
        }
        .fixedSize(horizontal: false, vertical: true)
        Spacer(minLength: 0)
      }
      .padding(.vertical, 10)
      .contentShape(Rectangle())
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

  private var eyebrow: Text {
    let place = Text(String(format: "%02d", number)).font(.mono(11, weight: .medium))
    guard let topic = story.row.topic else { return place }
    return Text("\(place) · \(Topic.label(topic, lang: lang))")
  }

  private var headline: String {
    BriefDeck.teaser(story.row.text, maxLength: 120) ?? story.row.text
  }
}

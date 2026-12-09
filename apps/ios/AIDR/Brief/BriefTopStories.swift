import AIDRKit
import SwiftUI

/// The day's first stories, each with its picture and a headline. A tap opens
/// that story's page. It shows as many as fit: a short screen or a large text
/// size drops rows from the bottom instead of clipping one.
struct BriefTopStories: View {
  let stories: [BriefStory]
  let lang: Lang
  /// Accessibility identifier prefix, completed with the story's position.
  let idPrefix: String
  let onOpen: (String) -> Void

  var body: some View {
    ViewThatFits(in: .vertical) {
      section(stories.prefix(4))
      section(stories.prefix(3))
      section(stories.prefix(2))
      section(stories.prefix(1))
    }
    .frame(maxWidth: .infinity, alignment: .topLeading)
  }

  private func section(_ shown: ArraySlice<BriefStory>) -> some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(lang == .vi ? "TIN CHÍNH" : "TOP STORIES")
        .font(.mono(11, weight: .semibold))
        .tracking(1.3)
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
  /// Its place among the stories the day still shows, as its own page counts it.
  let number: Int
  let lang: Lang
  let idPrefix: String
  let onOpen: (String) -> Void

  var body: some View {
    Button { onOpen(story.pageId) } label: {
      HStack(alignment: .top, spacing: Spacing.md) {
        BriefThumb(story: story)
        VStack(alignment: .leading, spacing: 3) {
          Text(eyebrow)
            .font(.mono(11, weight: .medium))
            .tracking(0.8)
            .lineLimit(1)
            .foregroundStyle(Palette.mutedForeground)
          Text(headline)
            .font(.inter(16, .medium, relativeTo: .body))
            .lineLimit(2)
            .multilineTextAlignment(.leading)
            .foregroundStyle(Palette.foreground)
        }
        // A row never squeezes its text to fit: ViewThatFits drops a row instead.
        .fixedSize(horizontal: false, vertical: true)
        Spacer(minLength: 0)
      }
      .padding(.vertical, 10)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    // Open does what a tap does: it goes to the story's page.
    .storyPeek(
      id: story.row.itemId, lang: lang, title: headline, imageURL: story.imageURL,
      thumbURL: story.backdropURL(base: ThumbSource.base),
      open: { onOpen(story.pageId) })
    .accessibilityLabel(headline)
    .accessibilityHint(lang == .vi ? "Mở tin này" : "Opens this story")
    .accessibilityIdentifier("\(idPrefix)-\(story.position)")
  }

  /// "01 · ANTHROPIC": its place in the day and its first tag or category.
  private var eyebrow: String {
    let place = String(format: "%02d", number)
    guard let topic = story.row.topic else { return place }
    let locale = Locale(identifier: lang == .vi ? "vi_VN" : "en_US")
    return "\(place) · \(Topic.label(topic, lang: lang).uppercased(with: locale))"
  }

  private var headline: String {
    BriefDeck.teaser(story.row.text, maxLength: 120) ?? story.row.text
  }
}

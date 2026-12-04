import AIDRKit
import SwiftUI

/// Text on the artwork is always white: the pages are dark in every appearance.
/// Keyword colors come from Palette, so the reader's highlight choice applies;
/// the pages force the dark scheme, which is the one they are designed for.
enum BriefInk {
  static let text = Color.white
}

/// One digest bullet on dark paper, under its story image when it has one.
struct BriefStoryPage: View {
  let story: BriefStory
  /// "02/05": counted over the stories the Feed still shows.
  let number: BriefStoryNumber
  let learned: [String]
  let lang: Lang
  let insets: EdgeInsets
  var neighbors: [String] = []

  @Environment(AppState.self) private var appState
  @Environment(\.storyOpener) private var opener

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .center) {
        topicChip
        Spacer()
        Text(String(format: "%02d/%02d", number.position, number.total))
          .font(.mono(12, weight: .medium))
          .tracking(0.8)
          .foregroundStyle(BriefInk.text.opacity(0.85))
          .accessibilityLabel(
            lang == .vi
              ? "Tin \(number.position) trên \(number.total)" : "Story \(number.position) of \(number.total)")
      }
      .padding(.top, insets.top + 28)
      if let url = story.imageURL {
        BriefImageCard(url: url).padding(.top, Spacing.lg)
      }
      Spacer(minLength: Spacing.lg)
      Text(attributed)
        .lineSpacing(4)
        .minimumScaleFactor(0.6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .layoutPriority(1)
      if let id = story.row.itemId {
        HStack(spacing: Spacing.md) {
          Button { open(id) } label: {
            Label(lang == .vi ? "Đọc tiếp" : "Read more", systemImage: "arrow.right")
              .labelStyle(BriefTrailingIconLabelStyle())
              .font(.inter(16, .semibold, relativeTo: .body))
              .foregroundStyle(Palette.signalInk)
              .padding(.horizontal, Spacing.xs)
          }
          .aidrGlassButton(prominent: true)
          .tint(Palette.signal)
          .controlSize(.large)
          .accessibilityIdentifier("brief-read-more")
          Spacer(minLength: 0)
          StoryLikeButton(id: id, lang: lang, onArtwork: true, size: 22, identifier: "brief-like")
            .frame(width: 52, height: 52)
            .aidrGlass(.regularInteractive, in: Circle())
        }
        .padding(.top, Spacing.xl)
      }
      // With no picture above it, the text sits in the middle of the page.
      if story.imageURL == nil { Spacer(minLength: Spacing.lg) }
    }
    .padding(.horizontal, Spacing.xl)
    .padding(.bottom, insets.bottom + Spacing.lg)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background { Color(hex: "#161513").ignoresSafeArea() }
    .environment(\.colorScheme, .dark)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("brief-story-\(story.position)-\(story.imageURL == nil ? "plain" : "image")")
  }

  /// The list goes in before the push: the story screen reads it once, when it opens.
  private func open(_ id: String) {
    guard let opener else {
      assertionFailure("BriefStoryPage needs a StoryOpener from BriefTab")
      return
    }
    appState.storyIDs = neighbors.contains(id) ? neighbors : [id]
    opener.open(.story(id: id))
  }

  @ViewBuilder private var topicChip: some View {
    if let topic = story.row.topic {
      HStack(spacing: 7) {
        Circle()
          .fill(story.row.topicColor.map { Palette.topic($0) } ?? BriefInk.text.opacity(0.6))
          .frame(width: 8, height: 8)
        Text(Topic.label(topic, lang: lang).uppercased())
          .font(.mono(11, weight: .semibold))
          .tracking(1)
          .foregroundStyle(BriefInk.text)
          .lineLimit(1)
      }
      .padding(.horizontal, 12)
      .padding(.vertical, 8)
      .aidrGlass(.regular, in: Capsule())
    }
  }

  /// Longer bullets get a smaller size so a page rarely needs to shrink.
  private var size: CGFloat {
    switch story.row.text.count {
    case ..<170: 30
    case ..<240: 26
    default: 23
    }
  }

  private var attributed: AttributedString {
    var out = AttributedString()
    for segment in Highlight.keywords(story.row.text, tags: story.row.tags, learned: learned) {
      var piece = AttributedString(segment.text)
      switch segment.kind {
      case .num:
        piece.swiftUI.font = .headline(size, .bold, relativeTo: .title)
        piece.swiftUI.foregroundColor = Palette.keywordNumber
      case .entity:
        piece.swiftUI.font = .headline(size, .bold, relativeTo: .title)
        piece.swiftUI.foregroundColor = Palette.keywordEntity
      case nil:
        piece.swiftUI.font = .headline(size, .medium, relativeTo: .title)
        piece.swiftUI.foregroundColor = BriefInk.text
      }
      out += piece
    }
    return out
  }
}

/// "Read more" with the arrow after the words.
struct BriefTrailingIconLabelStyle: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: Spacing.sm) {
      configuration.title
      configuration.icon
    }
  }
}

/// The story image as a framed card in its own proportions. Many sources
/// are text screenshots, so it is never cropped into giant letters.
struct BriefImageCard: View {
  let url: URL

  var body: some View {
    BriefImage(urls: [url], maxPixel: ImagePipeline.card, replacesPlaceholder: true) { image in
      image.resizable().scaledToFit()
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay {
          RoundedRectangle(cornerRadius: 16, style: .continuous)
            .strokeBorder(.white.opacity(0.14), lineWidth: 0.5)
        }
        .shadow(color: .black.opacity(0.4), radius: 16, y: 8)
    } placeholder: {
      RoundedRectangle(cornerRadius: 16, style: .continuous)
        .fill(.white.opacity(0.08))
        .aspectRatio(16.0 / 9.0, contentMode: .fit)
    }
    .frame(maxWidth: .infinity, maxHeight: 240)
    .accessibilityHidden(true)
  }
}

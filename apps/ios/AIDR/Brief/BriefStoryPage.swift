import AIDRKit
import SwiftUI
import UIKit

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
      Spacer(minLength: Spacing.lg)
      // The picture takes the height the text leaves, so no gap opens between
      // them; the spacer above takes only what a 4:5 picture cannot use.
      if let url = story.imageURL {
        BriefImageCard(url: url, backdropURL: story.backdropURL(base: ThumbSource.base))
          .padding(.bottom, Spacing.lg)
          .layoutPriority(0.5)
      }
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
    if let category = story.row.category, !category.isEmpty, lang == .en || Topic.isKnownCategory(category) {
      HStack(spacing: 7) {
        Circle()
          .fill(Palette.topic(Topic.color(forCategory: category)))
          .frame(width: 8, height: 8)
        Text(Topic.label(category, lang: lang).uppercased())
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

/// The story image as a card as wide as the text column that hugs its
/// picture: as tall as the picture's own shape allows, up to what the page
/// leaves, so many text screenshots are shown whole and never cropped into
/// giant letters. Only when the page is too short does the picture sit whole
/// over a small copy of itself. Until the picture arrives the card takes the
/// free height.
struct BriefImageCard: View {
  let url: URL
  /// The small copy behind a whole picture (BriefStory.backdropURL).
  var backdropURL: URL?

  @State private var picture: PipelineImage?
  @State private var backdrop: UIImage?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// The card is cut to the picture's shape, so the picture fills it unless
  /// the page is too short; then it shows whole instead of being cropped.
  private static let fillsUpTo: CGFloat = 1.03

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
    BriefPictureBox(pictureAspect: picture?.aspect) {
      shape.fill(.white.opacity(0.08))
        .overlay {
          if let picture {
            GeometryReader { box in
              PictureLayers(
                picture: picture, boxAspect: box.size.width / max(box.size.height, 1), blur: 0,
                fillsUpTo: Self.fillsUpTo, backdrop: backdrop)
            }
            .transition(.opacity)
          }
        }
        .clipShape(shape)
        .overlay { shape.strokeBorder(.white.opacity(0.14), lineWidth: 0.5) }
        .shadow(color: .black.opacity(0.4), radius: 16, y: 8)
    }
    .task(id: url) { await load() }
    .accessibilityHidden(true)
  }

  private func load() async {
    let pipeline = ImagePipeline.shared
    let smallURL = backdropURL ?? url
    // A prefetched picture is there in the first frame, with no fade.
    if let hit = pipeline.cached(url, maxPixel: ImagePipeline.card) { picture = hit }
    async let small = pipeline.load(smallURL, maxPixel: ImagePipeline.backdrop)
    let loaded = await pipeline.load(url, maxPixel: ImagePipeline.card)
    let copy = await small
    if Task.isCancelled { return }
    withAnimation(reduceMotion || picture != nil ? nil : .easeIn(duration: 0.25)) {
      picture = loaded
      backdrop = copy?.image
    }
  }
}

/// Takes the width it is offered and the height of its picture at that width,
/// capped by the height it is offered and by a 4:5 box: a picture never
/// towers over the text, and a card with no picture yet takes the free height.
/// The spare height goes to whatever flexible space sits above it.
struct BriefPictureBox: Layout {
  /// Width over height of the picture, once it is known.
  var pictureAspect: CGFloat?
  /// Height over width at most.
  var tallest: CGFloat = 5.0 / 4.0

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard let width = proposal.width, width.isFinite else {
      return subviews.first?.sizeThatFits(proposal) ?? .zero
    }
    var height = min(proposal.height ?? width * 9.0 / 16.0, width * tallest)
    if let pictureAspect, pictureAspect > 0 { height = min(height, width / pictureAspect) }
    return CGSize(width: width, height: max(height, 0))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for subview in subviews {
      subview.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
    }
  }
}

import AIDRKit
import SwiftUI
import UIKit

/// Text on the story pages follows the reader's appearance, like every other
/// screen. Only the video page and a full-bleed photo page are always dark, and
/// they force the dark scheme, so this color resolves to white there.
enum BriefInk {
  static var text: Color { Palette.foreground }
}

/// How each story page drew its picture. The first answer for a page stands:
/// a page never changes layout on screen, and the pager reads the same answer
/// to know which pages sit on dark artwork.
@MainActor
enum BriefPictureKinds {
  private static var kinds: [String: BriefPictureKind] = [:]

  /// Decided from the picture already decoded for the page. Not cached yet
  /// counts as a card, which every picture can be.
  static func kind(for story: BriefStory) -> BriefPictureKind {
    if let known = kinds[story.pageId] { return known }
    let kind = decide(story)
    kinds[story.pageId] = kind
    return kind
  }

  private static func decide(_ story: BriefStory) -> BriefPictureKind {
    guard let url = story.imageURL,
      let hit = ImagePipeline.shared.cached(url, maxPixel: ImagePipeline.card), !hit.isBlank
    else { return .card }
    return .of(aspect: hit.aspect, pixelWidth: Int(hit.image.size.width * hit.image.scale))
  }
}

/// One digest bullet on the reader's paper, under its story picture when it
/// has one. A large photo runs full bleed from the top; any other picture is a
/// card at its own shape.
struct BriefStoryPage: View {
  let story: BriefStory
  /// "02 / 05": counted over the stories the Feed still shows.
  let number: BriefStoryNumber
  let learned: [String]
  let lang: Lang
  let insets: EdgeInsets
  var neighbors: [String] = []
  /// Drawing the page into the share image: no buttons, the loaded pictures handed in.
  var snapshot: Snapshot?

  struct Snapshot {
    let picture: PipelineImage?
    let backdrop: UIImage?
  }

  @Environment(AppState.self) private var appState
  @Environment(\.storyOpener) private var opener
  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  /// Where the highlighted keywords of the text were laid out (KeywordSearch).
  @State private var keywordFrames = KeywordFrames()
  @State private var picture: PipelineImage?
  /// The ImagePipeline.backdrop copy, for a picture the card shows whole.
  @State private var backdrop: UIImage?
  /// The picture failed or says nothing (blank): the page is text only.
  @State private var failed = false
  @State private var showingSources = false
  @State private var pageSize: CGSize = .zero
  @State private var sharing = false
  @State private var shareItems: [Any]?
  @Environment(\.displayScale) private var displayScale

  init(
    story: BriefStory, number: BriefStoryNumber, learned: [String], lang: Lang, insets: EdgeInsets,
    neighbors: [String] = [], snapshot: Snapshot? = nil
  ) {
    self.snapshot = snapshot
    self.story = story
    self.number = number
    self.learned = learned
    self.lang = lang
    self.insets = insets
    self.neighbors = neighbors
    // A picture seen before is in the first frame, with no fade.
    let hit = story.imageURL.flatMap { ImagePipeline.shared.cached($0, maxPixel: ImagePipeline.card) }
    _picture = State(initialValue: hit?.isBlank == true ? nil : hit)
    _failed = State(initialValue: hit?.isBlank == true)
    let small = (story.backdropURL(base: ThumbSource.base) ?? story.imageURL).flatMap {
      ImagePipeline.shared.cached($0, maxPixel: ImagePipeline.backdrop)
    }
    _backdrop = State(initialValue: snapshot?.backdrop ?? small?.image)
    if let shot = snapshot?.picture {
      _picture = State(initialValue: shot)
      _failed = State(initialValue: false)
    }
  }

  private var kind: BriefPictureKind { BriefPictureKinds.kind(for: story) }
  /// A card shows while the picture loads and once it is there; never when it failed.
  private var showsCard: Bool { story.imageURL != nil && !failed && kind == .card }
  private var onPhoto: Bool { kind == .photo && picture != nil && !failed }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      header
        .padding(.top, insets.top + 28)
      Spacer(minLength: Spacing.lg)
      if showsCard {
        pictureCard
          .padding(.bottom, Spacing.xs)
        credit
          .padding(.bottom, Spacing.lg)
      } else if onPhoto {
        credit
          .padding(.bottom, Spacing.sm)
      }
      attributed
        .lineSpacing(5)
        .minimumScaleFactor(0.85)
        .reportKeywordFrames(to: keywordFrames)
        .frame(maxWidth: .infinity, alignment: .leading)
        .keywordSearchMenu(keywordFrames, lang: lang)
        .storyPeek(
          id: story.row.itemId, lang: lang, title: story.row.text, imageURL: story.imageURL,
          open: { if let id = story.row.itemId { open(id) } })
        .layoutPriority(1)
      actions
      // With no picture above it, the text sits in the middle of the page.
      if !showsCard && !onPhoto { Spacer(minLength: Spacing.lg) }
    }
    .padding(.horizontal, Spacing.xl)
    .padding(.bottom, insets.bottom + Spacing.lg)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background {
      ZStack(alignment: .top) {
        BriefAmbientBackground(url: story.backdropURL(base: ThumbSource.base) ?? story.imageURL)
        if onPhoto, let picture { photoLayer(picture) }
      }
    }
    // A full-bleed photo page is dark in every appearance, like the video page.
    .environment(\.colorScheme, kind == .photo ? .dark : scheme)
    .task(id: story.imageURL) { await load() }
    .onGeometryChange(for: CGSize.self, of: { $0.size }, action: { pageSize = $0 })
    .sheet(isPresented: Binding(get: { shareItems != nil }, set: { if !$0 { shareItems = nil } })) {
      ActivitySheet(items: shareItems ?? [])
        .presentationDetents([.medium, .large])
    }
    .sheet(isPresented: $showingSources) {
      // The reader's own appearance, also over a page that is dark for its photo.
      StorySourcesSheet(main: story.sources, more: story.moreSources, lang: lang)
        .environment(\.colorScheme, scheme)
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("brief-story-\(story.position)-\(story.imageURL == nil ? "plain" : "image")")
  }

  // MARK: Parts

  /// "● Regulation · [mark] The Verge · 22h" and "02 / 14".
  private var header: some View {
    HStack(alignment: .firstTextBaseline, spacing: Spacing.sm) {
      MetaLine(meta: story.metaParts(lang: lang, now: .now), size: 13, weight: .medium, ink: secondaryInk)
      Spacer(minLength: Spacing.sm)
      // Here, ahead of its rank, because of the reader's interests.
      if story.forYou {
        Text(lang == .vi ? "Dành cho bạn" : "For you")
          .font(.inter(12, .semibold, relativeTo: .caption))
          .foregroundStyle(kind == .photo ? Color.white : Palette.accent)
          .lineLimit(1)
          .fixedSize()
          .accessibilityIdentifier("brief-for-you")
      }
      Text(String(format: "%02d / %02d", number.position, number.total))
        .font(.mono(12, weight: .medium))
        .foregroundStyle(secondaryInk)
        .accessibilityLabel(
          lang == .vi
            ? "Tin \(number.position) trên \(number.total)" : "Story \(number.position) of \(number.total)")
    }
  }

  /// Muted on the paper, a soft white on a photo.
  private var secondaryInk: Color { kind == .photo ? Color.white.opacity(0.85) : Palette.mutedForeground }

  /// "Image: host", under the picture, at the right.
  @ViewBuilder private var credit: some View {
    if let host = story.imageHost {
      Text(lang == .vi ? "Ảnh: \(host)" : "Image: \(host)")
        .font(.inter(11, .regular, relativeTo: .caption2))
        .foregroundStyle(secondaryInk)
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .accessibilityIdentifier("brief-image-credit")
    }
  }

  /// The picture at its own shape (1.91:1 to 4:5); a topic-tinted tile while it loads.
  private var pictureCard: some View {
    let aspect = BriefPictureKind.cardAspect(for: picture?.aspect ?? 16.0 / 9.0)
    let shape = RoundedRectangle(cornerRadius: Radius.picture, style: .continuous)
    return Color.clear
      .aspectRatio(aspect, contentMode: .fit)
      .frame(maxWidth: .infinity)
      .overlay {
        Group {
          if let picture {
            PictureLayers(
              picture: picture, boxAspect: aspect, blur: 0, fillsUpTo: Self.fillsUpTo, backdrop: backdrop,
              feather: true)
          } else {
            TopicPlaceholder(
              glyph: TopicGlyph.symbol(forCategory: story.row.category), glyphSize: 44,
              topic: story.row.topicColor)
          }
        }
        .readerImageFilter()
      }
      .clipShape(shape)
      .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
      .shadow(color: .black.opacity(scheme == .dark ? 0.4 : 0.12), radius: 16, y: 8)
      .storyZoomSource(id: story.row.itemId ?? story.pageId)
      .storyPeek(
        id: story.row.itemId, lang: lang, title: story.row.text, imageURL: story.imageURL,
        open: { if let id = story.row.itemId { open(id) } }
      )
      .layoutPriority(0)
      .accessibilityHidden(true)
  }

  /// The photo under the status bar for about 55% of the page, melting into
  /// the page color at its foot; a soft scrim keeps the top line legible.
  private func photoLayer(_ picture: PipelineImage) -> some View {
    GeometryReader { page in
      let height = page.size.height * Self.photoShare
      Image(uiImage: picture.image)
        .resizable()
        .scaledToFill()
        .frame(width: page.size.width, height: height)
        .clipped()
        .readerImageFilter()
        .overlay(alignment: .top) {
          LinearGradient(colors: [.black.opacity(0.4), .clear], startPoint: .top, endPoint: .bottom)
            .frame(height: insets.top + 80)
        }
        .mask {
          LinearGradient(
            stops: [.init(color: .black, location: 0), .init(color: .black, location: 0.55), .init(color: .clear, location: 1)],
            startPoint: .top, endPoint: .bottom)
        }
        .storyZoomSource(id: story.row.itemId ?? story.pageId)
    }
    .accessibilityHidden(true)
  }

  @ViewBuilder private var actions: some View {
    if let id = story.row.itemId {
      VStack(alignment: .leading, spacing: Spacing.md) {
        if sourceCount > 0 {
          SourcesCapsule(
            marks: sourceMarks, count: sourceCount, lang: lang, identifier: "brief-sources-button",
            action: { showingSources = true })
        }
        if snapshot == nil { actionRow(id) }
      }
      .padding(.top, Spacing.xl)
    }
  }

  /// The cited story's sources, as its sources sheet lists them.
  private var sourceCount: Int { story.sources.count + story.moreSources.count }

  /// Up to three publishers, the article's first.
  private var sourceMarks: [SourceMark] {
    var seen = Set<String>()
    return (story.sources + story.moreSources)
      .compactMap { SourceMarks.mark(host: $0.host) }
      .filter { seen.insert($0.id).inserted }
      .prefix(3)
      .map { $0 }
  }

  private func actionRow(_ id: String) -> some View {
    HStack(spacing: Spacing.md) {
      Button { open(id) } label: {
        Label(lang == .vi ? "Đọc bài viết" : "Read the story", systemImage: "chevron.right")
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
      StoryLikeButton(id: id, lang: lang, onArtwork: kind == .photo, size: 22, identifier: "brief-like")
        .frame(width: 52, height: 52)
        .aidrGlass(.regularInteractive, in: Circle())
      if story.shareURL(lang: lang) != nil {
        Button { sharePage() } label: {
          Image(systemName: "square.and.arrow.up")
            .font(.system(size: 20, weight: .semibold))
            .foregroundStyle(BriefInk.text)
            .frame(width: 52, height: 52)
            .opacity(sharing ? 0.4 : 1)
        }
        .disabled(sharing)
        .aidrGlass(.regularInteractive, in: Circle())
        .accessibilityLabel(lang == .vi ? "Chia sẻ tin" : "Share story")
        .accessibilityIdentifier("brief-share-story")
      }
    }
  }

  /// The page as the reader sees it, plus its link. Drawn after the tap's
  /// next turn so the button answers first; the sheet opens once it is ready.
  private func sharePage() {
    guard let url = story.shareURL(lang: lang), pageSize.width > 0 else { return }
    sharing = true
    track(.share(.image))
    Task { @MainActor in
      await Task.yield()
      let shot = BriefStoryPage(
        story: story, number: number, learned: learned, lang: lang, insets: insets,
        neighbors: neighbors, snapshot: Snapshot(picture: picture, backdrop: backdrop))
        .environment(appState)
        .environment(\.colorScheme, scheme)
        .environment(\.accessibilityReduceMotion, true)
      let image = PageSnapshot.render(shot, size: pageSize, scale: displayScale)
      shareItems = [image as Any, url].compactMap { $0 }
      sharing = false
    }
  }

  // MARK: Loading

  /// A picture fills the card only when that crops at most about 9% a side.
  private static let fillsUpTo: CGFloat = 1.2
  /// How much of a full-bleed photo page the photo covers.
  private static let photoShare: CGFloat = 0.55

  private func load() async {
    guard let url = story.imageURL else { return }
    let pipeline = ImagePipeline.shared
    let smallURL = story.backdropURL(base: ThumbSource.base) ?? url
    async let small = pipeline.load(smallURL, maxPixel: ImagePipeline.backdrop)
    let loaded = await pipeline.load(url, maxPixel: ImagePipeline.card)
    let copy = await small
    if Task.isCancelled { return }
    guard let loaded, !loaded.isBlank else {
      picture = nil
      failed = true
      return
    }
    // A page built from the memory cache already shows both copies: setting
    // them again would only run its body a second time.
    if picture?.image === loaded.image, backdrop === copy?.image, !failed { return }
    withAnimation(reduceMotion || picture != nil ? nil : .easeIn(duration: 0.25)) {
      picture = loaded
      backdrop = copy?.image
      failed = false
    }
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

  /// Longer bullets get a smaller size so a page rarely needs to shrink.
  private var size: CGFloat { story.row.text.count > 240 ? 19 : 22 }

  /// The bullet with its figures and names picked out. Each name's run
  /// carries a KeywordRun, so a long press on it can offer a search; with
  /// highlights off no name is picked out, so none is marked.
  private var attributed: Text {
    let marked = ReaderStyle.current.effectiveHighlight != .none
    var out = Text(verbatim: "")
    for segment in Highlight.keywords(story.row.text, tags: story.row.tags, learned: learned) {
      var piece = AttributedString(segment.text)
      let run: Text
      switch segment.kind {
      case .num:
        piece.swiftUI.font = .headline(size, .bold, relativeTo: .title3)
        piece.swiftUI.foregroundColor = Palette.keywordNumber
        run = Text(piece)
      case .entity:
        piece.swiftUI.font = .headline(size, .bold, relativeTo: .title3)
        piece.swiftUI.foregroundColor = Palette.keyword(segment.text)
        run = marked ? Text(piece).customAttribute(KeywordRun(text: segment.text)) : Text(piece)
      case nil:
        piece.swiftUI.font = .headline(size, .medium, relativeTo: .title3)
        piece.swiftUI.foregroundColor = BriefInk.text
        run = Text(piece)
      }
      out = Text("\(out)\(run)")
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

import AIDRKit
import SwiftUI
import UIKit

enum BriefInk {
  static var text: Color { Palette.foreground }
}

@MainActor
enum BriefPictureKinds {
  private static var kinds: [String: BriefPictureKind] = [:]

  static func kind(for story: BriefStory) -> BriefPictureKind {
    if let known = kinds[story.pageId] { return known }
    let kind = decide(story)
    kinds[story.pageId] = kind
    return kind
  }

  /// The page is dark and the bars over it turn light.
  static func isArtwork(_ page: BriefPage?) -> Bool {
    switch page {
    case .video: true
    case .story(let story): kind(for: story) == .photo
    default: false
    }
  }

  private static func decide(_ story: BriefStory) -> BriefPictureKind {
    guard let url = story.imageURL,
      let hit = ImagePipeline.shared.cached(url, maxPixel: ImagePipeline.card), !hit.isBlank
    else { return .card }
    return .of(aspect: hit.aspect, pixelWidth: Int(hit.image.size.width * hit.image.scale))
  }
}

struct BriefStoryPage: View {
  let story: BriefStory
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
  @State private var keywordFrames = KeywordFrames()
  @State private var picture: PipelineImage?
  @State private var backdrop: UIImage?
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
  private var showsCard: Bool { story.imageURL != nil && !failed && kind == .card }
  private var onPhoto: Bool { kind == .photo && picture != nil && !failed }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      header
        .padding(.top, insets.top + 28)
      if showsCard {
        pictureCard
          .padding(.top, Spacing.lg)
          .padding(.bottom, Spacing.xs)
        credit
          .padding(.bottom, Spacing.lg)
      } else {
        Spacer(minLength: Spacing.lg)
        if onPhoto {
          credit
            .padding(.bottom, Spacing.sm)
        }
      }
      words
        .storyPeek(
          id: story.row.itemId, lang: lang, title: story.row.headline, imageURL: story.imageURL,
          open: { if let id = story.row.itemId { open(id) } })
        .layoutPriority(1)
      if let card = story.row.card, !card.facts.isEmpty {
        BriefPageFacts(facts: card.facts, quiet: secondaryInk, reserve: showsCard ? 80 : onPhoto ? 160 : 0)
          .layoutPriority(0.5)
      }
      if showsCard { Spacer(minLength: 0) }
      actions
      if !showsCard && !onPhoto { Spacer(minLength: Spacing.lg) }
    }
    .padding(.horizontal, Spacing.xl)
    .padding(.bottom, insets.bottom + Spacing.lg)
    .aidrReadingColumn(fills: true)
    .padding(.leading, insets.leading)
    .padding(.trailing, insets.trailing)
    // After the column: the colour fills the page, and only the text keeps the column.
    .background {
      ZStack(alignment: .top) {
        BriefAmbientBackground(url: story.backdropURL(base: ThumbSource.base) ?? story.imageURL)
        if onPhoto, let picture { photoLayer(picture) }
      }
    }
    .environment(\.colorScheme, kind == .photo ? .dark : scheme)
    .task(id: story.imageURL) { await load() }
    .onGeometryChange(for: CGSize.self, of: { $0.size }, action: { pageSize = $0 })
    .sheet(isPresented: Binding(get: { shareItems != nil }, set: { if !$0 { shareItems = nil } })) {
      ActivitySheet(items: shareItems ?? [])
        .aidrSheet(compact: [.medium, .large])
    }
    .sheet(isPresented: $showingSources) {
      StorySourcesSheet(main: story.sources, more: story.moreSources, lang: lang)
        .environment(\.colorScheme, scheme)
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("brief-story-\(story.position)-\(story.imageURL == nil ? "plain" : "image")")
  }

  // MARK: Parts

  private var header: some View {
    HStack(alignment: .firstTextBaseline, spacing: Spacing.sm) {
      MetaLine(meta: story.metaParts(lang: lang, now: .now), size: 13, weight: .medium, ink: secondaryInk)
      Spacer(minLength: Spacing.sm)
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

  private var secondaryInk: Color { kind == .photo ? Color.white.opacity(0.85) : Palette.mutedForeground }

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
      .storyZoomSource(id: story.row.itemId ?? story.pageId)
      .storyPeek(
        id: story.row.itemId, lang: lang, title: story.row.headline, imageURL: story.imageURL,
        open: { if let id = story.row.itemId { open(id) } }
      )
      .layoutPriority(0)
      .accessibilityHidden(true)
  }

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

  private var sourceCount: Int { story.sources.count + story.moreSources.count }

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
      StoryLikeButton(
        id: id, lang: lang, voteNet: story.voteNet, onArtwork: kind == .photo, size: 22,
        showsZero: false, identifier: "brief-like"
      )
      .padding(.horizontal, 10)
      .frame(minWidth: 52, minHeight: 52)
      .fixedSize()
      .aidrGlass(.regularInteractive, in: Capsule())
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
    // The strip under an iPad sidebar is not part of the page a reader shares.
    let edges = EdgeInsets(top: insets.top, leading: 0, bottom: insets.bottom, trailing: 0)
    let size = CGSize(width: pageSize.width - insets.leading - insets.trailing, height: pageSize.height)
    Task { @MainActor in
      await Task.yield()
      let shot = BriefStoryPage(
        story: story, number: number, learned: learned, lang: lang, insets: edges,
        neighbors: neighbors, snapshot: Snapshot(picture: picture, backdrop: backdrop))
        .environment(appState)
        .environment(\.colorScheme, scheme)
      let image = PageSnapshot.render(shot, size: size, scale: displayScale)
      shareItems = image.map { [$0, url] as [Any] } ?? [url]
      sharing = false
    }
  }

  // MARK: Loading

  private static let fillsUpTo: CGFloat = 1.2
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
    if picture?.image === loaded.image, backdrop === copy?.image, !failed { return }
    withAnimation(reduceMotion || picture != nil ? nil : .easeIn(duration: 0.25)) {
      picture = loaded
      backdrop = copy?.image
      failed = false
    }
  }

  private func open(_ id: String) {
    guard let opener else {
      assertionFailure("BriefStoryPage needs a StoryOpener from BriefTab")
      return
    }
    appState.storyIDs = neighbors.contains(id) ? neighbors : [id]
    opener.open(.story(id: id))
  }

  private var size: CGFloat { story.row.text.count > 240 ? 19 : 22 }

  @ViewBuilder private var words: some View {
    if let card = story.row.card {
      BriefCardText(card: card, tags: story.row.tags, learned: learned, lang: lang)
    } else {
      Self.text(
        story.row.text, tags: story.row.tags, learned: learned,
        plain: .headline(size, .medium, relativeTo: .title3), strong: .headline(size, .bold, relativeTo: .title3)
      )
      .lineSpacing(5)
      .minimumScaleFactor(0.85)
      .reportKeywordFrames(to: keywordFrames)
      .frame(maxWidth: .infinity, alignment: .leading)
      .keywordSearchMenu(keywordFrames, lang: lang)
    }
  }

  static func text(_ words: String, tags: [String], learned: [String], plain: Font, strong: Font) -> Text {
    let marked = ReaderStyle.current.effectiveHighlight != .none
    var out = Text(verbatim: "")
    for segment in Highlight.keywords(words, tags: tags, learned: learned) {
      var piece = AttributedString(segment.text)
      let run: Text
      switch segment.kind {
      case .num:
        piece.swiftUI.font = strong
        piece.swiftUI.foregroundColor = Palette.keywordNumber
        run = Text(piece)
      case .entity:
        piece.swiftUI.font = strong
        piece.swiftUI.foregroundColor = Palette.keyword(segment.text)
        run = marked ? Text(piece).customAttribute(KeywordRun(text: segment.text)) : Text(piece)
      case nil:
        piece.swiftUI.font = plain
        piece.swiftUI.foregroundColor = BriefInk.text
        run = Text(piece)
      }
      out = Text("\(out)\(run)")
    }
    return out
  }
}

struct BriefTrailingIconLabelStyle: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: Spacing.sm) {
      configuration.title
      configuration.icon
    }
  }
}

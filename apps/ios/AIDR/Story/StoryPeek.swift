import AIDRKit
import SwiftUI
import UIKit

extension View {
  /// Long press on a story: its picture, headline and first summary paragraph,
  /// over Open, Like, Share and Copy link. `title` and `thumbURL` are what the
  /// row already shows, so the preview has them in its first frame. With no
  /// `id` the view is left as it is; with no `open` the menu has no Open.
  func storyPeek(
    id: String?, lang: Lang, title: String, imageURL: URL? = nil, thumbURL: URL? = nil,
    open: (@MainActor () -> Void)? = nil
  ) -> some View {
    modifier(StoryPeek(id: id, lang: lang, title: title, imageURL: imageURL, thumbURL: thumbURL, open: open))
  }
}

private struct StoryPeek: ViewModifier {
  let id: String?
  let lang: Lang
  let title: String
  let imageURL: URL?
  let thumbURL: URL?
  let open: (@MainActor () -> Void)?

  @Environment(AppState.self) private var appState

  func body(content: Content) -> some View {
    if let id {
      content.contextMenu {
        menu(id)
      } preview: {
        StoryPeekCard(id: id, lang: lang, seedTitle: title, seedImage: imageURL, thumbURL: thumbURL)
      }
    } else {
      content
    }
  }

  @ViewBuilder private func menu(_ id: String) -> some View {
    let liked = ReadingMarks.shared.isLiked(id)
    if let open {
      Button(action: open) {
        Label(lang == .vi ? "Mở" : "Open", systemImage: "arrow.up.right")
      }
    }
    Button {
      ReadingMarks.shared.toggleLike(id)
    } label: {
      Label(
        liked ? (lang == .vi ? "Bỏ thích" : "Unlike") : (lang == .vi ? "Thích" : "Like"),
        systemImage: liked ? "heart.slash" : "heart")
    }
    // The first keyword comes from the saved copy, so the menu does not wait for the story to load.
    if let keyword = ContentClient.live.cachedStory(id)?.value.tags.first {
      Button {
        appState.searchRequest = SearchRequest(query: "#\(keyword)")
      } label: {
        Label(lang == .vi ? "Tìm “\(keyword)”" : "Search “\(keyword)”", systemImage: "magnifyingglass")
      }
      .accessibilityIdentifier("story-peek-search")
    }
    if let url = link(id) {
      ShareLink(item: url, subject: Text(title), message: Text(title), preview: SharePreview(title)) {
        Label(lang == .vi ? "Chia sẻ" : "Share", systemImage: "square.and.arrow.up")
      }
      Button {
        UIPasteboard.general.url = url
        track(.share(.link))
      } label: {
        Label(lang == .vi ? "Chép liên kết" : "Copy link", systemImage: "link")
      }
    }
  }

  /// The same tagged permalink the story screen shares. It needs only the id,
  /// so the menu does not wait for the story to load.
  private func link(_ id: String) -> URL? {
    guard let data = try? JSONEncoder().encode(["id": id]),
      let item = try? JSONDecoder().decode(Item.self, from: data)
    else { return nil }
    return StoryShare.link(item, lang: lang, slot: "link")
  }
}

/// A fixed size: the system sizes a preview once, before the story has loaded.
private struct StoryPeekCard: View {
  let id: String
  let lang: Lang
  let seedTitle: String
  let seedImage: URL?
  let thumbURL: URL?

  @State private var item: Item?

  var body: some View {
    let picture = StoryDetail.safeURL(item?.imageUrl) ?? seedImage
    VStack(alignment: .leading, spacing: Spacing.md) {
      if picture != nil || thumbURL != nil {
        StoryPeekPicture(url: picture, thumbURL: thumbURL, category: item?.category)
      }
      Text(headline)
        .font(.headline(20, .semibold, relativeTo: .headline))
        .foregroundStyle(Palette.foreground)
        .lineLimit(4)
      // This language's summary only: VI and EN never fill in for each other.
      if let summary = item.flatMap({ StoryDetail.summary($0, lang: lang).first }) {
        Text(summary)
          .font(.inter(14, relativeTo: .subheadline))
          .lineSpacing(3)
          .foregroundStyle(Palette.mutedForeground)
      }
    }
    .padding(Spacing.lg)
    .frame(width: 340, height: 420, alignment: .topLeading)
    .clipped()
    .background(Palette.background)
    .task { await load() }
  }

  /// The story's own headline in this language, else what the row showed.
  private var headline: String {
    guard let own = item.flatMap({ StoryDetail.headline($0, lang: lang) }), !own.isOriginal else { return seedTitle }
    return own.text
  }

  /// The saved copy first, then the server's when the saved one is stale.
  private func load() async {
    let content = ContentClient.live
    if let cached = content.cachedStory(id) {
      item = cached.value
    } else {
      item = await content.savedFeed()?.value.itemsById[id]
    }
    if let loaded = try? await content.story(id) { item = loaded.value }
  }
}

/// Whatever size of the picture a row already decoded, at once; the full one
/// replaces it when it arrives.
private struct StoryPeekPicture: View {
  let url: URL?
  let thumbURL: URL?
  let category: String?

  @State private var loaded: PipelineImage?

  /// The sizes the lists decode at, largest first.
  private static let sizes = [ImagePipeline.card, 900, 720, 480, 420, ImagePipeline.row, 144]

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: Radius.picture, style: .continuous)
    Color.clear
      .aspectRatio(16.0 / 9.0, contentMode: .fit)
      .overlay {
        Group {
          if let picture = loaded ?? cached, !picture.isBlank {
            PictureLayers(picture: picture, boxAspect: 16.0 / 9.0)
          } else {
            TopicPlaceholder(glyph: TopicGlyph.symbol(forCategory: category))
          }
        }
        .readerImageFilter()
      }
      .clipShape(shape)
      .task(id: url) {
        guard let url, let full = await ImagePipeline.shared.load(url, maxPixel: ImagePipeline.card) else { return }
        loaded = full
      }
      .accessibilityHidden(true)
  }

  private var cached: PipelineImage? {
    for candidate in [url, thumbURL].compactMap({ $0 }) {
      for size in Self.sizes {
        if let hit = ImagePipeline.shared.cached(candidate, maxPixel: size) { return hit }
      }
    }
    return nil
  }
}

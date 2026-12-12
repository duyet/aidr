import AIDRKit
import SwiftUI
import UIKit

extension View {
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

  private func link(_ id: String) -> URL? {
    guard let data = try? JSONEncoder().encode(["id": id]),
      let item = try? JSONDecoder().decode(Item.self, from: data)
    else { return nil }
    return StoryShare.link(item, lang: lang, slot: "link")
  }
}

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

  private var headline: String {
    guard let own = item.flatMap({ StoryDetail.headline($0, lang: lang) }), !own.isOriginal else { return seedTitle }
    return own.text
  }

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

private struct StoryPeekPicture: View {
  let url: URL?
  let thumbURL: URL?
  let category: String?

  @State private var loaded: PipelineImage?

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

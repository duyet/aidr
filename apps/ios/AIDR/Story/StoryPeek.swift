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
  @Environment(\.storyOpener) private var opener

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
        if let opener {
          opener.open(.search(query: "#\(keyword)"))
        } else {
          appState.searchRequest = SearchRequest(query: "#\(keyword)")
        }
      } label: {
        Label(lang == .vi ? "Tìm “\(keyword)”" : "Search “\(keyword)”", systemImage: "magnifyingglass")
      }
      .accessibilityIdentifier("story-peek-search")
    }
    let url = StoryShare.link(id: id, lang: lang, slot: "link")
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

/// The preview under a long press is one compact card, not the row blown up: a small picture, the headline and the
/// source. It must come up fast on a tall row with a large picture (a paper page), so it loads only the row-sized
/// picture, whose backdrop `StoryPicture` already caches, and never the story over the network.
private struct StoryPeekCard: View {
  let id: String
  let lang: Lang
  let seedTitle: String
  let seedImage: URL?
  let thumbURL: URL?

  @Environment(\.dynamicTypeSize) private var typeSize
  @State private var item: Item?

  var body: some View {
    let large = typeSize.isAccessibilitySize
    let picture = thumbURL ?? seedImage ?? StoryDetail.safeURL(item?.imageUrl)
    HStack(alignment: .top, spacing: Spacing.md) {
      if picture != nil, !large {
        StoryPicture(
          url: picture, boxAspect: 1, glyph: TopicGlyph.symbol(forCategory: item?.category),
          maxPixel: ImagePipeline.row, radius: Radius.picture
        )
        .frame(width: 96)
      }
      VStack(alignment: .leading, spacing: Spacing.sm) {
        Text(headline)
          .font(.headline(17, .semibold, relativeTo: .headline))
          .foregroundStyle(Palette.foreground)
          .lineLimit(large ? nil : 4)
        if let item {
          MetaLine(meta: TodayFormat.rowMetaParts(item, now: .now, lang: lang)) {}
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(Spacing.lg)
    .frame(width: 340, alignment: .topLeading)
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
  }
}

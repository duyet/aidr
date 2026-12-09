import AIDRKit
import SwiftUI
import UIKit

/// The bottom bar of a story: Read original (prominent), like, the sources with
/// their count, Share (one tap: the story link with its title) and a "more"
/// menu that holds the story's page on aidr.today, the AI;DR text, the image
/// card and a way to suggest a story. `lang` is the reader's language for the
/// labels; `textLang` is the column on screen, which the link and the copy carry.
/// Sits in one bottom-bar toolbar item of the page on screen.
struct StoryActions: View {
  let item: Item
  let lang: Lang
  let textLang: Lang
  let headline: String
  /// Rows in the sources sheet; no button when there are none.
  let sourceCount: Int
  let readSource: () -> Void
  /// The story's page on aidr.today, in the "more" menu.
  let readPage: () -> Void
  let showSources: () -> Void
  let shareImage: () -> Void
  let suggest: () -> Void

  @State private var copied = false

  var body: some View {
    HStack(spacing: Spacing.xs) {
      originalButton
      Spacer(minLength: 0)
      if copied {
        Image(systemName: "checkmark")
          .foregroundStyle(Palette.mutedForeground)
          .transition(.opacity)
          .accessibilityLabel(lang == .vi ? "Đã chép" : "Copied")
          .accessibilityIdentifier("story-copied")
      }
      StoryLikeButton(id: item.id, lang: lang, voteNet: item.voteNet, identifier: "story-like")
      if sourceCount > 0 { sourcesButton }
      shareButton
      moreMenu
    }
    .animation(Motion.spring, value: copied)
    .task(id: copied) {
      guard copied else { return }
      try? await Task.sleep(for: .seconds(1.8))
      copied = false
    }
    .sensoryFeedback(.success, trigger: copied) { _, now in now }
  }

  private var originalButton: some View {
    Button(action: readSource) {
      HStack(spacing: 4) {
        Text(lang == .vi ? "Đọc bài gốc" : "Read original")
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        Image(systemName: "arrow.up.right").font(.system(size: 10, weight: .bold))
      }
      .font(.inter(14, .semibold, relativeTo: .footnote))
      .padding(.horizontal, Spacing.xs)
    }
    .aidrGlassButton(prominent: true)
    .tint(Palette.accent)
    .accessibilityLabel(lang == .vi ? "Đọc bài gốc trên \(sourceHost)" : "Read the original on \(sourceHost)")
    .accessibilityIdentifier("story-read-source")
  }

  /// The publisher of the article ("theguardian.com"), the label of the one-tap
  /// link. A story with no usable article link falls back to its own page.
  private var sourceHost: String {
    StoryDetail.publisherHost(StoryDetail.safeURL(item.url)) ?? "aidr.today"
  }

  /// "5 sources", "1 source", "5 nguồn".
  private var sourcesLabel: String {
    lang == .vi ? "\(sourceCount) nguồn" : "\(sourceCount) \(sourceCount == 1 ? "source" : "sources")"
  }

  /// The list icon with the count as a badge; the label says "2 sources".
  private var sourcesButton: some View {
    Button(action: showSources) {
      Image(systemName: "list.bullet")
        .font(.system(size: 16, weight: .semibold))
        .foregroundStyle(Palette.foreground)
        .frame(minWidth: 36, minHeight: 44)
        .overlay(alignment: .topTrailing) {
          Text("\(sourceCount)")
            .font(.inter(10, .bold, relativeTo: .caption2))
            .foregroundStyle(Palette.background)
            .padding(.horizontal, 5)
            .frame(minWidth: 16, minHeight: 16)
            .background(Palette.accent, in: Capsule())
            .offset(x: 2, y: 4)
        }
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(sourcesLabel)
    .accessibilityIdentifier("story-sources-button")
  }

  /// The aidr.today link in the column on screen, with the headline as the
  /// subject and the message, straight to the system share sheet.
  private var shareButton: some View {
    ShareLink(
      item: StoryShare.link(item, lang: textLang, slot: "link"),
      subject: Text(headline), message: Text(headline), preview: SharePreview(headline)
    ) {
      Image(systemName: "square.and.arrow.up")
        .font(.system(size: 16, weight: .semibold))
        .foregroundStyle(Palette.foreground)
        .frame(minWidth: 36, minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    // ShareLink reports no tap, so count the tap itself.
    .simultaneousGesture(TapGesture().onEnded { track(.share(.link)) })
    .accessibilityLabel(lang == .vi ? "Chia sẻ liên kết" : "Share link")
    .accessibilityIdentifier("story-share")
  }

  private var moreMenu: some View {
    Menu {
      Button(action: readPage) {
        Label(lang == .vi ? "Mở trên aidr.today" : "Open on aidr.today", systemImage: "arrow.up.right")
      }
      .accessibilityIdentifier("story-read-page")
      Button {
        UIPasteboard.general.string = StoryShare.copyText(item, lang: textLang)
        copied = true
        track(.share(.text))
      } label: {
        Label(lang == .vi ? "Chép AI;DR" : "Copy AI;DR", systemImage: "doc.on.doc")
      }
      .accessibilityIdentifier("story-copy")
      Button(action: shareImage) {
        Label(lang == .vi ? "Chia sẻ ảnh" : "Share as image", systemImage: "photo.on.rectangle.angled")
      }
      .accessibilityIdentifier("story-share-image")
      Divider()
      Button(action: suggest) {
        Label(lang == .vi ? "Gợi ý tin" : "Suggest a story", systemImage: "plus.bubble")
      }
      .accessibilityIdentifier("story-suggest")
    } label: {
      Image(systemName: "ellipsis")
        .font(.system(size: 16, weight: .semibold))
        .foregroundStyle(Palette.foreground)
        .frame(minWidth: 36, minHeight: 44)
        .contentShape(Rectangle())
    }
    .accessibilityLabel(lang == .vi ? "Thêm" : "More")
    .accessibilityIdentifier("story-share-menu")
  }
}

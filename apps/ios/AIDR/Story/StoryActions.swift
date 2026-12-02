import AIDRKit
import SwiftUI
import UIKit

/// One quiet line under the summary: a link that opens the story on
/// aidr.today, the sources, and a Share menu that holds the link, the AI;DR
/// text and the image card. `lang` is the reader's language for the labels;
/// `textLang` is the column on screen, which the link and the copy carry.
struct StoryActions: View {
  let item: Item
  let lang: Lang
  let textLang: Lang
  let headline: String
  /// Rows in the sources sheet; no button when there are none.
  let sourceCount: Int
  let readSource: () -> Void
  let showSources: () -> Void
  let shareImage: () -> Void

  @State private var copied = false

  var body: some View {
    HStack(spacing: Spacing.lg) {
      Button(action: readSource) {
        HStack(spacing: 4) {
          Text("aidr.today")
          Image(systemName: "arrow.up.right").font(.system(size: 10, weight: .bold))
        }
        .foregroundStyle(Palette.accent)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(lang == .vi ? "Mở tin trên aidr.today" : "Open this story on aidr.today")
      .accessibilityIdentifier("story-read-source")
      if copied {
        Label(lang == .vi ? "Đã chép" : "Copied", systemImage: "checkmark")
          .foregroundStyle(Palette.mutedForeground)
          .transition(.opacity)
          .accessibilityIdentifier("story-copied")
      }
      Spacer(minLength: 0)
      if sourceCount > 0 { sourcesButton }
      shareMenu
    }
    .font(.inter(13.5, .medium, relativeTo: .footnote))
    .animation(Motion.spring, value: copied)
    .task(id: copied) {
      guard copied else { return }
      try? await Task.sleep(for: .seconds(1.8))
      copied = false
    }
    .sensoryFeedback(.success, trigger: copied) { _, now in now }
  }

  /// "5 sources", "1 source", "5 nguồn".
  private var sourcesLabel: String {
    lang == .vi ? "\(sourceCount) nguồn" : "\(sourceCount) \(sourceCount == 1 ? "source" : "sources")"
  }

  private var sourcesButton: some View {
    Button(action: showSources) {
      HStack(spacing: 5) {
        Image(systemName: "list.bullet").font(.system(size: 13, weight: .semibold))
        Text(sourcesLabel)
      }
      .foregroundStyle(Palette.foreground)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(sourcesLabel)
    .accessibilityIdentifier("story-sources-button")
  }

  private var shareMenu: some View {
    Menu {
      ShareLink(
        item: StoryShare.link(item, lang: textLang, slot: "link"), preview: SharePreview(headline)
      ) {
        Label(lang == .vi ? "Chia sẻ liên kết" : "Share link", systemImage: "link")
      }
      .accessibilityIdentifier("story-share")
      Button {
        UIPasteboard.general.string = StoryShare.copyText(item, lang: textLang)
        copied = true
      } label: {
        Label(lang == .vi ? "Chép AI;DR" : "Copy AI;DR", systemImage: "doc.on.doc")
      }
      .accessibilityIdentifier("story-copy")
      Button(action: shareImage) {
        Label(lang == .vi ? "Chia sẻ ảnh" : "Share as image", systemImage: "photo.on.rectangle.angled")
      }
      .accessibilityIdentifier("story-share-image")
    } label: {
      HStack(spacing: 5) {
        Image(systemName: "square.and.arrow.up").font(.system(size: 13, weight: .semibold))
        Text(lang == .vi ? "Chia sẻ" : "Share")
      }
      .foregroundStyle(Palette.foreground)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .accessibilityLabel(lang == .vi ? "Chia sẻ" : "Share")
    .accessibilityIdentifier("story-share-menu")
  }
}

import AIDRKit
import SwiftUI
import UIKit

/// Two quiet lines under the summary: the original article and the story's
/// page on aidr.today, each one tap, then the sources, Share (one tap: the story link with its title),
/// and a "more" menu that holds the AI;DR text, the image card and a way to
/// suggest a story. `lang` is the reader's language for the labels;
/// `textLang` is the column on screen, which the link and the copy carry.
struct StoryActions: View {
  let item: Item
  let lang: Lang
  let textLang: Lang
  let headline: String
  /// Rows in the sources sheet; no button when there are none.
  let sourceCount: Int
  let readSource: () -> Void
  /// The story's page on aidr.today, next to the original link.
  let readPage: () -> Void
  let showSources: () -> Void
  let shareImage: () -> Void

  @State private var copied = false
  @State private var contributing = false

  var body: some View {
    // The two links share a line of their own, the original first. The five
    // controls below keep "Share" and the sources count on one line each on a
    // 6.3 inch phone.
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Spacing.lg) {
        linkButton(
          title: lang == .vi ? "Đọc bài gốc" : "Read original", action: readSource,
          label: lang == .vi ? "Đọc bài gốc trên \(sourceHost)" : "Read the original on \(sourceHost)",
          identifier: "story-read-source")
        linkButton(
          title: "aidr.today", action: readPage,
          label: lang == .vi ? "Mở tin trên aidr.today" : "Open this story on aidr.today",
          identifier: "story-read-page")
      }
      controls
    }
    .animation(Motion.spring, value: copied)
    .task(id: copied) {
      guard copied else { return }
      try? await Task.sleep(for: .seconds(1.8))
      copied = false
    }
    .sensoryFeedback(.success, trigger: copied) { _, now in now }
    .sheet(isPresented: $contributing) { ContributeSheet(lang: lang) }
  }

  private func linkButton(title: String, action: @escaping () -> Void, label: String, identifier: String) -> some View {
    Button(action: action) {
      HStack(spacing: 4) {
        Text(title)
        Image(systemName: "arrow.up.right").font(.system(size: 10, weight: .bold))
      }
      .font(.inter(13.5, .medium, relativeTo: .footnote))
      .foregroundStyle(Palette.accent)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
    .accessibilityIdentifier(identifier)
  }

  private var controls: some View {
    HStack(spacing: Spacing.md) {
      if copied {
        Label(lang == .vi ? "Đã chép" : "Copied", systemImage: "checkmark")
          .foregroundStyle(Palette.mutedForeground)
          .transition(.opacity)
          .accessibilityIdentifier("story-copied")
      }
      Spacer(minLength: 0)
      StoryLikeButton(id: item.id, lang: lang, voteNet: item.voteNet, identifier: "story-like")
      if sourceCount > 0 { sourcesButton }
      shareButton
      moreMenu
    }
    .font(.inter(13.5, .medium, relativeTo: .footnote))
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

  /// The aidr.today link in the column on screen, with the headline as the
  /// subject and the message, straight to the system share sheet.
  private var shareButton: some View {
    ShareLink(
      item: StoryShare.link(item, lang: textLang, slot: "link"),
      subject: Text(headline), message: Text(headline), preview: SharePreview(headline)
    ) {
      HStack(spacing: 5) {
        Image(systemName: "square.and.arrow.up").font(.system(size: 13, weight: .semibold))
        Text(lang == .vi ? "Chia sẻ" : "Share")
      }
      .foregroundStyle(Palette.foreground)
      .frame(minHeight: 44)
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
      Button {
        contributing = true
      } label: {
        Label(lang == .vi ? "Gợi ý tin" : "Suggest a story", systemImage: "plus.bubble")
      }
      .accessibilityIdentifier("story-suggest")
    } label: {
      Image(systemName: "ellipsis")
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(Palette.foreground)
        .frame(minWidth: 32, minHeight: 44)
        .contentShape(Rectangle())
    }
    .accessibilityLabel(lang == .vi ? "Thêm" : "More")
    .accessibilityIdentifier("story-share-menu")
  }
}

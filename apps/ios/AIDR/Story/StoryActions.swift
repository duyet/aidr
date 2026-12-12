import AIDRKit
import SwiftUI
import UIKit

/// The actions under a story's tags, inline in the page: two links (the
/// original article and the story's page on aidr.today), then one row of quiet
/// capsules: like, the sources with their count, Share (one tap: the story
/// link with its title) and a "more" menu for the AI;DR text, the image card,
/// reporting a bad picture or video, and suggesting a story. No tint: the
/// links and capsules use the page ink. `lang` is the reader's language for
/// the labels; `textLang` is the column on screen, which the link and the copy carry.
struct StoryActions: View {
  let item: Item
  let lang: Lang
  let textLang: Lang
  let headline: String
  /// Rows in the sources sheet; no button when there are none.
  let sourceCount: Int
  let readSource: () -> Void
  /// The story's page on aidr.today.
  let readPage: () -> Void
  let showSources: () -> Void
  let shareImage: () -> Void
  let suggest: () -> Void
  /// Shows the one line that says where the story sits in the reader's lists.
  let why: () -> Void
  /// Teaches the phone to rank stories like this one lower.
  let showLess: () -> Void
  /// Takes the story out of Today's lists and leaves its page.
  let hide: () -> Void
  /// Reports the story's picture or video as bad. Nil when it has neither.
  var reportMedia: (() -> Void)? = nil

  @State private var copied = false

  /// The visible height of a capsule; its tap area stays 44 pt.
  private static let chipHeight: CGFloat = QuietCapsule.height

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      links
      controls
    }
    .animation(Motion.spring, value: copied)
    .task(id: copied) {
      guard copied else { return }
      try? await Task.sleep(for: .seconds(1.8))
      copied = false
    }
    .sensoryFeedback(.success, trigger: copied) { _, now in now }
  }

  // MARK: Links

  /// Read original and aidr.today side by side; a narrow phone or large text
  /// stacks them instead of clipping.
  private var links: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.xl) {
        originalLink
        pageLink
      }
      VStack(alignment: .leading, spacing: 0) {
        originalLink
        pageLink
      }
    }
  }

  private func linkLabel(_ text: String, weight: InterFont, ink: Color, mark: SourceMark? = nil) -> some View {
    HStack(spacing: 4) {
      if let mark {
        SourceMarkView(mark: mark, size: 16).padding(.trailing, 2)
      }
      Text(text)
      Image(systemName: "arrow.up.right").font(.system(size: 11, weight: .bold))
    }
    .font(.inter(15, weight, relativeTo: .subheadline))
    .foregroundStyle(ink)
    .frame(minHeight: 44)
    .contentShape(Rectangle())
  }

  private var originalLink: some View {
    Button(action: readSource) {
      linkLabel(
        lang == .vi ? "Đọc bài gốc" : "Read original", weight: .semibold, ink: Palette.foreground,
        mark: SourceMarks.mark(url: StoryDetail.safeURL(item.url)?.absoluteString))
    }
    .buttonStyle(.plain)
    .accessibilityLabel(lang == .vi ? "Đọc bài gốc trên \(sourceHost)" : "Read the original on \(sourceHost)")
    .accessibilityIdentifier("story-read-source")
  }

  private var pageLink: some View {
    Button(action: readPage) {
      linkLabel("aidr.today", weight: .medium, ink: Palette.mutedForeground)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(lang == .vi ? "Mở trên aidr.today" : "Open on aidr.today")
    .accessibilityIdentifier("story-read-page")
  }

  /// The publisher of the article ("The Guardian", else "theguardian.com"), named
  /// in the link's spoken label. A story with no usable article link falls back to its own page.
  private var sourceHost: String {
    SourceMarks.mark(host: StoryDetail.publisherHost(StoryDetail.safeURL(item.url)))?.name ?? "aidr.today"
  }

  // MARK: Controls

  private var controls: some View {
    HStack(spacing: Spacing.sm) {
      StoryLikeButton(id: item.id, lang: lang, voteNet: item.voteNet, size: 15, identifier: "story-like")
        .padding(.horizontal, Spacing.md)
        .background { QuietCapsule() }
      if sourceCount > 0 { sourcesButton }
      shareButton
      Spacer(minLength: 0)
      if copied {
        Image(systemName: "checkmark")
          .foregroundStyle(Palette.mutedForeground)
          .transition(.opacity)
          .accessibilityLabel(lang == .vi ? "Đã chép" : "Copied")
          .accessibilityIdentifier("story-copied")
      }
      moreMenu
    }
    .font(.inter(14, .medium, relativeTo: .footnote))
  }

  /// The publishers' marks, then the count.
  private var sourcesButton: some View {
    SourcesCapsule(
      marks: SourceMarks.stack(item), count: sourceCount, lang: lang, identifier: "story-sources-button",
      action: showSources)
  }

  /// The aidr.today link in the column on screen, with the headline as the
  /// subject and the message, straight to the system share sheet.
  private var shareButton: some View {
    ShareLink(
      item: StoryShare.link(item, lang: textLang, slot: "link"),
      subject: Text(headline), message: Text(headline), preview: SharePreview(headline)
    ) {
      HStack(spacing: 6) {
        Image(systemName: "square.and.arrow.up").font(.system(size: 13, weight: .semibold))
        Text(lang == .vi ? "Chia sẻ" : "Share").lineLimit(1)
      }
      .foregroundStyle(Palette.foreground)
      .padding(.horizontal, Spacing.md)
      .frame(minHeight: 44)
      .background { QuietCapsule() }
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
      Button(action: why) {
        Label(lang == .vi ? "Vì sao có tin này?" : "Why this story?", systemImage: "questionmark.circle")
      }
      .accessibilityIdentifier("story-why")
      Button(action: showLess) {
        Label(lang == .vi ? "Bớt tin kiểu này" : "Show less like this", systemImage: "hand.thumbsdown")
      }
      .accessibilityIdentifier("story-less")
      Button(role: .destructive, action: hide) {
        Label(lang == .vi ? "Ẩn tin này" : "Hide this story", systemImage: "eye.slash")
      }
      .accessibilityIdentifier("story-hide")
      Divider()
      if let reportMedia {
        Button(action: reportMedia) {
          Label(lang == .vi ? "Báo ảnh hoặc video lỗi" : "Report picture or video", systemImage: "exclamationmark.bubble")
        }
        .accessibilityIdentifier("story-report-media")
      }
      Button(action: suggest) {
        Label(lang == .vi ? "Gợi ý tin" : "Suggest a story", systemImage: "plus.bubble")
      }
      .accessibilityIdentifier("story-suggest")
    } label: {
      Image(systemName: "ellipsis")
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(Palette.foreground)
        .frame(width: Self.chipHeight, height: Self.chipHeight)
        .background(Palette.foreground.opacity(0.06), in: Circle())
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .accessibilityLabel(lang == .vi ? "Thêm" : "More")
    .accessibilityIdentifier("story-share-menu")
  }
}

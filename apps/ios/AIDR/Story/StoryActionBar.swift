import AIDRKit
import SwiftUI
import UIKit

/// The calm bottom bar of the story page, in Liquid Glass: a small button that
/// opens the story on aidr.today, and one Share menu that holds the link, the
/// AI;DR text and the image card. It replaces the tab bar while a story is open.
struct StoryActionBar: View {
  let item: Item
  let lang: Lang
  let headline: String
  let readSource: (() -> Void)?
  let shareImage: () -> Void
  @Binding var copied: Bool

  var body: some View {
    VStack(spacing: Spacing.sm) {
      if copied {
        Label(lang == .vi ? "Đã chép AI;DR" : "AI;DR copied", systemImage: "checkmark")
          .font(.inter(13.5, .semibold, relativeTo: .footnote))
          .foregroundStyle(Palette.foreground)
          .padding(.horizontal, Spacing.lg)
          .padding(.vertical, Spacing.sm + 2)
          .glassEffect(.regular, in: .capsule)
          .transition(.opacity.combined(with: .move(edge: .bottom)))
          .accessibilityIdentifier("story-copied")
      }
      GlassEffectContainer(spacing: Spacing.md) {
        HStack(spacing: Spacing.md) {
          if let readSource { readButton(readSource) }
          shareMenu
        }
      }
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.bottom, Spacing.sm)
    // The page fades out behind the bar, so text never runs through the glass.
    .background(alignment: .bottom) {
      LinearGradient(
        colors: [Palette.background.opacity(0), Palette.background.opacity(0.94)], startPoint: .top,
        endPoint: .bottom
      )
      .padding(.top, -28)
      .ignoresSafeArea(edges: .bottom)
      .allowsHitTesting(false)
    }
    .animation(Motion.spring, value: copied)
    .task(id: copied) {
      guard copied else { return }
      try? await Task.sleep(for: .seconds(1.8))
      copied = false
    }
    .sensoryFeedback(.success, trigger: copied) { _, now in now }
  }

  private func readButton(_ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      HStack(spacing: 6) {
        Text("aidr.today")
        Image(systemName: "arrow.up.right").font(.system(size: 11, weight: .bold))
      }
      .font(.inter(14, .semibold, relativeTo: .footnote))
      .foregroundStyle(Palette.primaryForeground)
      .padding(.horizontal, 14)
      .frame(height: 40)
      .glassEffect(.regular.tint(Palette.primary).interactive(), in: .capsule)
      .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(lang == .vi ? "Mở tin trên aidr.today" : "Open this story on aidr.today")
    .accessibilityIdentifier("story-read-source")
  }

  private var shareMenu: some View {
    Menu {
      ShareLink(
        item: StoryShare.link(item, lang: lang, slot: "link"), preview: SharePreview(headline)
      ) {
        Label(lang == .vi ? "Chia sẻ liên kết" : "Share link", systemImage: "link")
      }
      .accessibilityIdentifier("story-share")
      Button {
        UIPasteboard.general.string = StoryShare.copyText(item, lang: lang)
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
      Image(systemName: "square.and.arrow.up")
        .font(.system(size: 19, weight: .semibold))
        .foregroundStyle(Palette.foreground)
        .frame(width: 54, height: 54)
        .glassEffect(.regular.interactive(), in: .circle)
        .contentShape(Circle())
    }
    .accessibilityLabel(lang == .vi ? "Chia sẻ" : "Share")
    .accessibilityIdentifier("story-share-menu")
  }
}

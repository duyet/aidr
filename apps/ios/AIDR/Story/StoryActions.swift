import AIDRKit
import SwiftUI
import UIKit

struct StoryActions: View {
  let item: Item
  let lang: Lang
  let textLang: Lang
  let headline: String
  let sourceCount: Int
  let readSource: () -> Void
  let readPage: () -> Void
  let showSources: () -> Void
  let shareImage: () -> Void
  let suggest: () -> Void
  let why: () -> Void
  let showLess: () -> Void
  let hide: () -> Void
  var reportMedia: (() -> Void)? = nil
  /// Set when this story is one of a model release's related stories.
  var modelReleaseID: String? = nil

  @State private var copied = false
  @Environment(\.storyOpener) private var opener
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.dynamicTypeSize) private var typeSize

  private static let chipHeight: CGFloat = QuietCapsule.height

  var body: some View {
    controls
      .animation(Motion.spring, value: copied)
      .task(id: copied) {
        guard copied else { return }
        try? await Task.sleep(for: .seconds(1.8))
        copied = false
      }
      .sensoryFeedback(.success, trigger: copied) { _, now in now }
  }

  // MARK: Links

  private func linkLabel(_ text: String, weight: InterFont, ink: Color, mark: SourceMark? = nil) -> some View {
    HStack(spacing: 4) {
      if let mark {
        SourceMarkView(mark: mark, size: 16).padding(.trailing, 2)
      }
      Text(text)
        .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
        .multilineTextAlignment(.leading)
    }
    .font(.inter(15, weight, relativeTo: .subheadline))
    .foregroundStyle(ink)
    .frame(minHeight: 44)
    .contentShape(Rectangle())
  }

  private func originalLink(showsMark: Bool) -> some View {
    Button(action: readSource) {
      linkLabel(
        lang == .vi ? "Đọc bài gốc" : "Read original", weight: .semibold, ink: Palette.foreground,
        mark: showsMark ? SourceMarks.mark(url: StoryDetail.safeURL(item.url)?.absoluteString) : nil)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(lang == .vi ? "Đọc bài gốc trên \(sourceHost)" : "Read the original on \(sourceHost)")
    .accessibilityIdentifier("story-read-source")
  }

  private var summaryLength: Binding<ReaderSummaryLength> {
    Binding(
      get: { prefsStore.prefs.summaryLength },
      set: { prefsStore.prefs.summaryLength = $0 })
  }

  /// Writes `ReaderPrefs.summaryLength`, the value Settings, then Layout, stores and the lists read.
  private func lengthChoice(_ length: ReaderSummaryLength, _ title: String) -> some View {
    let chosen = summaryLength.wrappedValue == length
    return Button {
      summaryLength.wrappedValue = length
    } label: {
      if chosen {
        Label(title, systemImage: "checkmark")
      } else {
        Text(title)
      }
    }
    .accessibilityAddTraits(chosen ? .isSelected : [])
    .accessibilityIdentifier("story-summary-length-\(length.rawValue)")
  }

  private var sourceHost: String {
    SourceMarks.mark(host: StoryDetail.publisherHost(StoryDetail.safeURL(item.url)))?.name ?? "aidr.today"
  }

  // MARK: Controls

  /// Sources, then like, share and More. The sources sheet opens the original; a story with
  /// no sources keeps its own link. A tight row drops the site marks first.
  /// A narrow window puts like, share and More on a row of their own, and so does every accessibility text size.
  private var controls: some View {
    Group {
      if typeSize.isAccessibilitySize {
        twoRows(showsMark: false)
      } else {
        ViewThatFits(in: .horizontal) {
          oneRow(showsMark: true)
          oneRow(showsMark: false)
          twoRows(showsMark: true)
        }
      }
    }
    .font(.inter(14, .medium, relativeTo: .footnote))
  }

  private func twoRows(showsMark: Bool) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      leadingControl(showsMark: showsMark)
      HStack(spacing: Spacing.sm) {
        Spacer(minLength: 0)
        trailingControls
      }
    }
  }

  private func oneRow(showsMark: Bool) -> some View {
    HStack(spacing: Spacing.sm) {
      leadingControl(showsMark: showsMark)
      Spacer(minLength: 0)
      trailingControls
    }
  }

  @ViewBuilder private func leadingControl(showsMark: Bool) -> some View {
    if sourceCount > 0 {
      sourcesButton(showsMarks: showsMark)
    } else {
      originalLink(showsMark: showsMark)
    }
  }

  private var trailingControls: some View {
    HStack(spacing: 4) {
      if copied {
        Image(systemName: "checkmark")
          .foregroundStyle(Palette.mutedForeground)
          .transition(.opacity)
          .accessibilityLabel(lang == .vi ? "Đã chép" : "Copied")
          .accessibilityIdentifier("story-copied")
      }
      StoryLikeButton(id: item.id, lang: lang, voteNet: item.voteNet, size: 15, identifier: "story-like")
        .padding(.horizontal, Spacing.sm)
        .background { QuietCapsule() }
      shareButton
      moreMenu
    }
  }

  private func sourcesButton(showsMarks: Bool) -> some View {
    SourcesCapsule(
      marks: SourceMarks.stack(item), count: sourceCount, lang: lang, identifier: "story-sources-button",
      showsMarks: showsMarks, action: showSources)
  }

  /// The same string Copy writes. A paste from the share sheet starts with the title and ends with the story URL.
  private var sharedText: String { StoryShare.copyText(item, lang: textLang) }

  private var shareButton: some View {
    ShareLink(item: sharedText, subject: Text(headline), preview: SharePreview(headline)) {
      Image(systemName: "square.and.arrow.up")
        .font(.system(size: 14, weight: .semibold))
        .foregroundStyle(Palette.foreground)
        .frame(width: Self.chipHeight, height: Self.chipHeight)
        .background(Palette.foreground.opacity(0.06), in: Circle())
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .simultaneousGesture(TapGesture().onEnded { track(.share(.link)) })
    .accessibilityLabel(lang == .vi ? "Chia sẻ tin" : "Share story")
    .accessibilityIdentifier("story-share")
  }

  private var moreMenu: some View {
    Menu {
      Button(action: readPage) {
        Label(lang == .vi ? "Mở trên aidr.today" : "Open on aidr.today", systemImage: "arrow.up.right.square")
      }
      .accessibilityLabel(lang == .vi ? "Mở trên aidr.today" : "Open on aidr.today")
      .accessibilityIdentifier("story-read-page")
      Divider()
      // A Picker here is flattened into this menu on iOS 26. Buttons keep Length as its own submenu.
      Menu {
        lengthChoice(.veryShort, lang == .vi ? "Rất ngắn" : "Very short")
        lengthChoice(.short, lang == .vi ? "Ngắn" : "Short")
        lengthChoice(.medium, lang == .vi ? "Vừa" : "Medium")
      } label: {
        Label(lang == .vi ? "Độ dài" : "Length", systemImage: "text.alignleft")
      }
      .accessibilityIdentifier("story-summary-length")
      Divider()
      if let modelReleaseID, let opener {
        Button {
          opener.open(.modelRelease(id: modelReleaseID))
        } label: {
          Label(lang == .vi ? "Trang model" : "Model page", systemImage: "cube")
        }
        .accessibilityIdentifier("story-model-page")
        Divider()
      }
      Button {
        UIPasteboard.general.string = sharedText
        copied = true
        AccessibilityNotification.Announcement(lang == .vi ? "Đã chép" : "Copied").post()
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

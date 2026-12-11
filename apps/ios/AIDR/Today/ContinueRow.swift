import AIDRKit
import SwiftUI

/// Where the reader left a story, shared by the story screen (which records)
/// and Today (which offers it back). One instance for the app.
@MainActor
@Observable
final class ContinueMarks {
  static let shared = ContinueMarks()

  private(set) var state: ContinueReading
  private let store: ContinueReadingStore

  init(defaults: UserDefaults = .standard) {
    store = ContinueReadingStore(defaults: defaults)
    #if DEBUG
    // UI tests start with nothing read, so nothing to continue either.
    if defaults.bool(forKey: ReadStateStore.resetKey) { store.clear() }
    #endif
    state = store.load()
  }

  func record(_ id: String, step: Int, now: Date = .now) {
    var next = state
    next.record(id, step: step, at: now)
    guard next != state else { return }
    state = next
    store.save(next)
  }

  func dismiss(_ id: String) {
    var next = state
    next.dismiss(id)
    state = next
    store.save(next)
  }
}

/// "Continue · <title>": one row on Today, only when a story was left part-read
/// in the last 7 days. The title is the reader's language or nothing: a story
/// with no title in that language gets no row. A cross closes it for good.
struct ContinueRow: View {
  let feed: Feed
  let lang: Lang

  @Environment(\.storyOpener) private var opener
  @State private var saved: Item?

  private var marks: ContinueMarks { ContinueMarks.shared }

  var body: some View {
    if let entry = marks.state.candidate(now: .now) {
      let item = feed.itemsById[entry.id] ?? saved.flatMap { ReadState.key($0.id) == ReadState.key(entry.id) ? $0 : nil }
      // A VStack, not a Group: it stays in the tree while empty, so the task
      // runs and can find a story the feed no longer holds.
      VStack(spacing: 0) {
        if let item, let title = item.title(in: lang) {
          row(entry: entry, title: title)
        }
      }
      .task(id: entry.id) {
        guard feed.itemsById[entry.id] == nil else { return }
        let id = entry.id
        saved = await Task.detached { ContentClient.live.cachedStory(id)?.value }.value
      }
    }
  }

  /// "Continue · " in the quiet ink, then the title in the page ink.
  private func label(_ title: String) -> AttributedString {
    var head = AttributedString(lang == .vi ? "Đọc tiếp · " : "Continue · ")
    head.swiftUI.foregroundColor = Palette.mutedForeground
    var name = AttributedString(title)
    name.swiftUI.foregroundColor = Palette.foreground
    return head + name
  }

  private func row(entry: ContinueReading.Entry, title: String) -> some View {
    HStack(spacing: Spacing.sm) {
      Button {
        opener?.open(.story(id: entry.id))
      } label: {
        HStack(spacing: Spacing.sm) {
          Image(systemName: "book")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(Palette.mutedForeground)
            .accessibilityHidden(true)
          Text(label(title))
            .font(.inter(13.5, .medium, relativeTo: .subheadline))
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(lang == .vi ? "Đọc tiếp: \(title)" : "Continue reading: \(title)")
      .accessibilityIdentifier("continue-row")
      Button {
        withAnimation(Motion.quick) { marks.dismiss(entry.id) }
      } label: {
        Image(systemName: "xmark")
          .font(.system(size: 12, weight: .semibold))
          .foregroundStyle(Palette.mutedForeground)
          .frame(width: 44, height: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(lang == .vi ? "Ẩn" : "Dismiss")
      .accessibilityIdentifier("continue-dismiss")
    }
    .padding(.leading, Spacing.md)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
    .padding(.horizontal, Spacing.lg)
    .padding(.bottom, Spacing.sm)
  }
}

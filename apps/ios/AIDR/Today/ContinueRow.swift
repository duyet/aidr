import AIDRKit
import SwiftUI

@MainActor
@Observable
final class ContinueMarks {
  static let shared = ContinueMarks()

  private(set) var state: ContinueReading
  private let store: ContinueReadingStore

  init(defaults: UserDefaults = .standard) {
    store = ContinueReadingStore(defaults: defaults)
    #if DEBUG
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

struct ContinueRow: View {
  let feed: Feed
  let lang: Lang

  @Environment(\.storyOpener) private var opener
  @Environment(\.dynamicTypeSize) private var typeSize
  @State private var saved: Item?

  private var marks: ContinueMarks { ContinueMarks.shared }

  var body: some View {
    if let entry = marks.state.candidate(now: .now) {
      let item = feed.itemsById[entry.id] ?? saved.flatMap { ReadState.key($0.id) == ReadState.key(entry.id) ? $0 : nil }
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
            .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, typeSize.isAccessibilitySize ? Spacing.sm : 0)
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

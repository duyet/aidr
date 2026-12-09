import AIDRKit
import SwiftUI

enum ArchiveSegment: String {
  case weeks, calendar

  static let storageKey = "aidr.archive.segment"
}

/// Counts the stories and days pushed inside the Archive tab, so the segment
/// bar steps aside while one is open (the bar sits above the NavigationStack).
@MainActor
@Observable
final class RoutePresence {
  var count = 0
}

extension EnvironmentValues {
  @Entry var routePresence: RoutePresence? = nil
}

/// Weeks and Calendar under one tab, switched by a two-button capsule. Each
/// keeps its own NavigationStack.
struct ArchiveTab: View {
  let lang: Lang
  @State private var segment: ArchiveSegment
  @State private var presence = RoutePresence()

  /// `initial` (a launch argument) wins over the segment the reader left last.
  init(lang: Lang, initial: ArchiveSegment? = nil) {
    self.lang = lang
    let saved = UserDefaults.standard.string(forKey: ArchiveSegment.storageKey).flatMap(ArchiveSegment.init(rawValue:))
    _segment = State(initialValue: initial ?? saved ?? .weeks)
  }

  var body: some View {
    // A stack, not a safeAreaInset: the NavigationStack below does not pass an
    // inset on to its scroll view, so the month header sat under the bar.
    VStack(spacing: 0) {
      if presence.count == 0 { header }
      Group {
        switch segment {
        case .weeks: WeeksTab(lang: lang)
        case .calendar: CalendarTab(lang: lang)
        }
      }
    }
    .environment(\.routePresence, presence)
    .environment(\.storySurface, segment == .weeks ? .weeks : .calendar)
    .onChange(of: segment) { _, value in
      UserDefaults.standard.set(value.rawValue, forKey: ArchiveSegment.storageKey)
    }
  }

  private var header: some View {
    HStack(spacing: Spacing.md) {
      HStack(spacing: 2) {
        button(.weeks, label: lang == .vi ? "Tuần" : "Weeks", id: "archive-segment-weeks")
        button(.calendar, label: lang == .vi ? "Lịch" : "Calendar", id: "archive-segment-calendar")
      }
      .padding(3)
      .background(Palette.muted, in: Capsule())
      Spacer(minLength: 0)
      SettingsButton(lang: lang, identifier: "archive-settings")
        .foregroundStyle(Palette.foreground)
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.vertical, Spacing.sm)
    .background(Palette.background, ignoresSafeAreaEdges: .top)
  }

  private func button(_ value: ArchiveSegment, label: String, id: String) -> some View {
    let selected = segment == value
    return Button {
      segment = value
    } label: {
      Text(label)
        .font(.inter(14, .semibold))
        .foregroundStyle(selected ? Palette.primaryForeground : Palette.foreground)
        .padding(.horizontal, Spacing.lg)
        .padding(.vertical, 7)
        .background(selected ? Palette.primary : Color.clear, in: Capsule())
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityIdentifier(id)
  }
}

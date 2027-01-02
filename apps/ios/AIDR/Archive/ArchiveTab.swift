import AIDRKit
import SwiftUI

enum ArchiveSegment: String {
  case weeks, calendar

  static let storageKey = "aidr.archive.segment"
}

@MainActor
@Observable
final class RoutePresence {
  var count = 0
}

extension EnvironmentValues {
  @Entry var routePresence: RoutePresence? = nil
}

struct ArchiveTab: View {
  let lang: Lang
  @State private var segment: ArchiveSegment
  @State private var presence = RoutePresence()
  @Environment(\.dynamicTypeSize) private var typeSize

  init(lang: Lang, initial: ArchiveSegment? = nil) {
    self.lang = lang
    let saved = UserDefaults.standard.string(forKey: ArchiveSegment.storageKey).flatMap(ArchiveSegment.init(rawValue:))
    _segment = State(initialValue: initial ?? saved ?? .weeks)
  }

  var body: some View {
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
    Group {
      if typeSize.isAccessibilitySize {
        VStack(alignment: .leading, spacing: 2) { segments }
          .padding(3)
          .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
          .frame(maxWidth: .infinity, alignment: .leading)
      } else {
        HStack(spacing: Spacing.md) {
          HStack(spacing: 2) { segments }
            .padding(3)
            .background(Palette.muted, in: Capsule())
          Spacer(minLength: 0)
        }
      }
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.vertical, Spacing.sm)
    .background(Palette.background, ignoresSafeAreaEdges: .top)
  }

  @ViewBuilder private var segments: some View {
    button(.weeks, label: lang == .vi ? "Tuần" : "Weeks", id: "archive-segment-weeks")
    button(.calendar, label: lang == .vi ? "Lịch" : "Calendar", id: "archive-segment-calendar")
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

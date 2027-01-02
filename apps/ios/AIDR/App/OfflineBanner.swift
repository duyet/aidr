import AIDRKit
import SwiftUI

struct OfflineBanner: View {
  let savedAt: Date?
  let lang: Lang
  var identifier = "offline-note"
  var detail: String?

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    TimelineView(.everyMinute) { context in
      HStack(spacing: Spacing.sm) {
        Image(systemName: "wifi.slash")
          .font(.system(size: 12, weight: .semibold))
          .accessibilityHidden(true)
        Text(FreshnessLabel.offlineBanner(savedAt: savedAt, lang: lang, now: context.date))
          .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
          .accessibilityValue(detail ?? "")
          .accessibilityIdentifier(identifier)
      }
      .font(.inter(12.5, .medium, relativeTo: .caption))
      .foregroundStyle(Palette.mutedForeground)
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.sm)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
    }
  }
}

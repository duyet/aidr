import AIDRKit
import SwiftUI

/// The one offline line, the same component and words on every tab:
/// "Offline · Saved 2 hr. ago" on a quiet paper strip. Today, the Feed's cover
/// and end page, a story, the Archive pages and Search all draw this.
struct OfflineBanner: View {
  /// When the server last confirmed the copy on screen.
  let savedAt: Date?
  let lang: Lang
  /// The UI tests find the line by this id on each screen.
  var identifier = "offline-note"
  /// Extra diagnostics for the accessibility tree, e.g. the last error.
  var detail: String?

  var body: some View {
    TimelineView(.everyMinute) { context in
      HStack(spacing: Spacing.sm) {
        Image(systemName: "wifi.slash")
          .font(.system(size: 12, weight: .semibold))
          .accessibilityHidden(true)
        Text(FreshnessLabel.offlineBanner(savedAt: savedAt, lang: lang, now: context.date))
          .lineLimit(2)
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

import AIDRKit
import SwiftUI

/// "Only my topics" left a list empty: why, and the way to see everything.
struct NoTopicMatch: View {
  let lang: Lang
  let text: String
  /// The identifiers inside build on it.
  let idPrefix: String

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(text)
        .font(.inter(14, relativeTo: .body))
        .foregroundStyle(Palette.mutedForeground)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityIdentifier("\(idPrefix)-no-topic-match")
      Button(lang == .vi ? "Hiện tất cả tin" : "Show all stories") {
        ReaderPrefsStore.shared.prefs.onlyMyTopics = false
      }
      .font(.inter(14, .medium, relativeTo: .body))
      .foregroundStyle(Palette.accent)
      .frame(minHeight: 44)
      .accessibilityIdentifier("\(idPrefix)-show-all")
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

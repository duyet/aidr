import AIDRKit
import SwiftUI

/// "Show read stories": brings the stories already read back into the Feed.
/// Saved, so the Feed opens the same way next time.
struct BriefShowReadToggle: View {
  let lang: Lang
  /// Stories of this day already read.
  let readCount: Int
  let identifier: String

  var body: some View {
    let marks = ReadingMarks.shared
    Toggle(isOn: Binding(get: { marks.showRead }, set: { marks.setShowRead($0) })) {
      VStack(alignment: .leading, spacing: 2) {
        Text(lang == .vi ? "Hiện cả tin đã đọc" : "Show read stories")
          .font(.inter(15, .medium, relativeTo: .subheadline))
          .foregroundStyle(Palette.foreground)
        Text(countLine)
          .font(.inter(12.5, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
      }
    }
    .tint(Palette.signal)
    .accessibilityIdentifier(identifier)
  }

  private var countLine: String {
    if lang == .vi { return "Đã đọc \(readCount) tin" }
    return readCount == 1 ? "1 story read" : "\(readCount) stories read"
  }
}

/// A day whose stories were all read: one compact block in place of the
/// previews, with the switch that shows them again.
struct BriefCaughtUp: View {
  let lang: Lang
  let readCount: Int
  /// "brief-cover" or "brief-day": the identifiers inside build on it.
  let idPrefix: String

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      Image(systemName: "checkmark")
        .font(.system(size: 17, weight: .bold))
        .foregroundStyle(Palette.signalInk)
        .frame(width: 40, height: 40)
        .background(Palette.signal, in: Circle())
        .accessibilityHidden(true)
      Text(lang == .vi ? "Bạn đã đọc hết" : "All caught up")
        .font(.headline(28, .bold, relativeTo: .title))
        .tracking(-0.6)
        .foregroundStyle(Palette.foreground)
        .accessibilityAddTraits(.isHeader)
      Text(line)
        .font(.inter(15, relativeTo: .subheadline))
        .foregroundStyle(Palette.mutedForeground)
      BriefShowReadToggle(lang: lang, readCount: readCount, identifier: "\(idPrefix)-show-read")
        .padding(.top, Spacing.xs)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("\(idPrefix)-caught-up")
  }

  private var line: String {
    if lang == .vi { return "Bạn đã đọc cả \(readCount) tin chính của ngày này." }
    return readCount == 1 ? "You read this day’s top story." : "You read all \(readCount) top stories of this day."
  }
}

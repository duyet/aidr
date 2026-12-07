import AIDRKit
import SwiftUI

/// "Pull for next story" in the space a pull past the end opens up, with a
/// ring that fills toward the release point. VoiceOver skips it: the Read next
/// rows are the way there.
struct StoryPullHint: View {
  let scroll: StoryScroll
  let lang: Lang

  var body: some View {
    let pull = scroll.dragging ? scroll.endPull : 0
    let ready = StoryPull.opens(pull)
    HStack(spacing: Spacing.sm) {
      ZStack {
        Circle().stroke(Palette.border, lineWidth: 2)
        Circle()
          .trim(from: 0, to: StoryPull.progress(pull))
          .stroke(Palette.accent, style: StrokeStyle(lineWidth: 2, lineCap: .round))
          .rotationEffect(.degrees(-90))
      }
      .frame(width: 18, height: 18)
      Text(text(ready: ready))
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(ready ? Palette.foreground : Palette.mutedForeground)
    }
    .padding(.bottom, Spacing.md)
    .opacity(Double(StoryPull.progress(pull)))
    .allowsHitTesting(false)
    .accessibilityHidden(true)
    .sensoryFeedback(.impact(weight: .light), trigger: ready) { was, now in !was && now }
  }

  private func text(ready: Bool) -> String {
    if ready { return lang == .vi ? "Thả để mở" : "Release to open" }
    return lang == .vi ? "Kéo để xem tin tiếp theo" : "Pull for next story"
  }
}

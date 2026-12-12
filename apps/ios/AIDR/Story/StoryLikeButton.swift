import AIDRKit
import SwiftUI

/// The heart: likes a story on this phone. The count beside it is the site's
/// net votes, shown only above zero. A tap gives a light haptic and, unless
/// motion is off, a small spring.
struct StoryLikeButton: View {
  let id: String
  let lang: Lang
  var voteNet: Int? = nil
  /// White on the Feed's dark story pages, the page ink elsewhere.
  var onArtwork = false
  var size: CGFloat = 15
  let identifier: String

  @State private var taps = 0
  @State private var popped = false

  static let red = Color(hex: "#E5484D")

  var body: some View {
    let marks = ReadingMarks.shared
    let liked = marks.isLiked(id)
    Button {
      let now = marks.toggleLike(id)
      track(.like(now ? .up : .clear))
      LearnedTaste.shared.record(now ? .like : .unlike, id: id)
      taps += 1
      guard now, let spring = Motion.spring else { return }
      withAnimation(spring) { popped = true }
      Task { @MainActor in
        try? await Task.sleep(for: .milliseconds(180))
        withAnimation(spring) { popped = false }
      }
    } label: {
      HStack(spacing: 5) {
        Image(systemName: liked ? "heart.fill" : "heart")
          .font(.system(size: size, weight: .semibold))
          .foregroundStyle(liked ? Self.red : ink)
          .scaleEffect(popped ? 1.28 : 1)
        if let count = StoryLikes.shownCount(voteNet: voteNet) {
          Text("\(count)")
            .monospacedDigit()
            .foregroundStyle(ink)
        }
      }
      .frame(minWidth: 32, minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .sensoryFeedback(trigger: taps) { _, _ in
      liked ? SensoryFeedback.impact(weight: .light) : SensoryFeedback.selection
    }
    .accessibilityLabel(lang == .vi ? "Thích" : "Like")
    .accessibilityValue(Text(liked ? (lang == .vi ? "Đã thích" : "Liked") : ""))
    .accessibilityAddTraits(liked ? .isSelected : [])
    .accessibilityIdentifier(identifier)
  }

  private var ink: Color { onArtwork ? BriefInk.text : Palette.foreground }
}

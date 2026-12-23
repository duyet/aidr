import AIDRKit
import SwiftUI

struct StoryLikeButton: View {
  let id: String
  let lang: Lang
  var voteNet: Int? = nil
  var onArtwork = false
  var size: CGFloat = 15
  /// The brief shows a bare heart until someone likes the story.
  var showsZero = true
  let identifier: String

  @State private var taps = 0
  @State private var popped = false

  static let red = Color(hex: "#E5484D")

  var body: some View {
    let marks = ReadingMarks.shared
    let liked = marks.isLiked(id)
    let count = StoryLikes.shownCount(voteNet: voteNet, liked: liked)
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
        if showsZero || count > 0 {
          Text("\(count)")
            .font(.system(size: max(12, size - 2), weight: .semibold))
            .monospacedDigit()
            .foregroundStyle(ink)
        }
      }
      .frame(minWidth: 32, minHeight: 44)
      .contentShape(Rectangle())
      .animation(Motion.spring, value: count)
    }
    .buttonStyle(.plain)
    .sensoryFeedback(trigger: taps) { _, _ in
      liked ? SensoryFeedback.impact(weight: .light) : SensoryFeedback.selection
    }
    .accessibilityLabel(lang == .vi ? "Thích" : "Like")
    .accessibilityValue(Text(heartValue(liked: liked, count: count)))
    .accessibilityAddTraits(liked ? .isSelected : [])
    .accessibilityIdentifier(identifier)
  }

  private var ink: Color { onArtwork ? BriefInk.text : Palette.foreground }

  private func heartValue(liked: Bool, count: Int) -> String {
    let number = lang == .vi ? "\(count) lượt thích" : "\(count) hearts"
    if liked { return lang == .vi ? "Đã thích, \(number)" : "Liked, \(number)" }
    return number
  }
}

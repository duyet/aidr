import AIDRKit
import CoreGraphics
import Testing

/// Only a deliberate pull past the end leaves a story: reading to the end and
/// bouncing, or pulling the picture down at the top, must stay on it.
struct StoryPullTests {
  func overscroll(_ offsetY: CGFloat, content: CGFloat = 2000) -> CGFloat {
    StoryPull.overscroll(
      offsetY: offsetY, contentHeight: content, containerHeight: 800, topInset: 0, bottomInset: 34)
  }

  @Test func scrollingWithinTheStoryIsNoPull() {
    #expect(overscroll(0) == 0)
    #expect(overscroll(600) == 0)
    #expect(overscroll(1234) == 0)
  }

  @Test func aPullPastTheEndIsMeasuredFromTheEnd() {
    #expect(overscroll(1274) == 40)
  }

  @Test func aPullDownAtTheTopNeverCountsTowardTheNextStory() {
    #expect(overscroll(-120) == -120)
    #expect(!StoryPull.opens(overscroll(-120)))
  }

  @Test func aShortStoryEndsWhereItStarts() {
    #expect(overscroll(0, content: 300) == 0)
    #expect(overscroll(95, content: 300) == 95)
  }

  @Test func onlyAReleaseAtTheThresholdOrBeyondOpens() {
    #expect(!StoryPull.opens(StoryPull.threshold - 1))
    #expect(StoryPull.opens(StoryPull.threshold))
  }

  @Test func progressRunsFromZeroToOne() {
    #expect(StoryPull.progress(-50) == 0)
    #expect(StoryPull.progress(StoryPull.threshold / 2) == 0.5)
    #expect(StoryPull.progress(500) == 1)
  }
}

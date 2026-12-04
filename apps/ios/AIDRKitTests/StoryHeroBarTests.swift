import CoreGraphics
import Testing

@testable import AIDR

/// The story picture runs up under a clear bar; once the text scrolls up to
/// the clock, the bar takes its usual edge so the words do not run under it.
struct StoryHeroBarTests {
  let hero: CGFloat = 400

  @Test func theBarStaysClearWhileThePictureIsUnderIt() {
    #expect(StoryHeroBar.covers(scrolled: 0, heroHeight: hero))
    #expect(StoryHeroBar.covers(scrolled: hero - StoryHeroBar.barBottom - 1, heroHeight: hero))
  }

  @Test func textUnderTheClockBringsTheBarBack() {
    #expect(!StoryHeroBar.covers(scrolled: hero - StoryHeroBar.barBottom, heroHeight: hero))
    #expect(!StoryHeroBar.covers(scrolled: 900, heroHeight: hero))
  }

  @Test func aPictureNotMeasuredYetCountsAsCovering() {
    #expect(StoryHeroBar.covers(scrolled: 300, heroHeight: 0))
  }
}

import CoreGraphics
import Testing

@testable import AIDR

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

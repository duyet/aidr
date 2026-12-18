import Testing

@testable import AIDR

struct StoryPagesTests {
  @Test func theListStaysWhenItHoldsTheOpeningStory() {
    #expect(StoryScreen.pages(["a", "b", "a"], opening: "b") == ["a", "b"])
  }

  @Test func theRestOfTheListStaysWhenTheOpeningStoryIsNotInIt() {
    #expect(StoryScreen.pages(["a", "b"], opening: "x") == ["x", "a", "b"])
  }
}

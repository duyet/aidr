import Testing

@testable import AIDR

struct StoryPagesTests {
  @MainActor
  @Test func theListStaysWhenItHoldsTheOpeningStory() {
    #expect(StoryScreen.pages(["a", "b", "a"], opening: "b") == ["a", "b"])
  }

  @MainActor
  @Test func theRestOfTheListStaysWhenTheOpeningStoryIsNotInIt() {
    #expect(StoryScreen.pages(["a", "b"], opening: "x") == ["x", "a", "b"])
  }
}

import AIDRKit
import Testing

struct TodayBarLayoutTests {
  @Test func theTopicButtonGivesWayOnlyBelowTheNarrowestIPhone() {
    #expect(!TodayBarLayout.topicIsIconOnly(containerWidth: 0), "before the first layout")
    #expect(TodayBarLayout.topicIsIconOnly(containerWidth: 290), "a narrow Mac window")
    #expect(TodayBarLayout.topicIsIconOnly(containerWidth: 360))
    #expect(!TodayBarLayout.topicIsIconOnly(containerWidth: 375), "iPhone SE and mini keep the name")
    #expect(!TodayBarLayout.topicIsIconOnly(containerWidth: 430))
  }
}

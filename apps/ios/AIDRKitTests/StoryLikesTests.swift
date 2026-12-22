import AIDRKit
import Foundation
import Testing

struct StoryLikesTests {
  static let now = Date(timeIntervalSince1970: 1_795_000_000)

  @Test func aSecondTapTakesTheLikeBack() {
    var likes = StoryLikes()
    let liked = likes.toggle("abcdef0123456789", at: Self.now)
    #expect(liked)
    #expect(likes.contains("abcdef01"), "the Feed's short id names the same story")
    let again = likes.toggle("ABCDEF01", at: Self.now)
    #expect(!again)
    #expect(!likes.contains("abcdef0123456789"))
    #expect(likes.stamps.isEmpty)
  }

  @Test func theNewestLikesSurviveTheCap() {
    var likes = StoryLikes()
    for index in 0...StoryLikes.cap {
      likes.toggle(String(format: "%08x", index), at: Self.now.addingTimeInterval(TimeInterval(index)))
    }
    #expect(likes.stamps.count == StoryLikes.cap)
    #expect(!likes.contains(String(format: "%08x", 0)))
    #expect(likes.contains(String(format: "%08x", StoryLikes.cap)))
  }

  @Test func theCountIsOtherVotesPlusTheHeartOnThisPhone() {
    #expect(StoryLikes.shownCount(voteNet: nil) == 0)
    #expect(StoryLikes.shownCount(voteNet: 0) == 0)
    #expect(StoryLikes.shownCount(voteNet: -2) == 0)
    #expect(StoryLikes.shownCount(voteNet: 3) == 3)
    #expect(StoryLikes.shownCount(voteNet: 0, liked: true) == 1)
    #expect(StoryLikes.shownCount(voteNet: nil, liked: true) == 1)
    #expect(StoryLikes.shownCount(voteNet: 3, liked: true) == 4)
  }

  @Test func storeKeepsLikesAcrossLaunches() throws {
    let suite = "story-likes-\(UUID().uuidString)"
    let defaults = try #require(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let store = StoryLikesStore(defaults: defaults)
    #expect(store.load().stamps.isEmpty)
    var likes = StoryLikes()
    likes.toggle("11111111", at: Self.now)
    likes.toggle("22222222", at: Self.now)
    store.save(likes)
    #expect(StoryLikesStore(defaults: defaults).load() == likes)
    store.clear()
    #expect(StoryLikesStore(defaults: defaults).load().stamps.isEmpty)
  }
}

import AIDRKit
import Foundation
import Testing

struct DigestTargetTests {
  /// Two English bullets: the first cites no story, the second cites one.
  private func rows() throws -> [DigestRow] {
    let json = """
      {"tldr":{"date":"2026-11-28","bulletsEn":[
        {"text":"A bullet with no story","itemIds":[]},
        {"text":"A bullet with a story","itemIds":["abc12345"]}],"bulletsVi":[]},"days":[]}
      """
    let feed = try JSONDecoder().decode(Feed.self, from: Data(json.utf8))
    return Digest.rows(feed, lang: .en)
  }

  @Test func aCitedStoryOpensTheStory() throws {
    #expect(try rows()[1].target(day: "2026-11-28") == .story(id: "abc12345"))
  }

  @Test func aBulletWithNoStoryOpensItsDay() throws {
    #expect(try rows()[0].target(day: "2026-11-28") == .day(date: "2026-11-28"))
  }

  @Test func noStoryAndNoDateOpensNothing() throws {
    #expect(try rows()[0].target(day: nil) == nil)
    #expect(try rows()[0].target(day: "") == nil)
  }
}

import AIDRKit
import Foundation
import Testing

struct BriefDeckTests {
  @Test func deckRunsCoverStoriesEnd() throws {
    let feed = try Fixtures.feed()
    for lang in [Lang.en, .vi] {
      let deck = BriefDeck.build(feed: feed, lang: lang)
      #expect(deck.pages.map(\.id) == ["cover"] + (1...8).map { "story-\($0)" } + ["end"])
      guard case .cover(let cover) = deck.pages[0] else { Issue.record("no cover"); return }
      #expect(cover.date == "2026-11-28")
      #expect(cover.day == "28")
      #expect(cover.storyCount == 8)
      #expect(cover.minutes >= 1)
      #expect(deck.date == "2026-11-28")
    }
  }

  @Test func storiesAreTheDigestRowsInOrder() throws {
    let feed = try Fixtures.feed()
    let rows = Digest.rows(feed, lang: .vi)
    let deck = BriefDeck.build(feed: feed, lang: .vi)
    let stories: [BriefStory] = deck.pages.compactMap {
      if case .story(let story) = $0 { story } else { nil }
    }
    #expect(stories.map(\.row) == rows)
    #expect(stories.map(\.position) == Array(1...8))
    #expect(stories.allSatisfy { $0.total == 8 })
    #expect(stories.filter { $0.imageURL != nil }.count >= 6)
  }

  @Test func theBackdropComesThroughTheSiteThumbnailWhenTheStoryHasAnId() throws {
    let deck = BriefDeck.build(feed: try Fixtures.feed(), lang: .en)
    let stories: [BriefStory] = deck.pages.compactMap {
      if case .story(let story) = $0 { story } else { nil }
    }
    let base = URL(string: "https://aidr.example")!
    let withPicture = try #require(stories.first { $0.imageURL != nil && $0.row.itemId != nil })
    let backdrop = try #require(withPicture.backdropURL(base: base))
    #expect(backdrop.host() == "aidr.example")
    #expect(backdrop.path().hasPrefix("/api/thumb/"))
    var anonymous = withPicture
    anonymous.row.itemId = nil
    #expect(anonymous.backdropURL(base: base) == anonymous.imageURL, "no story id, no thumbnail to ask for")
    var plain = withPicture
    plain.imageURL = nil
    #expect(plain.backdropURL(base: base) == nil)
  }

  @Test func theCoverPreviewsTheFirstStoriesAndEachOneIsAPageOfTheDeck() throws {
    let feed = try Fixtures.feed()
    for lang in [Lang.en, .vi] {
      let deck = BriefDeck.build(feed: feed, lang: lang)
      guard case .cover(let cover) = deck.pages[0] else { Issue.record("no cover"); return }
      #expect(cover.top.map(\.position) == Array(1...BriefDeck.topCount))
      let ids = Set(deck.pages.map(\.id))
      for story in cover.top { #expect(ids.contains(story.pageId), "a tap on \(story.pageId) has nowhere to go") }
    }
  }

  @Test func theVietnameseCoverPreviewsOnlyVietnameseBullets() throws {
    let feed = try Fixtures.feed()
    let deck = BriefDeck.build(feed: feed, lang: .vi)
    guard case .cover(let cover) = deck.pages[0] else { Issue.record("no cover"); return }
    #expect(cover.top.map(\.row.text) == Digest.rows(feed, lang: .vi).prefix(BriefDeck.topCount).map(\.text))
  }

  @Test func withoutImagesThePreviewsHaveNoPictureToLoad() throws {
    let deck = BriefDeck.build(feed: try Fixtures.feed(), lang: .en, withImages: false)
    guard case .cover(let cover) = deck.pages[0] else { Issue.record("no cover"); return }
    #expect(!cover.top.isEmpty)
    #expect(cover.top.allSatisfy { $0.imageURL == nil })
  }

  @Test func dayVideoSitsRightAfterTheCover() throws {
    let video = BriefVideo(id: "yABZuABIHNU", isShort: true, title: "Day")
    let deck = BriefDeck.build(feed: try Fixtures.feed(), lang: .en, video: video)
    #expect(deck.pages[1] == .video(video))
    #expect(deck.pages.count == 11)
  }

  @Test func withoutImagesEveryPageIsAGradient() throws {
    let deck = BriefDeck.build(feed: try Fixtures.feed(), lang: .en, withImages: false)
    for case .story(let story) in deck.pages { #expect(story.imageURL == nil) }
  }

  @Test func vietnameseNeverShowsTheEnglishDigest() {
    let english = [Bullet(text: "OpenAI ships a model", itemIds: []), Bullet(text: "Nvidia earnings", itemIds: [])]
    let tldr = Tldr(date: "2026-11-28", bulletsEn: english, bulletsVi: english)
    var feed = try! Fixtures.feed()
    feed.tldr = tldr
    #expect(BriefDeck.build(feed: feed, lang: .vi).isEmpty)
    #expect(BriefDeck.build(feed: feed, lang: .en).pages.count == 4)
  }

  @Test func teaserIsTheFirstSentenceCutAtAWord() {
    #expect(BriefDeck.teaser("Nvidia rose 4.6% today. Bloomberg ran a story.") == "Nvidia rose 4.6% today")
    #expect(BriefDeck.teaser("New York's RAISE Act took effect Jan. 1 for large labs. Fines follow.") == "New York's RAISE Act took effect Jan. 1 for large labs")
    #expect(BriefDeck.teaser("New U.S. Commerce rules start today. Chips are next.") == "New U.S. Commerce rules start today")
    #expect(BriefDeck.teaser("Prices rose 4.6. Bloomberg ran a story.") == "Prices rose 4.6")
    #expect(BriefDeck.teaser("  ") == nil)
    let long = String(repeating: "word ", count: 40)
    let cut = BriefDeck.teaser(long) ?? ""
    #expect(cut.hasSuffix("word…"))
    #expect(cut.count <= 151)
  }

  @Test func shareLinkIsTheDayPageInTheReadersLanguage() {
    #expect(BriefDeck.shareURL(date: "2026-11-28", lang: .vi)?.absoluteString == "https://aidr.today/date/2026-11-28?lang=vi")
    #expect(BriefDeck.shareURL(date: "2026-11-28", lang: .en)?.absoluteString == "https://aidr.today/date/2026-11-28?lang=en")
  }
}

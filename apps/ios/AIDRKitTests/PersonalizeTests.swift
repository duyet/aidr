import AIDRKit
import Foundation
import Testing

/// What a reader's interests change: the order after the top stories and
/// Today's For you list. Nothing leaves a list, and no interests change nothing.
struct PersonalizeTests {
  private func item(
    _ id: String, _ category: String?, url: String = "https://example.com/a", title: String? = nil, tags: [String] = []
  ) throws -> Item {
    var json: [String: Any] = ["id": id, "url": url, "title": title ?? "Story \(id)", "tags": tags]
    if let category { json["category"] = category }
    return try APIClient.decode(Item.self, from: JSONSerialization.data(withJSONObject: json))
  }

  private func stories(_ deck: BriefDeck) -> [BriefStory] {
    deck.pages.compactMap { if case .story(let story) = $0 { story } else { nil } }
  }

  private func ranked() throws -> [Item] {
    try [
      item("1", "Industry"), item("2", "Research"), item("3", "Legal"), item("4", "Funding"),
      item("5", "Research"), item("6", "Chips"), item("7", "Models"), item("8", "Open Source"),
    ]
  }

  @Test func theTopThreeStayAndTheReadersTopicsMoveUpNextWithNothingDropped() throws {
    let list = try ranked()
    let ordered = Personalize.order(list, interests: [.papers, .openSource]) { $0 }
    #expect(ordered.map(\.id) == ["1", "2", "3", "5", "8", "4", "6", "7"])
    #expect(Set(ordered.map(\.id)) == Set(list.map(\.id)), "a reorder never hides a story")
  }

  @Test func noInterestsIsTheEditorialOrder() throws {
    let list = try ranked()
    #expect(Personalize.order(list, interests: []) { $0 }.map(\.id) == list.map(\.id))
    #expect(Personalize.picks(TodayStories.visible(list, lang: .en), interests: []).isEmpty)
  }

  @Test func papersMatchPaperLinksAndAPapersCategory() throws {
    #expect(ReaderInterest.papers.matches(try item("a", "Models", url: "https://arxiv.org/abs/2512.01234")))
    #expect(ReaderInterest.papers.matches(try item("b", nil, url: "https://huggingface.co/papers/2512.01234")))
    #expect(ReaderInterest.papers.matches(try item("c", "Papers")))
    #expect(!ReaderInterest.papers.matches(try item("d", "Models", url: "https://huggingface.co/meta-llama")))
    #expect(!ReaderInterest.papers.matches(try item("e", "Industry")))
  }

  @Test func everyFeedCategoryBelongsToExactlyOneInterest() throws {
    for name in Topic.categoryNames {
      let story = try item(name, name)
      let owners = ReaderInterest.allCases.filter { $0.matches(story) }
      #expect(owners.count == 1, "\(name) is followed by \(owners)")
    }
  }

  @Test func aTagMatchesWholeInAnyCase() throws {
    #expect(ReaderInterest.finance.matches(try item("a", nil, tags: ["SEC"])))
    #expect(ReaderInterest.policy.matches(try item("b", "Models", tags: ["copyright"])))
    #expect(!ReaderInterest.finance.matches(try item("c", nil, tags: ["security", "fintech-ish"])))
  }

  @Test func aTitlePatternMatchesWholeWordsInAnyCase() throws {
    #expect(ReaderInterest.finance.matches(try item("a", nil, title: "wall street shrugs")))
    #expect(ReaderInterest.engineering.matches(try item("b", nil, title: "A new api for agents")))
    #expect(!ReaderInterest.engineering.matches(try item("c", nil, title: "Barcodes and decoders")))
    #expect(ReaderInterest.news.matches(try item("d", nil, title: "New York Times seeks damages")))
    #expect(ReaderInterest.marketing.matches(try item("e", nil, title: "Ecommerce gets an assistant")))
    #expect(ReaderInterest.policy.matches(try item("f", "Industry", title: "Author sues a lab")))
  }

  @Test func onlyMyTopicsFiltersTheTopStoriesTooAndNeedsATopic() throws {
    let list = TodayStories.visible(try ranked(), lang: .en)
    #expect(Personalize.only(list, interests: [.papers]).map(\.id) == ["2", "5"])
    #expect(Personalize.only(list, interests: []).map(\.id) == list.map(\.id))
    var prefs = ReaderPrefs()
    prefs.interests = [.papers]
    #expect(prefs.topicFilter.isEmpty, "off by default")
    prefs.onlyMyTopics = true
    #expect(prefs.topicFilter == [.papers])
    prefs.interests = []
    #expect(prefs.topicFilter.isEmpty)
  }

  @Test func theFilteredFeedCountsAndNumbersWhatIsLeft() throws {
    let feed = try Fixtures.feed()
    let plain = stories(BriefDeck.build(feed: feed, lang: .en))
    let about: (ReaderInterest, BriefStory) -> Bool = { interest, story in
      story.row.itemId.flatMap { feed.itemsById[$0] }.map(interest.matches) ?? false
    }
    let interest = try #require(ReaderInterest.allCases.first { interest in
      let count = plain.filter { about(interest, $0) }.count
      return count > 0 && count < plain.count
    })

    let mine = BriefDeck.build(feed: feed, lang: .en, interests: [interest], onlyMyTopics: true)
    let left = stories(mine)
    #expect(Set(left.map(\.position)) == Set(plain.filter { about(interest, $0) }.map(\.position)))
    guard case .cover(let cover) = mine.pages[0] else { Issue.record("no cover"); return }
    #expect(cover.storyCount == left.count)
    #expect(!cover.noTopicMatch)
    #expect(Set(cover.top.map(\.pageId)).isSubset(of: Set(left.map(\.pageId))), "a preview opens a page that exists")
    let view = BriefReadFilter.apply(deck: mine, past: [], read: [], showRead: false)
    #expect(stories(view.deck).map { view.number(of: $0).position } == Array(1...left.count))

    let absent = try #require(ReaderInterest.allCases.first { interest in !plain.contains { about(interest, $0) } })
    let none = BriefDeck.build(feed: feed, lang: .en, interests: [absent], onlyMyTopics: true)
    #expect(stories(none).isEmpty)
    guard case .cover(let empty) = none.pages[0] else { Issue.record("no cover"); return }
    #expect(empty.noTopicMatch && empty.storyCount == 0)

    let unchosen = BriefDeck.build(feed: feed, lang: .en, onlyMyTopics: true)
    #expect(stories(unchosen) == plain, "no topics, nothing changes")
  }

  @Test func forYouListsTheReadersTopicsInRankOrderUpToFive() throws {
    var list = try ranked()
    for n in 9...14 { list.append(try item(String(n), "Research")) }
    let picks = Personalize.picks(TodayStories.visible(list, lang: .en), interests: [.papers])
    #expect(picks.map(\.id) == ["2", "5", "9", "10", "11"])
  }

  @Test func theFeedKeepsPageIdsAndNumbersPagesInTheOrderTheyRead() throws {
    let feed = try Fixtures.feed()
    let plain = BriefDeck.build(feed: feed, lang: .en)
    // An interest that moves a story after the top three ahead of another.
    let interest = try #require(ReaderInterest.allCases.first { interest in
      stories(BriefDeck.build(feed: feed, lang: .en, interests: [interest])).map(\.position)
        != stories(plain).map(\.position)
    })
    let mine = BriefDeck.build(feed: feed, lang: .en, interests: [interest])

    #expect(Set(mine.pages.map(\.id)) == Set(plain.pages.map(\.id)), "page ids come from the rank and stay")
    #expect(Array(stories(mine).prefix(3)) == Array(stories(plain).prefix(3)), "the top stories are the same for everyone")
    #expect(stories(mine).map(\.position) != stories(plain).map(\.position), "a story of the reader's topic moved up")
    for (index, story) in stories(mine).enumerated() {
      let about = story.row.itemId.flatMap { feed.itemsById[$0] }.map(interest.matches) ?? false
      #expect(story.forYou == (index >= Personalize.keepTop && about))
    }
    guard case .cover(let cover) = mine.pages[0] else { Issue.record("no cover"); return }
    #expect(cover.top.map(\.position) == Array(1...cover.top.count), "the cover previews the top stories")

    let view = BriefReadFilter.apply(deck: mine, past: [], read: [], showRead: false)
    let shown = stories(view.deck).map { view.number(of: $0).position }
    #expect(shown == Array(1...shown.count), "the counter reads in page order, not rank")
    #expect(BriefReadFilter.apply(deck: plain, past: [], read: [], showRead: false).numbers.isEmpty)
  }
}

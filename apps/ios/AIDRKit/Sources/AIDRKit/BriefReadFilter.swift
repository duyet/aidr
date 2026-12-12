import Foundation

public struct BriefStoryNumber: Equatable, Sendable {
  public var position: Int
  public var total: Int

  public init(position: Int, total: Int) {
    self.position = position
    self.total = total
  }
}

public struct BriefReadView: Equatable, Sendable {
  public var deck: BriefDeck
  public var past: [BriefDaySection]
  public var read: [String: Int]
  public var numbers: [String: BriefStoryNumber] = [:]

  public func number(of story: BriefStory) -> BriefStoryNumber {
    numbers[story.pageId] ?? BriefStoryNumber(position: story.position, total: story.total)
  }
}

public enum BriefReadFilter {
  public static func apply(
    deck: BriefDeck, past: [BriefDaySection], read: Set<String>, showRead: Bool
  ) -> BriefReadView {
    func isRead(_ story: BriefStory) -> Bool {
      story.row.itemId.map { read.contains(ReadState.key($0)) } ?? false
    }
    func stories(_ pages: [BriefPage]) -> [BriefStory] {
      pages.compactMap { page -> BriefStory? in
        if case .story(let story) = page { return story }
        return nil
      }
    }

    var counts: [String: Int] = [:]
    let deckRead = stories(deck.pages).filter(isRead).count
    if let date = deck.date, deckRead > 0 { counts[date] = deckRead }
    for section in past {
      let count = stories(section.pages).filter(isRead).count
      if count > 0 { counts[section.date] = count }
    }

    var numbers: [String: BriefStoryNumber] = [:]
    func number(_ kept: [BriefStory]) {
      for (index, story) in kept.enumerated() {
        numbers[story.pageId] = BriefStoryNumber(position: index + 1, total: kept.count)
      }
    }
    guard !showRead, !read.isEmpty else {
      let ranks = stories(deck.pages).map(\.position)
      if ranks != ranks.sorted() { number(stories(deck.pages)) }
      return BriefReadView(deck: deck, past: past, read: counts, numbers: numbers)
    }

    var filtered = deck
    let left = stories(deck.pages).filter { !isRead($0) }
    number(left)
    filtered.pages = deck.pages.compactMap { page -> BriefPage? in
      switch page {
      case .story(let story): return isRead(story) ? nil : page
      case .cover(var cover):
        cover.storyCount = left.count
        cover.minutes = BriefDeck.readMinutes(left.map(\.row))
        cover.top = Array(left.prefix(BriefDeck.topCount))
        return .cover(cover)
      default: return page
      }
    }

    let sections = past.map { section -> BriefDaySection in
      var out = section
      let kept = stories(section.pages).filter { !isRead($0) }
      number(kept)
      out.pages = section.pages.compactMap { page -> BriefPage? in
        switch page {
        case .story(let story): return isRead(story) ? nil : page
        case .day(var header):
          header.shown = kept.count
          header.top = Array(kept.prefix(BriefDeck.topCount))
          return .day(header)
        default: return page
        }
      }
      out.storyIds = kept.compactMap(\.row.itemId)
      return out
    }
    return BriefReadView(deck: filtered, past: sections, read: counts, numbers: numbers)
  }
}

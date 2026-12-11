import Foundation

/// A topic a reader follows, chosen in onboarding or Settings > Interests. Each
/// one covers some of the feed's categories (`Topic.categoryNames`); together
/// they cover all fifteen. Papers also matches arXiv and Hugging Face paper
/// links, and a "Papers" or "Paper" category, whatever the story's category.
public enum ReaderInterest: String, Codable, CaseIterable, Identifiable, Sendable {
  case papers, models, agents, products, openSource, chips, business, policy

  public var id: String { rawValue }

  /// The feed categories this interest covers, lowercased as `Topic.canonical` reads them.
  public var categories: Set<String> {
    switch self {
    case .papers: ["research", "papers", "paper"]
    case .models: ["models", "releases"]
    case .agents: ["agents", "tools", "frameworks"]
    case .products: ["products"]
    case .openSource: ["open source", "data"]
    case .chips: ["chips", "infra"]
    case .business: ["industry", "funding"]
    case .policy: ["regulation", "legal"]
    }
  }

  public func title(_ lang: Lang) -> String {
    switch self {
    case .papers: lang == .vi ? "Nghiên cứu, paper" : "Papers & research"
    case .models: lang == .vi ? "Model và bản phát hành" : "Models & releases"
    case .agents: lang == .vi ? "Agent và công cụ" : "Agents & tools"
    case .products: lang == .vi ? "Sản phẩm" : "Products"
    case .openSource: lang == .vi ? "Mã nguồn mở" : "Open source"
    case .chips: lang == .vi ? "Chip và hạ tầng" : "Chips & infra"
    case .business: lang == .vi ? "Kinh doanh" : "Business"
    case .policy: lang == .vi ? "Chính sách, pháp lý" : "Policy & law"
    }
  }

  public func blurb(_ lang: Lang) -> String {
    switch self {
    case .papers: lang == .vi ? "arXiv, phòng lab, paper trong ngày" : "arXiv, labs, paper of the day"
    case .models: lang == .vi ? "Model mới, ra mắt" : "New models, launches"
    case .agents: lang == .vi ? "Agent, công cụ lập trình, framework" : "Agents, dev tools, frameworks"
    case .products: lang == .vi ? "Ứng dụng và tính năng" : "Apps and features"
    case .openSource: lang == .vi ? "Trọng số mở, bộ dữ liệu" : "Open weights, datasets"
    case .chips: lang == .vi ? "GPU, trung tâm dữ liệu" : "GPUs, data centers"
    case .business: lang == .vi ? "Doanh nghiệp, gọi vốn" : "Industry, funding"
    case .policy: lang == .vi ? "Quản lý, tòa án" : "Regulation, courts"
    }
  }

  /// The SF Symbol on the interest's tile.
  public var symbol: String {
    switch self {
    case .papers: "doc.text.magnifyingglass"
    case .models: TopicGlyph.symbol(forCategory: "models")
    case .agents: TopicGlyph.symbol(forCategory: "agents")
    case .products: TopicGlyph.symbol(forCategory: "products")
    case .openSource: TopicGlyph.symbol(forCategory: "open source")
    case .chips: TopicGlyph.symbol(forCategory: "chips")
    case .business: TopicGlyph.symbol(forCategory: "industry")
    case .policy: TopicGlyph.symbol(forCategory: "regulation")
    }
  }

  /// The ink of the interest's first category, as its stories wear it.
  public var color: TopicColor {
    switch self {
    case .papers: Topic.color(forCategory: "research")
    case .models: Topic.color(forCategory: "models")
    case .agents: Topic.color(forCategory: "agents")
    case .products: Topic.color(forCategory: "products")
    case .openSource: Topic.color(forCategory: "open source")
    case .chips: Topic.color(forCategory: "chips")
    case .business: Topic.color(forCategory: "industry")
    case .policy: Topic.color(forCategory: "regulation")
    }
  }

  /// True when `item` is about this interest.
  public func matches(_ item: Item) -> Bool {
    if let category = Topic.canonical(item.category), categories.contains(category) { return true }
    return self == .papers && Self.isPaperLink(item.url)
  }

  /// arXiv, or a Hugging Face paper page.
  static func isPaperLink(_ url: String) -> Bool {
    guard let parts = URL(string: url), let host = parts.host(percentEncoded: false)?.lowercased() else { return false }
    if host == "arxiv.org" || host.hasSuffix(".arxiv.org") { return true }
    return (host == "huggingface.co" || host == "hf.co") && parts.path().hasPrefix("/papers")
  }

  /// The reader's interests in the order the tiles show, joined for a line of text.
  public static func list(_ interests: Set<ReaderInterest>, lang: Lang) -> String {
    allCases.filter { interests.contains($0) }.map { $0.title(lang) }.joined(separator: ", ")
  }
}

/// What the reader's interests change, on this iPhone only. The top stories
/// stay in the order every reader sees, and nothing is taken out unless the
/// reader turns on "Only my topics" (`ReaderPrefs.topicFilter`), which narrows
/// Today's lists, never the brief.
public enum Personalize {
  /// The places at the top of a list that keep their rank for everyone.
  public static let keepTop = 3
  /// Stories the For you list on Today shows at most.
  public static let picksLimit = 5

  public static func matches(_ item: Item, _ interests: Set<ReaderInterest>) -> Bool {
    interests.contains { $0.matches(item) }
  }

  /// `list` with its first `keepTop` entries in place, then the ones about the
  /// reader's interests, then the rest, each group in its own order. No
  /// interests, no change. Entries with no story stay with the rest.
  public static func order<T>(
    _ list: [T], interests: Set<ReaderInterest>, keepTop: Int = Personalize.keepTop, item: (T) -> Item?
  ) -> [T] {
    guard !interests.isEmpty, list.count > keepTop else { return list }
    var head: [T] = []
    var picked: [T] = []
    var rest: [T] = []
    for (index, entry) in list.enumerated() {
      if index < keepTop {
        head.append(entry)
      } else if let story = item(entry), matches(story, interests) {
        picked.append(entry)
      } else {
        rest.append(entry)
      }
    }
    return head + picked + rest
  }

  /// The stories under the brief that Today lists under For you, in rank order.
  public static func picks(_ stories: [TodayStory], interests: Set<ReaderInterest>, limit: Int = Personalize.picksLimit)
    -> [TodayStory]
  {
    guard !interests.isEmpty else { return [] }
    return Array(stories.filter { matches($0.item, interests) }.prefix(limit))
  }
}

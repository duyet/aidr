import Foundation

/// A topic a reader follows, chosen in onboarding or Settings > Interests. Each
/// one matches by category, tag or title pattern. The categories together cover
/// all fifteen of `Topic.categoryNames`. Papers also matches arXiv and Hugging
/// Face paper links. The table is a copy of apps/web/src/lib/interests.json;
/// InterestTableTests fails when the two differ.
public enum ReaderInterest: String, Codable, CaseIterable, Identifiable, Sendable {
  case papers, models, agents, products, openSource, chips, business, policy, engineering, finance, news, marketing
  case safety, security, geopolitics, energy, science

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
    case .engineering, .finance, .news, .marketing, .safety, .security, .geopolitics, .energy, .science: []
    }
  }

  /// Story tags this interest covers, lowercased.
  public var tags: Set<String> {
    switch self {
    case .papers, .models, .agents, .products, .openSource, .chips, .business: []
    case .policy: ["legal", "law", "copyright", "privacy", "doj"]
    case .engineering:
      [
        "devtools", "coding", "inference", "data-engineering", "framework", "fine-tuning", "mcp", "rag",
        "agent-observability", "vllm", "harness", "software-development", "embeddings",
      ]
    case .finance: ["finance", "banking", "stocks", "sec", "ecb", "prediction-market", "polymarket", "tax"]
    case .news: ["journalism", "media", "news"]
    case .marketing: ["marketing", "advertising"]
    case .safety: ["safety", "alignment", "interpretability", "governance"]
    case .security: ["security", "cyberattack", "encryption", "post-quantum-cryptography"]
    case .geopolitics: ["china", "export-controls", "smuggling", "taiwan"]
    case .energy: ["data-center", "energy"]
    case .science: ["science", "alphafold", "physics", "math", "climate"]
    }
  }

  /// A case-insensitive pattern for the English title.
  public var titlePattern: String? {
    switch self {
    case .papers, .models, .agents, .products, .openSource, .chips, .business: nil
    case .policy: #"\b(lawsuits?|sues|sued|court|judge|legal|lawyers?|copyright|antitrust)\b"#
    case .engineering: #"\b(developers?|coding|code|API|SDK|inference|benchmark|GitHub|compiler|database)\b"#
    case .finance:
      #"\b(banks?|bankers?|banking|finance|financial|fintech|trading|stocks?|shares|insurance|payments?|Wall Street|IPO)\b"#
    case .news: #"\b(publishers?|journalists?|journalism|newsrooms?|news (coverage|outlets?|from)|media (compan(y|ies)|divisions?|outlets?|groups?))\b|New York Times (sues|seeks)"#
    case .marketing: #"\b(marketing|marketers?|advertising|advertisers?|ads?|SEO|brands?|e-?commerce|search traffic|influencers?)\b"#
    case .safety: #"\b(safety|alignment|jailbreaks?|misuse|deepfakes?|guardrails?|interpretability|red[- ]team\w*)\b"#
    case .security:
      #"\b(cyber\w*|hack(ed|ers?|ing)?|vulnerabilit(y|ies)|malware|ransomware|exploits?|phishing|prompt injection|zero-days?|data breach(es)?|security (flaws?|bugs?|breach(es)?|researchers?|patch(es)?|firms?|startups?))\b"#
    case .geopolitics:
      #"\b(China|Chinese|Beijing|Taiwan|Huawei|export controls?|tariffs?|sanctions?|Pentagon|military|national security)\b"#
    case .energy: #"\b(data[- ]cent(er|re)s?|power (grid|plants?)|electricity|nuclear|gigawatts?)\b"#
    case .science: #"\b(scientists?|physics|chemistry|mathematic\w*|math|climate|weather|astronom\w*|biology|protein)\b"#
    }
  }

  /// Compiled once: a feed asks about every story.
  nonisolated(unsafe) private static let titleExpressions: [ReaderInterest: NSRegularExpression] = Dictionary(
    uniqueKeysWithValues: allCases.compactMap { interest in
      interest.titlePattern.flatMap { try? NSRegularExpression(pattern: $0, options: .caseInsensitive) }
        .map { (interest, $0) }
    })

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
    case .engineering: lang == .vi ? "Kỹ thuật AI" : "AI engineering"
    case .finance: lang == .vi ? "AI trong tài chính" : "AI in finance"
    case .news: lang == .vi ? "Báo chí và truyền thông" : "Media & news"
    case .marketing: "Marketing"
    case .safety: lang == .vi ? "An toàn AI" : "AI safety"
    case .security: lang == .vi ? "Bảo mật" : "Security"
    case .geopolitics: lang == .vi ? "Trung Quốc, địa chính trị" : "China & geopolitics"
    case .energy: lang == .vi ? "Trung tâm dữ liệu, điện" : "Data centers & energy"
    case .science: lang == .vi ? "Khoa học, toán" : "Science & math"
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
    case .engineering: lang == .vi ? "Code, API, inference" : "Code, APIs, inference"
    case .finance: lang == .vi ? "Ngân hàng, thị trường, thanh toán" : "Banks, markets, payments"
    case .news: lang == .vi ? "Tòa soạn, nghề báo" : "Publishers, journalism"
    case .marketing: lang == .vi ? "Quảng cáo, SEO, thương hiệu" : "Ads, SEO, brands"
    case .safety: lang == .vi ? "Alignment, lạm dụng, rào chắn" : "Alignment, misuse, guardrails"
    case .security: lang == .vi ? "Tấn công mạng, lỗ hổng" : "Hacks, bugs, cyber defense"
    case .geopolitics: lang == .vi ? "Kiểm soát xuất khẩu, cuộc đua chip" : "Export controls, the chip race"
    case .energy: lang == .vi ? "Nguồn điện, xây mới, làm mát" : "Power, build-outs, cooling"
    case .science: lang == .vi ? "Chứng minh, khám phá, khí hậu" : "Proofs, discoveries, climate"
    }
  }

  /// The SF Symbol of the topic, defined here once: the display sheet's
  /// chips, the interests tiles and rows, and the taste test all draw it. The
  /// ones that name a feed category share that category's placeholder glyph
  /// (`TopicGlyph`). No two topics share a symbol (InterestTableTests).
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
    case .engineering: "terminal"
    case .finance: "banknote"
    case .news: "newspaper"
    case .marketing: "megaphone"
    case .safety: "shield.lefthalf.filled"
    case .security: "lock.shield"
    case .geopolitics: "globe.asia.australia"
    case .energy: "bolt"
    case .science: "atom"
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
    case .engineering: Topic.color(forTag: "coding")
    case .finance: Topic.color(forTag: "finance")
    case .news: Topic.color(forTag: "media")
    case .marketing: Topic.color(forTag: "marketing")
    case .safety: Topic.color(forTag: "safety")
    case .security: Topic.color(forTag: "security")
    case .geopolitics: Topic.color(forTag: "china")
    case .energy: Topic.color(forTag: "data-center")
    case .science: Topic.color(forTag: "science")
    }
  }

  /// True when `item` is about this interest.
  public func matches(_ item: Item) -> Bool {
    if let category = Topic.canonical(item.category), categories.contains(category) { return true }
    let wanted = tags
    if !wanted.isEmpty, item.tags.contains(where: { wanted.contains($0.lowercased()) }) { return true }
    if let expression = Self.titleExpressions[self],
      expression.firstMatch(in: item.title, range: NSRange(item.title.startIndex..., in: item.title)) != nil
    {
      return true
    }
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

/// A job that preselects topics in the setup. Every topic stays editable. A copy
/// of the roles in apps/web/src/lib/interests.json.
public enum ReaderRole: String, CaseIterable, Identifiable, Sendable {
  case engineer, researcher, finance, legal, media, marketing

  public var id: String { rawValue }

  public var interests: [ReaderInterest] {
    switch self {
    case .engineer: [.engineering, .agents, .models, .openSource]
    case .researcher: [.papers, .models]
    case .finance: [.finance, .business]
    case .legal: [.policy]
    case .media: [.news, .policy]
    case .marketing: [.marketing, .products]
    }
  }

  public func title(_ lang: Lang) -> String {
    switch self {
    case .engineer: lang == .vi ? "Kỹ sư" : "Engineer"
    case .researcher: lang == .vi ? "Nghiên cứu" : "Researcher"
    case .finance: lang == .vi ? "Tài chính" : "Finance"
    case .legal: lang == .vi ? "Pháp lý" : "Legal"
    case .media: lang == .vi ? "Báo chí" : "Media"
    case .marketing: "Marketing"
    }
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

  /// `list` as this reader sees it (`Taste.arrange`): the first `keepTop`
  /// entries in place, then the ones about the reader's interests or what the
  /// phone learned they like, then the rest, then the ones they like less. Stories
  /// the reader hid are left out. No interests and nothing learned, no change.
  /// Entries with no story stay with the rest.
  public static func order<T>(
    _ list: [T], interests: Set<ReaderInterest>, taste: TasteProfile = .empty, day: Int = 0,
    keepTop: Int = Personalize.keepTop, item: (T) -> Item?
  ) -> [T] {
    guard !interests.isEmpty || !taste.weights.isEmpty || !taste.hidden.isEmpty else { return list }
    return Taste.arrange(
      list, interests: interests, onlyMyTopics: false, profile: taste, day: day, keepTop: keepTop, item: item
    ).map(\.entry)
  }

  /// The stories under the brief that Today lists under For you, in rank order.
  public static func picks(_ stories: [TodayStory], interests: Set<ReaderInterest>, limit: Int = Personalize.picksLimit)
    -> [TodayStory]
  {
    guard !interests.isEmpty else { return [] }
    return Array(stories.filter { matches($0.item, interests) }.prefix(limit))
  }
}

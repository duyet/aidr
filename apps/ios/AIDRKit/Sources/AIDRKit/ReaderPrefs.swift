import Foundation
import Observation


public enum ReaderAppearance: String, Codable, CaseIterable, Sendable {
  case system, light, cream, gray, dark, black
  case eink
  case night
}

public enum ReaderLanguage: String, Codable, CaseIterable, Sendable {
  case system, vi, en

  public func resolve(_ languages: [String] = Locale.preferredLanguages) -> Lang {
    switch self {
    case .system: Lang.preferred(languages)
    case .vi: .vi
    case .en: .en
    }
  }
}

public enum ReaderFontFamily: String, Codable, CaseIterable, Sendable {
  case sans, serif, rounded
}

public enum ReaderTextSize: String, Codable, CaseIterable, Sendable {
  case system, small, medium, large, xLarge, xxLarge, xxxLarge
}

public enum ReaderAccent: String, Codable, CaseIterable, Sendable {
  case yellow, blue, green, rose, violet
}

public enum ReaderHighlight: String, Codable, CaseIterable, Sendable {
  case topic, one, none
}

public enum ReaderLayout: String, Codable, CaseIterable, Sendable {
  case compact, comfortable, newspaper
}

public enum TodayTimeline: String, Codable, CaseIterable, Sendable {
  case news, papers, models
}

public enum ReaderDigestView: String, Codable, CaseIterable, Sendable {
  case rows2, rows3
}

public enum ReaderSummaryLength: String, Codable, CaseIterable, Sendable {
  case veryShort = "very_short"
  case short
  case medium
}

public struct ReaderPrefs: Codable, Hashable, Sendable {
  public static let digestCounts = [8, 12, 16]

  public var appearance: ReaderAppearance = .system
  public var language: ReaderLanguage = .system
  public var bodyFont: ReaderFontFamily = .sans
  public var headFont: ReaderFontFamily = .sans
  public var textSize: ReaderTextSize = .system
  public var accent: ReaderAccent = .yellow
  public var highlight: ReaderHighlight = .topic
  public var layout: ReaderLayout = .comfortable
  public var digestView: ReaderDigestView = .rows3
  public var digestCount: Int = 8
  public var thumbnails: Bool = true
  public var summaries: Bool = true
  public var bilingual: Bool = false
  public var interests: Set<ReaderInterest> = []
  public var onlyMyTopics: Bool = false
  public var timeline: TodayTimeline = .news
  public var summaryLength: ReaderSummaryLength = .short

  public var topicFilter: Set<ReaderInterest> { onlyMyTopics ? interests : [] }

  /// The old iOS look stored a serif title. That was the theme, not a choice, so it becomes the system font. A serif title with any other change stays.
  public func withSystemTitlesOnTheOldIOSTheme() -> ReaderPrefs {
    guard headFont == .serif, appearance == .system, bodyFont == .sans, textSize == .system,
      accent == .yellow, highlight == .topic, layout == .comfortable
    else { return self }
    var out = self
    out.headFont = .sans
    return out
  }

  /// `summaries` has its own saved name. The old one holds the former default, off, from the
  /// builds where the switch reached only the day pages, so it is no reader's choice.
  enum CodingKeys: String, CodingKey {
    case appearance, language, bodyFont, headFont, textSize, accent, highlight, layout, digestView, digestCount
    case thumbnails, bilingual, interests, onlyMyTopics, timeline, summaryLength
    case summaries = "rowSummaries"
  }

  public init() {}

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    let d = ReaderPrefs()
    appearance = (try? c.decodeIfPresent(ReaderAppearance.self, forKey: .appearance)) ?? d.appearance
    language = (try? c.decodeIfPresent(ReaderLanguage.self, forKey: .language)) ?? d.language
    bodyFont = (try? c.decodeIfPresent(ReaderFontFamily.self, forKey: .bodyFont)) ?? d.bodyFont
    headFont = (try? c.decodeIfPresent(ReaderFontFamily.self, forKey: .headFont)) ?? d.headFont
    textSize = (try? c.decodeIfPresent(ReaderTextSize.self, forKey: .textSize)) ?? d.textSize
    accent = (try? c.decodeIfPresent(ReaderAccent.self, forKey: .accent)) ?? d.accent
    highlight = (try? c.decodeIfPresent(ReaderHighlight.self, forKey: .highlight)) ?? d.highlight
    layout = (try? c.decodeIfPresent(ReaderLayout.self, forKey: .layout)) ?? d.layout
    digestView = (try? c.decodeIfPresent(ReaderDigestView.self, forKey: .digestView)) ?? d.digestView
    let count = (try? c.decodeIfPresent(Int.self, forKey: .digestCount)) ?? d.digestCount
    digestCount = Self.digestCounts.contains(count) ? count : d.digestCount
    thumbnails = (try? c.decodeIfPresent(Bool.self, forKey: .thumbnails)) ?? d.thumbnails
    summaries = (try? c.decodeIfPresent(Bool.self, forKey: .summaries)) ?? d.summaries
    bilingual = (try? c.decodeIfPresent(Bool.self, forKey: .bilingual)) ?? d.bilingual
    let names = (try? c.decodeIfPresent([String].self, forKey: .interests)) ?? []
    interests = Set(names.compactMap(ReaderInterest.init(rawValue:)))
    onlyMyTopics = (try? c.decodeIfPresent(Bool.self, forKey: .onlyMyTopics)) ?? d.onlyMyTopics
    timeline = (try? c.decodeIfPresent(TodayTimeline.self, forKey: .timeline)) ?? d.timeline
    summaryLength = (try? c.decodeIfPresent(ReaderSummaryLength.self, forKey: .summaryLength)) ?? d.summaryLength
  }
}

@MainActor
@Observable
public final class ReaderPrefsStore {
  public static let shared = ReaderPrefsStore()
  public static let defaultsKey = "aidr.prefs"

  public var prefs: ReaderPrefs {
    didSet {
      guard prefs != oldValue else { return }
      ReaderStyle.snapshot = prefs
      if let data = try? JSONEncoder().encode(prefs) {
        defaults.set(data, forKey: Self.defaultsKey)
      }
    }
  }

  private let defaults: UserDefaults

  public init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
    let saved = defaults.data(forKey: Self.defaultsKey)
      .flatMap { try? JSONDecoder().decode(ReaderPrefs.self, from: $0) }
    let loaded = saved ?? ReaderPrefs()
    let migrated = loaded.withSystemTitlesOnTheOldIOSTheme()
    prefs = migrated
    ReaderStyle.snapshot = prefs
    if migrated != loaded, let data = try? JSONEncoder().encode(migrated) {
      defaults.set(data, forKey: Self.defaultsKey)
    }
  }

  public func reset() { prefs = ReaderPrefs() }
}

public enum ReaderStyle {
  nonisolated(unsafe) static var snapshot = ReaderPrefs()

  public static var current: ReaderPrefs {
    get {
      guard Thread.isMainThread else { return snapshot }
      return MainActor.assumeIsolated { ReaderPrefsStore.shared.prefs }
    }
    set {
      snapshot = newValue
      guard Thread.isMainThread else { return }
      MainActor.assumeIsolated { ReaderPrefsStore.shared.prefs = newValue }
    }
  }
}

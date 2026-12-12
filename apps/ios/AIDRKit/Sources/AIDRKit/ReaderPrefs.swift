import Foundation
import Observation

// Reader preferences, mirroring the website's Customize panel
// (apps/web/src/lib/prefs.ts). One value type, saved as JSON in
// UserDefaults under "aidr.prefs".

public enum ReaderAppearance: String, Codable, CaseIterable, Sendable {
  case system, light, cream, gray, dark, black
  /// E-ink: pure white or black paper, near-black text, no color, no motion.
  case eink
  /// Night: black paper, warm text, dimmed images.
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

/// System font designs: SF Pro, New York, SF Pro Rounded.
public enum ReaderFontFamily: String, Codable, CaseIterable, Sendable {
  case sans, serif, rounded
}

/// "system" follows the iPhone's Dynamic Type setting.
public enum ReaderTextSize: String, Codable, CaseIterable, Sendable {
  case system, small, medium, large, xLarge, xxLarge, xxxLarge
}

/// Recolors the logo mark, links and highlights, as on the web.
public enum ReaderAccent: String, Codable, CaseIterable, Sendable {
  case yellow, blue, green, rose, violet
}

/// Keyword color: each topic's own ink, the accent for all, or plain text.
public enum ReaderHighlight: String, Codable, CaseIterable, Sendable {
  case topic, one, none
}

public enum ReaderLayout: String, Codable, CaseIterable, Sendable {
  case compact, comfortable, newspaper
}

/// What Today lists, chosen from the AI;DR logo menu in its top bar: the day's
/// news, the paper of the day with the earlier picks, or the model releases.
public enum TodayTimeline: String, Codable, CaseIterable, Sendable {
  case news, papers, models
}

/// The AI;DR digest look: two or three lines per row. Thumbnails always show.
/// A saved "image" (the retired thumbnails-only choice) no longer decodes, so
/// it falls back to the default.
public enum ReaderDigestView: String, Codable, CaseIterable, Sendable {
  case rows2, rows3
}

public struct ReaderPrefs: Codable, Hashable, Sendable {
  public static let digestCounts = [8, 12, 16]

  public var appearance: ReaderAppearance = .system
  public var language: ReaderLanguage = .system
  public var bodyFont: ReaderFontFamily = .sans
  public var headFont: ReaderFontFamily = .serif
  public var textSize: ReaderTextSize = .system
  public var accent: ReaderAccent = .yellow
  public var highlight: ReaderHighlight = .topic
  public var layout: ReaderLayout = .comfortable
  public var digestView: ReaderDigestView = .rows3
  public var digestCount: Int = 8
  /// Kept so a saved value still decodes. Rows ignore it: a story with a
  /// picture always shows the thumbnail.
  public var thumbnails: Bool = true
  /// Summary lines under ranked-list titles.
  public var summaries: Bool = false
  /// Show the other language under the leading one.
  public var bilingual: Bool = false
  /// What the reader follows (iOS only, not on the web panel). They move up,
  /// after the top stories; see `Personalize` for what they change.
  public var interests: Set<ReaderInterest> = []
  /// "Only my topics": Today's story lists keep just `interests`. Off by
  /// default; does nothing while none are chosen. The brief is never narrowed.
  public var onlyMyTopics: Bool = false
  /// What Today lists (iOS only). News unless the reader picked another.
  public var timeline: TodayTimeline = .news

  /// The topics Today's lists are cut down to; empty shows every story.
  public var topicFilter: Set<ReaderInterest> { onlyMyTopics ? interests : [] }

  public init() {}

  /// Missing or unknown keys fall back to the default, so an older saved
  /// value never resets everything.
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
    // One unknown name (an interest from a newer build) drops only itself.
    let names = (try? c.decodeIfPresent([String].self, forKey: .interests)) ?? []
    interests = Set(names.compactMap(ReaderInterest.init(rawValue:)))
    onlyMyTopics = (try? c.decodeIfPresent(Bool.self, forKey: .onlyMyTopics)) ?? d.onlyMyTopics
    timeline = (try? c.decodeIfPresent(TodayTimeline.self, forKey: .timeline)) ?? d.timeline
  }
}

/// The live preferences. Views read and write `prefs`; every change is saved.
/// Font and Palette read them through ReaderStyle, so a view that draws with
/// them re-renders when a preference changes.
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
    prefs = saved ?? ReaderPrefs()
    ReaderStyle.snapshot = prefs
  }

  public func reset() { prefs = ReaderPrefs() }
}

/// The preferences for Font and Palette helpers, which are not views.
///
/// On the main thread `current` reads ReaderPrefsStore.shared, an @Observable
/// store, so a view body that calls `Palette.background` or `Font.inter`
/// is tracked and re-renders when a preference changes. Nothing has to
/// rebuild the view tree, so navigation, scroll positions and open sheets
/// survive a change. Off the main thread it returns the last published copy.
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

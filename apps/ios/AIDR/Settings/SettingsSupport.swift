import AIDRKit
import SwiftUI

/// Launch arguments for the UI tests and the screenshot journey. A reader never
/// sets them, and a Release build ignores them.
/// `-aidr.ui.settings YES` opens the Settings sheet at launch.
/// `-aidr.ui.settingsRow <id>` opens it scrolled to that row (the screenshot journey).
/// `-aidr.ui.prefs <json>` replaces the reader preferences for this launch;
/// the saved ones are put back, so the next launch starts clean.
/// `-aidr.ui.shareReset YES` forgets the share-image background and photo.
/// `-aidr.ui.notifyAuth authorized|denied|notDetermined` answers for the system's notification permission.
/// `-aidr.ui.notifyStory <id>` with `-aidr.ui.notifyDelay <seconds>` acts as a tap on that story's notification.
enum SettingsHooks {
  @MainActor
  static func resetShareMemory() {
    #if DEBUG
    if UserDefaults.standard.bool(forKey: "aidr.ui.shareReset") { ShareCardMemory.live.reset() }
    #endif
  }

  static var showSettings: Bool {
    #if DEBUG
    return UserDefaults.standard.bool(forKey: "aidr.ui.settings")
    #else
    return false
    #endif
  }

  /// The row the Settings sheet opens scrolled to, so a test does not drag the form there.
  static var initialRow: String? {
    #if DEBUG
    return UserDefaults.standard.string(forKey: "aidr.ui.settingsRow")
    #else
    return nil
    #endif
  }

  @MainActor
  static func applyPrefs() {
    #if DEBUG
    // Read from the raw arguments: UserDefaults would parse "{}" as a dictionary.
    let args = ProcessInfo.processInfo.arguments
    guard let flag = args.firstIndex(of: "-aidr.ui.prefs"), args.indices.contains(flag + 1),
      let prefs = try? JSONDecoder().decode(ReaderPrefs.self, from: Data(args[flag + 1].utf8))
    else { return }
    let defaults = UserDefaults.standard
    let saved = defaults.data(forKey: ReaderPrefsStore.defaultsKey)
    ReaderPrefsStore.shared.prefs = prefs
    if let saved { defaults.set(saved, forKey: ReaderPrefsStore.defaultsKey) } else { defaults.removeObject(forKey: ReaderPrefsStore.defaultsKey) }
    #endif
  }

  /// The permission the sheet should believe in, or nil to ask the system.
  static var notifyAuthorization: NotifyAuthorization? {
    #if DEBUG
    switch UserDefaults.standard.string(forKey: "aidr.ui.notifyAuth") {
    case "authorized": return .authorized
    case "denied": return .denied
    case "notDetermined": return .notDetermined
    default: return nil
    }
    #else
    return nil
    #endif
  }

  #if DEBUG
  /// The story a simulated notification tap opens, and how long after launch.
  static var notifyStoryAfterLaunch: (id: String, delay: Double)? {
    guard let id = UserDefaults.standard.string(forKey: "aidr.ui.notifyStory") else { return nil }
    let delay = UserDefaults.standard.double(forKey: "aidr.ui.notifyDelay")
    return (id, delay)
  }
  #endif
}

extension Lang {
  /// Picks the Vietnamese or the English string. The two never stand in for each other.
  func pick(_ vi: String, _ en: String) -> String { self == .vi ? vi : en }
}

/// A section's small caps title, in the mono eyebrow face the web uses.
struct SettingsHeader: View {
  let text: String
  let lang: Lang
  @ScaledMetric(relativeTo: .caption) private var size: CGFloat = 11

  var body: some View {
    Text(text.uppercased(with: lang.locale))
      .font(.mono(size, weight: .medium))
      .tracking(1.1)
      .foregroundStyle(Palette.mutedForeground)
      .textCase(nil)
  }
}

struct SettingsFootnote: View {
  let text: String

  var body: some View {
    Text(text)
      .font(.inter(13, relativeTo: .footnote))
      .foregroundStyle(Palette.mutedForeground)
  }
}

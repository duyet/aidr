import AIDRKit
import SwiftUI

/// Launch arguments for the UI tests and the screenshot journey. A reader never
/// sets them, and a Release build ignores them.
/// `-aidr.ui.settings YES` opens the Settings sheet at launch.
/// `-aidr.ui.prefs <json>` replaces the reader preferences for this launch;
/// the saved ones are put back, so the next launch starts clean.
/// `-aidr.ui.shareReset YES` forgets the share-image background and photo.
/// `-aidr.ui.paperCardReset YES` shows the paper card on Today again after a close.
/// `-aidr.ui.notifyAuth authorized|denied|notDetermined` answers for the system's notification permission.
/// `-aidr.ui.notifyStory <id>` with `-aidr.ui.notifyDelay <seconds>` acts as a tap on that story's notification.
/// `-aidr.ui.onboarding YES` shows the first-launch setup. Without it, a launch
/// with any other `-aidr.` or `-AIDR_` argument never shows it.
enum SettingsHooks {
  @MainActor
  static func resetShareMemory() {
    #if DEBUG
    if UserDefaults.standard.bool(forKey: "aidr.ui.shareReset") { ShareCardMemory.live.reset() }
    #endif
  }

  /// `-aidr.read.reset YES` also forgets what the phone learned, so a journey's likes and hides never reorder a later launch.
  static func resetTaste() {
    #if DEBUG
    if UserDefaults.standard.bool(forKey: ReadStateStore.resetKey) { TasteStore().clear() }
    #endif
  }

  static func resetPaperCard() {
    #if DEBUG
    if UserDefaults.standard.bool(forKey: "aidr.ui.paperCardReset") {
      UserDefaults.standard.removeObject(forKey: SettingsKey.paperCardDismissed)
    }
    #endif
  }

  static var showSettings: Bool {
    #if DEBUG
    return UserDefaults.standard.bool(forKey: "aidr.ui.settings")
    #else
    return false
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

  /// Whether the first-launch setup shows, given that the reader has not been
  /// through it (`pending`). The UI tests and the screenshot runs start on the
  /// tabs unless they ask for it. Nothing here is saved.
  static func showsOnboarding(pending: Bool) -> Bool {
    #if DEBUG
    if UserDefaults.standard.bool(forKey: "aidr.ui.onboarding") { return true }
    let hooked = ProcessInfo.processInfo.arguments.contains { $0.hasPrefix("-aidr.") || $0.hasPrefix("-AIDR_") }
    return pending && !hooked
    #else
    return pending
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

/// A section's title: sentence case, semibold.
struct SettingsHeader: View {
  let text: String
  let lang: Lang
  @ScaledMetric(relativeTo: .footnote) private var size: CGFloat = 13

  var body: some View {
    Text(text)
      .font(.inter(size, .semibold))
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

/// The look every Settings page shares, its inline title, and Done, which closes
/// the sheet from any depth (`dismiss` on a pushed page would only pop it).
struct SettingsPage: ViewModifier {
  let title: String
  let done: String
  @Environment(AppState.self) private var app

  func body(content: Content) -> some View {
    content
      .font(.inter(16, relativeTo: .body))
      .foregroundStyle(Palette.foreground)
      .scrollContentBackground(.hidden)
      .background(Palette.background)
      .navigationTitle(title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button(done) { app.showSettings = false }
            .accessibilityIdentifier("settings-done")
        }
      }
  }
}

/// The ";" mark with the app's name, under the last section.
struct SettingsBrandMark: View {
  var body: some View {
    HStack(spacing: Spacing.sm) {
      Text(";")
        .font(.inter(13, .bold))
        .foregroundStyle(Palette.signalInk)
        .frame(width: 20, height: 20)
        .background(Palette.signal, in: RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
        .accessibilityHidden(true)
      Text("AI;DR · aidr.today")
        .font(.inter(13, .medium, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
    }
    .frame(maxWidth: .infinity)
    .padding(.top, Spacing.lg)
  }
}

extension SettingsModel {
  /// The stored content's size, "…" until measured.
  var storedSize: String {
    storedBytes.map { ByteCountFormatter.string(fromByteCount: Int64($0), countStyle: .file) } ?? "…"
  }
}

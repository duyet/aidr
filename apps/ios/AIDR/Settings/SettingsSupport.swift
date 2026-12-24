import AIDRKit
import SwiftUI

enum SettingsHooks {
  @MainActor
  static func resetShareMemory() {
    #if DEBUG
    if UserDefaults.standard.bool(forKey: "aidr.ui.shareReset") { ShareCardMemory.live.reset() }
    #endif
  }

  static func resetTaste() {
    #if DEBUG
    if UserDefaults.standard.bool(forKey: ReadStateStore.resetKey) { TasteStore().clear() }
    #endif
  }

  static func resetModelsFilter() {
    #if DEBUG
    if UserDefaults.standard.bool(forKey: "aidr.ui.modelsFilterReset") {
      UserDefaults.standard.removeObject(forKey: SettingsKey.modelsFilter)
    }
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

  static func showsOnboarding(pending: Bool) -> Bool {
    #if DEBUG
    if UserDefaults.standard.bool(forKey: "aidr.ui.onboarding") { return true }
    let hooked = ProcessInfo.processInfo.arguments.contains { $0.hasPrefix("-aidr.") || $0.hasPrefix("-AIDR_") }
    return pending && !hooked
    #else
    return pending
    #endif
  }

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
  static var notifyStoryAfterLaunch: (id: String, delay: Double)? {
    guard let id = UserDefaults.standard.string(forKey: "aidr.ui.notifyStory") else { return nil }
    let delay = UserDefaults.standard.double(forKey: "aidr.ui.notifyDelay")
    return (id, delay)
  }
  #endif
}

extension Lang {
  func pick(_ vi: String, _ en: String) -> String { self == .vi ? vi : en }
}

struct SettingsHeader: View {
  let text: String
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

/// Rows on one tinted group, at the compact height of the first Settings screen.
struct SettingsGroup<Content: View>: View {
  var header: String?
  var footer: String?
  @ViewBuilder let content: Content

  var body: some View {
    if let header {
      Section { rows } header: { SettingsHeader(text: header) } footer: { note }
    } else {
      Section { rows } footer: { note }
    }
  }

  private var rows: some View {
    Group { content }
      .listRowInsets(EdgeInsets(top: 6, leading: Spacing.lg, bottom: 6, trailing: Spacing.lg))
      .listRowBackground(Palette.muted)
  }

  @ViewBuilder private var note: some View {
    if let footer { SettingsFootnote(text: footer) }
  }
}

/// A title with its control beside it, or under it when the line is too narrow.
struct SettingsChoice<Control: View>: View {
  let title: String
  @ViewBuilder let control: Control

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.md) {
        Text(title).fixedSize()
        Spacer(minLength: Spacing.sm)
        control.fixedSize()
      }
      VStack(alignment: .leading, spacing: Spacing.sm) {
        Text(title)
        control
      }
      .padding(.vertical, Spacing.xs)
    }
  }
}

struct SettingsPage: ViewModifier {
  let title: String
  let done: String
  var large = false
  @Environment(AppState.self) private var app

  func body(content: Content) -> some View {
    content
      .font(.inter(16, relativeTo: .body))
      .foregroundStyle(Palette.foreground)
      .scrollContentBackground(.hidden)
      .background(Palette.background)
      .navigationTitle(title)
      .toolbarTitleDisplayMode(large ? .inlineLarge : .inline)
      .environment(\.defaultMinListRowHeight, 46)
      .listSectionSpacing(Spacing.md)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button(done) { app.showSettings = false }
            .accessibilityIdentifier("settings-done")
        }
      }
  }
}

struct SettingsBrandMark: View {
  var body: some View {
    HStack(spacing: Spacing.sm) {
      BrandMark(size: 20)
      Text("AI;DR · aidr.today")
        .font(.inter(13, .medium, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
    }
    .frame(maxWidth: .infinity)
    .padding(.top, Spacing.lg)
  }
}

extension SettingsModel {
  var storedSize: String {
    storedBytes.map { ByteCountFormatter.string(fromByteCount: Int64($0), countStyle: .file) } ?? "…"
  }
}

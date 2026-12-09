import AIDRKit
import SwiftUI

/// The "Aa" button that opens the Settings sheet. Each tab that carries one
/// gives it its own identifier: hidden tabs can keep duplicate ids in the
/// accessibility tree, and a shared one would collide.
struct SettingsButton: View {
  let lang: Lang
  var identifier = "settings-button"
  @Environment(AppState.self) private var appState

  var body: some View {
    Button {
      appState.showSettings = true
    } label: {
      Text("Aa").font(.inter(16, .semibold))
    }
    .accessibilityLabel(lang == .vi ? "Cài đặt" : "Settings")
    .accessibilityIdentifier(identifier)
  }
}

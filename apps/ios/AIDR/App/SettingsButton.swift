import AIDRKit
import SwiftUI

struct SettingsButton: View {
  let lang: Lang
  @Environment(AppState.self) private var appState

  var body: some View {
    Button {
      appState.showSettings = true
    } label: {
      Image(systemName: "slider.horizontal.3")
    }
    .accessibilityLabel(lang == .vi ? "Cài đặt" : "Settings")
    .accessibilityIdentifier("settings-button")
  }
}

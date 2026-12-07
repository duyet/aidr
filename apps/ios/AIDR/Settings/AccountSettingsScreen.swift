import AIDRKit
import SwiftUI

/// Settings > Account.
struct AccountSettingsScreen: View {

  @Environment(ReaderPrefsStore.self) private var prefsStore

  private var shown: Lang { prefsStore.prefs.language.resolve() }

  var body: some View {
    Form {
      AccountSection(lang: shown)
    }
    .modifier(SettingsPage(title: shown.pick("Tài khoản", "Account"), done: shown.pick("Xong", "Done")))
  }
}

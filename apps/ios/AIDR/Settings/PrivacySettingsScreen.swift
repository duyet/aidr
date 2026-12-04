import AIDRKit
import ClerkKit
import SwiftUI

/// Settings > Privacy: the policy, and Delete account for a signed-in reader
/// (App Store guideline 5.1.1(v)). Signed out there is no account to delete.
struct PrivacySettingsScreen: View {
  let lang: Lang

  var body: some View {
    Form {
      Section {
        Link(destination: URL(string: "https://aidr.today/privacy?lang=\(lang.rawValue)")!) {
          HStack {
            Text(lang.pick("Chính sách quyền riêng tư", "Privacy policy"))
            Spacer()
            Image(systemName: "arrow.up.right")
              .font(.system(size: 12, weight: .semibold))
              .foregroundStyle(Palette.mutedForeground)
              .accessibilityHidden(true)
          }
        }
        .foregroundStyle(Palette.foreground)
        .accessibilityIdentifier("settings-privacy-policy")
      }
      .listRowBackground(Palette.muted)

      if Clerk.shared.user != nil {
        DeleteAccountSection(lang: lang)
      }
    }
    .font(.inter(16, relativeTo: .body))
    .foregroundStyle(Palette.foreground)
    .scrollContentBackground(.hidden)
    .background(Palette.background)
    .navigationTitle(lang.pick("Quyền riêng tư", "Privacy"))
    .navigationBarTitleDisplayMode(.inline)
  }
}
